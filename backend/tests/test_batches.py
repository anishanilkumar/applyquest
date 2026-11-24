from types import SimpleNamespace
from unittest.mock import MagicMock
from uuid import uuid4

import pytest
from fastapi import HTTPException

from app.api.v1.endpoints.batches import put_batch
from app.schemas.batch import BatchPut


def make_db(batch, applications):
    db = MagicMock()

    def query(model):
        q = MagicMock()
        if model.__name__ == "Batch":
            q.filter.return_value.first.return_value = batch
        else:
            q.filter.return_value.all.return_value = applications
        return q

    db.query.side_effect = query
    return db


USER = SimpleNamespace(id="user-1")


def test_put_creates_the_batch_and_tags_applications():
    app = SimpleNamespace(id=uuid4(), batch=None, connector=None)
    db = make_db(None, [app])

    batch = put_batch(
        label=" 2026-11-24 ", db=db, current_user=USER,
        body=BatchPut(scraped=142, ranked=66, items=[{"application_id": app.id, "connector": "stepstone-search"}]),
    )

    assert (batch.label, batch.scraped, batch.ranked, batch.shortlisted) == ("2026-11-24", 142, 66, None)
    assert (app.batch, app.connector) == ("2026-11-24", "stepstone-search")
    db.add.assert_called_once()


def test_put_again_changes_only_what_is_sent():
    existing = SimpleNamespace(label="2026-11-24", scraped=142, ranked=66, shortlisted=None, excluded=None,
                               unreachable=None, notes=None)
    app = SimpleNamespace(id=uuid4(), batch="2026-11-24", connector="freehire-search")
    db = make_db(existing, [app])

    put_batch(label="2026-11-24", db=db, current_user=USER,
              body=BatchPut(shortlisted=51, items=[{"application_id": app.id}]))

    assert (existing.scraped, existing.ranked, existing.shortlisted) == (142, 66, 51)
    assert app.connector == "freehire-search"  # no connector sent, none overwritten
    db.add.assert_not_called()


def test_an_unknown_application_is_a_404_and_nothing_commits():
    db = make_db(None, [])
    with pytest.raises(HTTPException) as err:
        put_batch(label="x", db=db, current_user=USER, body=BatchPut(items=[{"application_id": uuid4()}]))
    assert err.value.status_code == 404
    db.commit.assert_not_called()
