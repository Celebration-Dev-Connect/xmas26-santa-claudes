import pytest

from app.db import open_db
from app.entries import add_entry, list_entries


def test_saved_data_survives_reopening_the_database(tmp_path):
    url = f"sqlite:///{tmp_path}/app.db"
    add_entry(open_db(url), "Ana", "Still here after a restart")

    entries = list_entries(open_db(url))
    assert [e.message for e in entries] == ["Still here after a restart"]


def test_empty_message_is_refused(tmp_path):
    with pytest.raises(ValueError, match="Write a message first."):
        add_entry(open_db(f"sqlite:///{tmp_path}/app.db"), "Ana", "   ")


def test_postgres_urls_get_the_psycopg_driver():
    from app.db import database_url

    assert database_url("postgres://u:p@h:5432/d?sslmode=require").startswith("postgresql+psycopg://")
