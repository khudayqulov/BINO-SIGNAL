"""Common timezone normalization for server-side analytics and SLA calculations."""
from datetime import timezone


def as_utc(value):
    """Treat timezone-naive database timestamps as UTC and return aware UTC values."""
    if value is None:
        return None
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)
