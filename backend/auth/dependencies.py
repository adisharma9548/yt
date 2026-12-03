"""FastAPI dependencies for authenticating HTTP requests and WebSocket connections."""

from typing import Any, Dict, Optional
from fastapi import HTTPException, Request, WebSocket, status

from .. import config
from .service import get_user_by_session_token


def get_current_user(request: Request) -> Dict[str, Any]:
    """Dependency that requires a valid session cookie and returns the current user."""
    token = request.cookies.get(config.SESSION_COOKIE_NAME)
    user = get_user_by_session_token(token)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={
                "error": "UNAUTHORIZED",
                "message": "Authentication required. Please log in.",
            },
        )
    return user


def get_websocket_user(websocket: WebSocket) -> Optional[Dict[str, Any]]:
    """Validates the session cookie on an incoming WebSocket connection."""
    token = websocket.cookies.get(config.SESSION_COOKIE_NAME)
    return get_user_by_session_token(token)
