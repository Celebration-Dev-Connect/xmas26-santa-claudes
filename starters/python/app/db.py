"""One database for local and deployed.

- Deployed: the Launchpad sets DATABASE_URL to your team's own Postgres database.
- On your laptop: no DATABASE_URL, so it uses a SQLite file in ./.data (nothing to install).
  Set DATABASE_URL yourself to use any other database.
"""

import os
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import DateTime, Engine, Integer, String, create_engine
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class Entry(Base):
    """Your tables. Add columns or new classes here; they're created on startup."""

    __tablename__ = "entries"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(60))
    message: Mapped[str] = mapped_column(String(500))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )


def database_url(url: str | None = None) -> str:
    url = url if url is not None else os.environ.get("DATABASE_URL", "")
    if not url:
        Path(".data").mkdir(exist_ok=True)
        return "sqlite:///./.data/app.db"
    # The Launchpad gives postgres://…; SQLAlchemy wants the driver named.
    for old in ("postgres://", "postgresql://"):
        if url.startswith(old):
            return "postgresql+psycopg://" + url[len(old) :]
    return url


def open_db(url: str | None = None) -> Engine:
    """Open the database and make sure the tables exist."""
    engine = create_engine(database_url(url), pool_pre_ping=True)
    Base.metadata.create_all(engine)
    return engine
