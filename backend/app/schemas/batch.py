from datetime import datetime
from typing import List, Optional
from uuid import UUID

from pydantic import BaseModel, Field


class BatchCounts(BaseModel):
    scraped: Optional[int] = Field(default=None, ge=0)
    ranked: Optional[int] = Field(default=None, ge=0)
    shortlisted: Optional[int] = Field(default=None, ge=0)
    excluded: Optional[int] = Field(default=None, ge=0)
    unreachable: Optional[int] = Field(default=None, ge=0)
    notes: Optional[str] = None


class BatchItem(BaseModel):
    application_id: UUID
    connector: Optional[str] = None


class BatchPut(BatchCounts):
    items: List[BatchItem] = []


class Batch(BatchCounts):
    id: UUID
    label: str
    created_at: datetime

    class Config:
        from_attributes = True
