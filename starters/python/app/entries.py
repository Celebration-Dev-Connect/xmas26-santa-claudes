"""Saving and reading guestbook entries. A good place to start changing things."""

from sqlalchemy import Engine, select
from sqlalchemy.orm import Session

from app.db import Entry

MAX_NAME = 60
MAX_MESSAGE = 500


def add_entry(engine: Engine, name: str, message: str) -> Entry:
    name = name.strip()[:MAX_NAME] or "Anonymous"
    message = message.strip()[:MAX_MESSAGE]
    if not message:
        raise ValueError("Write a message first.")
    with Session(engine, expire_on_commit=False) as session:
        entry = Entry(name=name, message=message)
        session.add(entry)
        session.commit()
        return entry


def list_entries(engine: Engine, limit: int = 20) -> list[Entry]:
    """The newest entries first."""
    with Session(engine) as session:
        query = select(Entry).order_by(Entry.created_at.desc(), Entry.id.desc()).limit(limit)
        return list(session.scalars(query))
