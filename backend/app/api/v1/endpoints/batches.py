from typing import Any, List

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api import deps
from app.models import application as application_model
from app.models import user as user_model
from app.models.batch import Batch
from app.schemas import batch as batch_schema

router = APIRouter()

COUNT_FIELDS = ("scraped", "ranked", "shortlisted", "excluded", "unreachable", "notes")


@router.get("/", response_model=List[batch_schema.Batch])
def read_batches(
    db: Session = Depends(deps.get_db),
    current_user: user_model.User = Depends(deps.get_current_user),
) -> Any:
    """Every batch, newest label first."""
    return (
        db.query(Batch)
        .filter(Batch.user_id == current_user.id)
        .order_by(Batch.label.desc())
        .all()
    )


@router.put("/{label}", response_model=batch_schema.Batch)
def put_batch(
    *,
    label: str,
    body: batch_schema.BatchPut,
    db: Session = Depends(deps.get_db),
    current_user: user_model.User = Depends(deps.get_current_user),
) -> Any:
    """Create or update a batch and tag its applications in one call.

    Only the counts sent are changed. Each item sets the application's batch
    label and connector. Tagging is bookkeeping: no history row, no points.
    Safe to repeat.
    """
    label = label.strip()
    if not label:
        raise HTTPException(status_code=422, detail="label must not be blank")
    batch = db.query(Batch).filter(Batch.user_id == current_user.id, Batch.label == label).first()
    if batch is None:
        batch = Batch(user_id=current_user.id, label=label)
        db.add(batch)
    data = body.dict(exclude_unset=True)
    for field in COUNT_FIELDS:
        if field in data:
            setattr(batch, field, data[field])

    Application = application_model.Application
    ids = [item.application_id for item in body.items]
    owned = {
        a.id: a
        for a in db.query(Application).filter(Application.user_id == current_user.id, Application.id.in_(ids)).all()
    } if ids else {}
    missing = [str(i) for i in ids if i not in owned]
    if missing:
        raise HTTPException(status_code=404, detail=f"Applications not found: {', '.join(missing)}")
    for item in body.items:
        app = owned[item.application_id]
        app.batch = label
        if item.connector is not None:
            app.connector = item.connector

    db.commit()
    db.refresh(batch)
    return batch
