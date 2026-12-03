"""Database operations for user accounts and cookie sessions."""

from datetime import datetime, timedelta, timezone
import sqlite3
from typing import Any, Dict, Optional, Tuple

from .. import config
from .db import get_db_connection
from .security import (
    generate_session_token,
    hash_password,
    normalize_email,
    verify_password,
)

# Pre-computed dummy hash so missing-user login checks take comparable time
_DUMMY_PASSWORD_HASH = hash_password("dummy-timing-equalizer-password")


class DuplicateEmailError(Exception):
    """Raised when attempting to register an email that already exists."""


def _row_to_user_dict(row: sqlite3.Row) -> Dict[str, Any]:
    return {
        "id": row["id"],
        "email": row["email"],
        "created_at": row["created_at"],
    }


def create_user(email: str, password: str) -> Dict[str, Any]:
    """Inserts a new user with a hashed password and returns public user fields."""
    normalized = normalize_email(email)
    password_hash = hash_password(password)
    created_at = datetime.now(timezone.utc).isoformat()

    with get_db_connection() as conn:
        existing = conn.execute(
            "SELECT id FROM users WHERE email = ?;",
            (normalized,),
        ).fetchone()
        if existing is not None:
            raise DuplicateEmailError("An account with this Gmail address already exists.")

        try:
            cursor = conn.execute(
                "INSERT INTO users (email, password_hash, created_at) VALUES (?, ?, ?);",
                (normalized, password_hash, created_at),
            )
        except sqlite3.IntegrityError as exc:
            raise DuplicateEmailError("An account with this Gmail address already exists.") from exc

        user_id = cursor.lastrowid
        row = conn.execute(
            "SELECT id, email, created_at FROM users WHERE id = ?;",
            (user_id,),
        ).fetchone()
        return _row_to_user_dict(row)


def authenticate_user(email: str, password: str) -> Optional[Dict[str, Any]]:
    """Verifies email + password and returns public user fields, or None if invalid."""
    normalized = normalize_email(email)
    if not normalized or not password:
        verify_password(password or "", _DUMMY_PASSWORD_HASH)
        return None

    with get_db_connection() as conn:
        row = conn.execute(
            "SELECT id, email, password_hash, created_at FROM users WHERE email = ?;",
            (normalized,),
        ).fetchone()

    if row is None:
        verify_password(password, _DUMMY_PASSWORD_HASH)
        return None

    if not verify_password(password, row["password_hash"]):
        return None

    return _row_to_user_dict(row)


def create_session(user_id: int) -> Tuple[str, str]:
    """Creates a random session token stored in SQLite and returns (token, expires_at_iso)."""
    token = generate_session_token()
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(days=config.SESSION_TTL_DAYS)
    created_at_iso = now.isoformat()
    expires_at_iso = expires_at.isoformat()

    with get_db_connection() as conn:
        conn.execute(
            "INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?);",
            (token, user_id, created_at_iso, expires_at_iso),
        )

    return token, expires_at_iso


def get_user_by_session_token(token: Optional[str]) -> Optional[Dict[str, Any]]:
    """Looks up a valid, unexpired session token and returns public user fields or None."""
    if not token or not token.strip():
        return None

    now = datetime.now(timezone.utc)
    with get_db_connection() as conn:
        row = conn.execute(
            """
            SELECT users.id, users.email, users.created_at, sessions.expires_at
            FROM sessions
            INNER JOIN users ON users.id = sessions.user_id
            WHERE sessions.token = ?;
            """,
            (token,),
        ).fetchone()

        if row is None:
            return None

        try:
            expires_at = datetime.fromisoformat(row["expires_at"])
            if expires_at.tzinfo is None:
                expires_at = expires_at.replace(tzinfo=timezone.utc)
        except ValueError:
            conn.execute("DELETE FROM sessions WHERE token = ?;", (token,))
            return None

        if expires_at <= now:
            conn.execute("DELETE FROM sessions WHERE token = ?;", (token,))
            return None

        return _row_to_user_dict(row)


def delete_session(token: Optional[str]) -> None:
    """Deletes a session token from SQLite if present."""
    if not token:
        return
    with get_db_connection() as conn:
        conn.execute("DELETE FROM sessions WHERE token = ?;", (token,))
