"""SQLite database connection and schema initialization for auth."""

from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
import sqlite3
from typing import Iterator

from .. import config
from ..utils.logger import logger


def get_db_path() -> Path:
    """Returns the configured SQLite database file path."""
    return Path(config.AUTH_DB_PATH)


@contextmanager
def get_db_connection() -> Iterator[sqlite3.Connection]:
    """Yields a configured SQLite connection with foreign keys enabled and closes it on exit."""
    db_path = get_db_path()
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(db_path), timeout=10.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    """Creates the auth database folder, tables, and cleans up expired sessions."""
    db_path = get_db_path()
    db_path.parent.mkdir(parents=True, exist_ok=True)
    now_iso = datetime.now(timezone.utc).isoformat()

    with get_db_connection() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                email TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS sessions (
                token TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL,
                created_at TEXT NOT NULL,
                expires_at TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
            );
            """
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions (user_id);"
        )
        conn.execute(
            "DELETE FROM sessions WHERE expires_at <= ?;",
            (now_iso,),
        )

    logger.info(f"Auth SQLite database ready at {db_path}")
