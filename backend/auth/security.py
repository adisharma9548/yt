"""Security helpers: Gmail validation, PBKDF2 password hashing, session tokens, and login rate limiting."""

import hashlib
import hmac
import re
import secrets
import threading
import time
from typing import Dict, Tuple

GMAIL_REGEX = re.compile(r"^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@gmail\.com$")
PBKDF2_ALGORITHM = "sha256"
PBKDF2_ITERATIONS = 260_000
SALT_BYTES = 16
MIN_PASSWORD_LENGTH = 8
MAX_PASSWORD_LENGTH = 128

# Simple in-memory failed-login lockout (per client IP and normalized email)
MAX_FAILED_LOGIN_ATTEMPTS = 5
LOGIN_LOCKOUT_SECONDS = 60


def normalize_email(email: str) -> str:
    """Trims whitespace and lowercases an email address."""
    return (email or "").strip().lower()


def validate_gmail_address(email: str) -> Tuple[bool, str]:
    """
    Validates that the normalized email is a valid email ending in @gmail.com.
    Returns (is_valid, normalized_email_or_error_message).
    """
    normalized = normalize_email(email)
    if not normalized or len(normalized) > 254:
        return False, "Only valid @gmail.com addresses are allowed."
    if not GMAIL_REGEX.match(normalized):
        return False, "Only valid @gmail.com addresses are allowed."
    local_part = normalized.split("@", 1)[0]
    if local_part.startswith(".") or local_part.endswith(".") or ".." in local_part:
        return False, "Only valid @gmail.com addresses are allowed."
    return True, normalized


def validate_password(password: str) -> Tuple[bool, str]:
    """Validates password length constraints."""
    if not password or len(password) < MIN_PASSWORD_LENGTH:
        return False, f"Password must be at least {MIN_PASSWORD_LENGTH} characters long."
    if len(password) > MAX_PASSWORD_LENGTH:
        return False, f"Password must be at most {MAX_PASSWORD_LENGTH} characters long."
    return True, ""


def hash_password(password: str) -> str:
    """Hashes a password using PBKDF2-HMAC-SHA256 with a cryptographically random salt."""
    salt = secrets.token_bytes(SALT_BYTES)
    derived = hashlib.pbkdf2_hmac(
        PBKDF2_ALGORITHM,
        password.encode("utf-8"),
        salt,
        PBKDF2_ITERATIONS,
    )
    return f"pbkdf2_{PBKDF2_ALGORITHM}${PBKDF2_ITERATIONS}${salt.hex()}${derived.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    """Verifies a plaintext password against a stored PBKDF2 hash in constant time."""
    try:
        scheme, iter_str, salt_hex, hash_hex = stored_hash.split("$", 3)
        if scheme != f"pbkdf2_{PBKDF2_ALGORITHM}":
            return False
        iterations = int(iter_str)
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(hash_hex)
    except (ValueError, TypeError):
        return False

    derived = hashlib.pbkdf2_hmac(
        PBKDF2_ALGORITHM,
        password.encode("utf-8"),
        salt,
        iterations,
    )
    return hmac.compare_digest(derived, expected)


def generate_session_token() -> str:
    """Generates a cryptographically random URL-safe session token."""
    return secrets.token_urlsafe(32)


class LoginRateLimiter:
    """In-memory failed-login tracker with a short lockout window."""

    def __init__(
        self,
        max_attempts: int = MAX_FAILED_LOGIN_ATTEMPTS,
        lockout_seconds: int = LOGIN_LOCKOUT_SECONDS,
    ) -> None:
        self.max_attempts = max_attempts
        self.lockout_seconds = lockout_seconds
        self._lock = threading.Lock()
        # key -> (failed_count, locked_until_monotonic)
        self._attempts: Dict[str, Tuple[int, float]] = {}

    def is_locked(self, key: str) -> Tuple[bool, int]:
        """Returns (locked, retry_after_seconds) for the given rate-limit key."""
        now = time.monotonic()
        with self._lock:
            entry = self._attempts.get(key)
            if not entry:
                return False, 0
            count, locked_until = entry
            if locked_until > now:
                return True, max(1, int(locked_until - now))
            if locked_until > 0 and locked_until <= now:
                del self._attempts[key]
            return False, 0

    def record_failure(self, key: str) -> Tuple[bool, int]:
        """Records a failed login attempt and returns (now_locked, retry_after_seconds)."""
        now = time.monotonic()
        with self._lock:
            count, locked_until = self._attempts.get(key, (0, 0.0))
            if locked_until > now:
                return True, max(1, int(locked_until - now))
            count += 1
            if count >= self.max_attempts:
                new_locked_until = now + self.lockout_seconds
                self._attempts[key] = (count, new_locked_until)
                return True, self.lockout_seconds
            self._attempts[key] = (count, 0.0)
            return False, 0

    def reset(self, key: str) -> None:
        """Clears failed login tracking for a key after successful login."""
        with self._lock:
            self._attempts.pop(key, None)

    def clear_all(self) -> None:
        """Clears all entries (useful for test isolation)."""
        with self._lock:
            self._attempts.clear()


login_rate_limiter = LoginRateLimiter()
