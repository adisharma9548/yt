"""
ASGI Entry Point for Vercel Serverless Functions.
Exposes FastAPI 'app' from backend.main for Vercel routing.
"""
import sys
from pathlib import Path

# Ensure project root is in sys.path
_ROOT = Path(__file__).resolve().parent.parent
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

from backend.main import app

__all__ = ["app"]
