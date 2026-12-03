"""Authentication package for local SQLite user accounts and cookie sessions."""

from .db import init_db
from .dependencies import get_current_user, get_websocket_user
from .routes import router as auth_router

__all__ = ["init_db", "get_current_user", "get_websocket_user", "auth_router"]
