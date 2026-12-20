"""Configuration for the local ResQLink Flask API."""

import os

from dotenv import load_dotenv


_BACKEND_DIR = os.path.dirname(os.path.abspath(__file__))
_DOTENV_PATH = os.path.join(_BACKEND_DIR, ".env")
_MONGODB_URI_WAS_IN_ENVIRONMENT = bool(os.environ.get("MONGODB_URI", "").strip())
load_dotenv(_DOTENV_PATH, override=False)


def _positive_int(value, default):
    try:
        parsed = int(value)
    except (TypeError, ValueError):
        return default
    return parsed if parsed > 0 else default


def _cors_origins():
    configured_origins = os.getenv("RESQLINK_CORS_ORIGINS")
    if configured_origins is None:
        # "null" is used by browsers when the frontend is opened from file://.
        return [
            "null",
            "http://localhost:5500",
            "http://127.0.0.1:5500",
            "http://localhost:8000",
            "http://127.0.0.1:8000",
        ]
    return [origin.strip() for origin in configured_origins.split(",") if origin.strip()]


class Config:
    DEBUG = os.getenv("RESQLINK_DEBUG", "false").strip().lower() == "true"
    CORS_ORIGINS = _cors_origins()
    MAX_CONTENT_LENGTH = 16 * 1024
    MONGODB_URI = os.getenv("MONGODB_URI", "").strip()
    MONGODB_URI_SOURCE = (
        "environment"
        if _MONGODB_URI_WAS_IN_ENVIRONMENT
        else (".env" if MONGODB_URI else "missing")
    )
    MONGODB_DATABASE = os.getenv("MONGODB_DATABASE", "resqlink_db")
    MONGODB_SERVER_SELECTION_TIMEOUT_MS = _positive_int(
        os.getenv("MONGODB_SERVER_SELECTION_TIMEOUT_MS", "15000"),
        15000,
    )
    API_ACCESS_TOKEN = os.getenv("RESQLINK_API_TOKEN", "")
    DEMO_USER_ID = os.getenv("RESQLINK_DEMO_USER_ID", "demo-user")
