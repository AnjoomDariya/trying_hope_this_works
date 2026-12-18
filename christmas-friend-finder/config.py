"""Application and Neon PostgreSQL configuration for Christmas Friend Finder."""

import os
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

from dotenv import load_dotenv


BASE_DIR = os.path.dirname(os.path.abspath(__file__))
load_dotenv(os.path.join(BASE_DIR, ".env"))


def _get_env(*names: str) -> str | None:
    """Return the first defined non-empty environment variable among names."""
    for name in names:
        val = os.environ.get(name)
        if val is not None and val != "":
            return val
    return None


def _normalize_database_url(raw_url: str) -> str:
    """Normalize PostgreSQL URLs for psycopg 3 and require SSL for remote hosts."""
    url = raw_url.strip()
    if url.startswith("postgres://"):
        url = "postgresql://" + url[len("postgres://") :]

    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    query_items = dict(parse_qsl(parsed.query, keep_blank_values=True))

    if host and host not in ("localhost", "127.0.0.1") and "sslmode" not in query_items:
        query_items["sslmode"] = "require"

    return urlunparse(parsed._replace(query=urlencode(query_items)))


def _load_database_url() -> str:
    """Resolve Neon / PostgreSQL connection URL strictly from environment variables."""
    raw_url = _get_env("DATABASE_URL", "POSTGRES_URL", "POSTGRES_URL_NON_POOLING")
    if not raw_url:
        raise RuntimeError(
            "Missing required PostgreSQL environment variable: DATABASE_URL "
            "(or POSTGRES_URL / POSTGRES_URL_NON_POOLING). "
            "Configure your Neon PostgreSQL connection string in Vercel Environment Variables "
            "or in your local .env file."
        )
    return _normalize_database_url(raw_url)


def _load_secret_key() -> str:
    """Load Flask secret key strictly from environment variables."""
    secret = _get_env("FLASK_SECRET_KEY", "SECRET_KEY")
    if not secret:
        raise RuntimeError(
            "FLASK_SECRET_KEY (or SECRET_KEY) environment variable must be set."
        )
    return secret


class Config:
    """Centralized configuration loaded strictly from environment variables."""

    IS_PRODUCTION = bool(
        os.environ.get("VERCEL")
        or os.environ.get("VERCEL_ENV") == "production"
        or os.environ.get("FLASK_ENV") == "production"
    )

    SECRET_KEY = _load_secret_key()

    # Neon / PostgreSQL connection string (never exposed to frontend)
    DATABASE_URL = _load_database_url()

    # Organizer passcode loaded from environment (never hardcoded)
    ORGANIZER_PIN = os.environ.get("ORGANIZER_PIN", "")

    # Default participants seeded only when the Participants table is empty
    DEFAULT_PARTICIPANTS = [
        "Ratheesh Sir",
        "Sunil Sir",
        "Kiran Sir",
        "Anjoom",
        "Ashtami",
        "Diya",
        "Emil",
        "Renvin",
        "Ihsaan",
        "Pranay",
        "Hare Krishna",
        "Adithyan",
        "Amrutha (Outreach)",
        "Chinchina",
        "Alan",
        "Arya",
        "Kavitha",
        "Aswin",
        "Razi",
        "Nashid",
        "Hathim",
        "Sadee",
        "Vyshnav",
        "Hashim",
        "Aravind",
        "Keerthana",
        "Saniya",
        "Davis",
        "Vinayak",
        "Izzet",
        "Amrutha (Event)",
        "Sreehari",
        "Anto",
        "Miqdad",
        "Ann Mariya",
    ]
