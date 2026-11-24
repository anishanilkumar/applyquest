import uuid
from datetime import datetime, timezone

from sqlalchemy import Column, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import UUID

from app.db.base_class import Base


class Batch(Base):
    """One scrape -> rank -> apply run: the funnel counts /rank and /apply saw.

    The drafts themselves are Applications carrying the same `batch` label;
    this row holds what only the ai-job-search repo knows (how many postings
    were scraped, ranked, shortlisted, excluded or unreachable).
    """
    __table_args__ = (UniqueConstraint("user_id", "label", name="uq_batch_user_label"),)

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("user.id"), nullable=False)
    label = Column(String, nullable=False)  # "2026-11-24", "2026-11-19b"
    scraped = Column(Integer, nullable=True)
    ranked = Column(Integer, nullable=True)
    shortlisted = Column(Integer, nullable=True)
    excluded = Column(Integer, nullable=True)
    unreachable = Column(Integer, nullable=True)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc).replace(tzinfo=None))
