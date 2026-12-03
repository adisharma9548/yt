"""Authentication HTTP routes under /api/auth."""

from typing import Any, Dict
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status

from .. import config
from ..api.schemas import AuthRequest, AuthResponse, AuthUserResponse, LogoutResponse
from ..utils.logger import logger
from .dependencies import get_current_user
from .security import (
    login_rate_limiter,
    normalize_email,
    validate_gmail_address,
    validate_password,
)
from .service import (
    DuplicateEmailError,
    authenticate_user,
    create_session,
    create_user,
    delete_session,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _set_session_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        key=config.SESSION_COOKIE_NAME,
        value=token,
        max_age=config.SESSION_TTL_DAYS * 24 * 60 * 60,
        httponly=True,
        samesite="lax",
        secure=config.COOKIE_SECURE,
        path="/",
    )


def _clear_session_cookie(response: Response) -> None:
    response.delete_cookie(
        key=config.SESSION_COOKIE_NAME,
        httponly=True,
        samesite="lax",
        secure=config.COOKIE_SECURE,
        path="/",
    )


def _rate_limit_key(request: Request, normalized_email: str) -> str:
    client_host = request.client.host if request.client else "unknown"
    return f"{client_host}:{normalized_email}"


@router.post("/signup", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
def signup(payload: AuthRequest, response: Response):
    """Creates a new @gmail.com user account and starts a cookie session."""
    valid_email, email_or_err = validate_gmail_address(payload.email)
    if not valid_email:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error": "INVALID_EMAIL", "message": email_or_err},
        )

    valid_pw, pw_err = validate_password(payload.password)
    if not valid_pw:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error": "INVALID_PASSWORD", "message": pw_err},
        )

    try:
        user = create_user(email_or_err, payload.password)
    except DuplicateEmailError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"error": "EMAIL_EXISTS", "message": str(exc)},
        ) from exc

    token, _ = create_session(user["id"])
    _set_session_cookie(response, token)
    logger.info(f"User signed up: user_id={user['id']}")
    return AuthResponse(user=AuthUserResponse(**user))


@router.post("/login", response_model=AuthResponse)
def login(payload: AuthRequest, request: Request, response: Response):
    """Authenticates an existing user and sets an httpOnly session cookie."""
    normalized_email = normalize_email(payload.email)
    limit_key = _rate_limit_key(request, normalized_email)

    locked, retry_after = login_rate_limiter.is_locked(limit_key)
    if locked:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail={
                "error": "TOO_MANY_ATTEMPTS",
                "message": f"Too many failed login attempts. Try again in {retry_after}s.",
            },
        )

    valid_email, email_or_err = validate_gmail_address(payload.email)
    if not valid_email:
        login_rate_limiter.record_failure(limit_key)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"error": "INVALID_CREDENTIALS", "message": "Invalid email or password"},
        )

    user = authenticate_user(email_or_err, payload.password)
    if user is None:
        now_locked, retry_after = login_rate_limiter.record_failure(limit_key)
        if now_locked:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail={
                    "error": "TOO_MANY_ATTEMPTS",
                    "message": f"Too many failed login attempts. Try again in {retry_after}s.",
                },
            )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"error": "INVALID_CREDENTIALS", "message": "Invalid email or password"},
        )

    login_rate_limiter.reset(limit_key)
    token, _ = create_session(user["id"])
    _set_session_cookie(response, token)
    logger.info(f"User logged in: user_id={user['id']}")
    return AuthResponse(user=AuthUserResponse(**user))


@router.post("/logout", response_model=LogoutResponse)
def logout(request: Request, response: Response):
    """Ends the current session and clears the session cookie."""
    token = request.cookies.get(config.SESSION_COOKIE_NAME)
    delete_session(token)
    _clear_session_cookie(response)
    return LogoutResponse(status="logged_out")


@router.get("/me", response_model=AuthResponse)
def get_me(current_user: Dict[str, Any] = Depends(get_current_user)):
    """Returns the currently authenticated user or 401 if not logged in."""
    return AuthResponse(user=AuthUserResponse(**current_user))
