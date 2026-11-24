from sqlalchemy import Column, String, Integer, DateTime, Boolean, Enum, Text, ForeignKey, Date, Float
from sqlalchemy.orm import relationship
from sqlalchemy.dialects.postgresql import UUID
import uuid
from datetime import datetime, date, timezone
import enum
from app.db.base_class import Base

class ApplicationStatus(str, enum.Enum):
    SHORTLISTED = "Shortlisted"
    APPLIED = "Applied"
    REPLIED = "Replied"
    PHONE_SCREEN = "Phone Screen"
    TECHNICAL_ROUND_1 = "Technical Round 1"
    TECHNICAL_ROUND_2 = "Technical Round 2"
    FINAL_ROUND = "Final Round"
    OFFER = "Offer"
    REJECTED = "Rejected"
    GHOSTED = "Ghosted"
    # A draft the user decided not to send. Never counted as sent.
    NOT_APPLYING = "Not Applying"

class GermanLevel(str, enum.Enum):
    NONE = "None"
    BASIC = "Basic"
    FLUENT = "Fluent"

class ApplicationEffort(str, enum.Enum):
    FULL = "Full"
    LIGHT = "Light"
    GENERIC = "Generic"
    UNKNOWN = "Unknown"

class Application(Base):
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("user.id"), nullable=False)
    company_name = Column(String, nullable=False)
    position_title = Column(String, nullable=False)
    location = Column(String, nullable=False)
    job_url = Column(String, nullable=True)
    salary_range = Column(String, nullable=True)
    tech_stack = Column(String, nullable=True)
    status = Column(Enum(ApplicationStatus), default=ApplicationStatus.SHORTLISTED, nullable=False)
    visa_sponsorship = Column(Boolean, default=False)
    german_requirement = Column(Enum(GermanLevel), default=GermanLevel.NONE)
    relocation_support = Column(Boolean, default=False)
    effort = Column(Enum(ApplicationEffort), default=ApplicationEffort.UNKNOWN, nullable=False, server_default=ApplicationEffort.UNKNOWN.name)
    job_board_source = Column(String, nullable=True)
    priority_stars = Column(Integer, default=0)
    notes = Column(Text, nullable=True)
    applied_date = Column(Date, default=date.today)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc).replace(tzinfo=None))
    updated_at = Column(DateTime, default=lambda: datetime.now(timezone.utc).replace(tzinfo=None), onupdate=lambda: datetime.now(timezone.utc).replace(tzinfo=None))
    referral_contact_id = Column(UUID(as_uuid=True), ForeignKey("networkcontact.id", ondelete="SET NULL"), nullable=True)
    # Written by the ai-job-search workflow that drafts the CV and cover letter:
    # its 0-100 fit score, role category, and the file names of the documents
    # prepared for the application (names only — the documents stay local).
    fit_score = Column(Integer, nullable=True)
    role_type = Column(String, nullable=True)
    cv_file = Column(String, nullable=True)
    cover_letter_file = Column(String, nullable=True)
    research_file = Column(String, nullable=True)
    # The application's folder under ai-job-search's documents/applications/
    # (posting, submitted documents, interview prep packs). A folder name only.
    archive_dir = Column(String, nullable=True)
    # The apply queue's fields, also written by ai-job-search when it drafts:
    # the salary to name when a form asks for an expectation (euros a year),
    # whether salary_range is an estimate rather than taken from the posting,
    # and one thing to check before sending.
    salary_ask = Column(Integer, nullable=True)
    salary_estimated = Column(Boolean, nullable=True)
    heads_up = Column(Text, nullable=True)
    # P(interview) from core/odds.py at the moment it was sent, written by the
    # server (never by a client), so calibration can be checked later.
    predicted_p = Column(Float, nullable=True)
    # How long the application took, in minutes (a sync field).
    minutes_spent = Column(Integer, nullable=True)
    # The scrape -> rank -> apply run this draft came from (a Batch label such
    # as "2026-11-24"), and the portal connector that fetched the posting
    # (e.g. "stepstone-search"). job_board_source is the original board.
    batch = Column(String, nullable=True, index=True)
    connector = Column(String, nullable=True)

    user = relationship("User", back_populates="applications")
    history = relationship("ApplicationHistory", back_populates="application", cascade="all, delete-orphan")
    interviews = relationship("Interview", back_populates="application", cascade="all, delete-orphan", passive_deletes=True)
    network_contacts = relationship("NetworkContact", foreign_keys="NetworkContact.application_id", back_populates="application")
    referral_contact = relationship("NetworkContact", primaryjoin="Application.referral_contact_id==NetworkContact.id", post_update=True, uselist=False)

class ApplicationHistory(Base):
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    application_id = Column(UUID(as_uuid=True), ForeignKey("application.id"), nullable=False)
    old_status = Column(Enum(ApplicationStatus), nullable=True)
    new_status = Column(Enum(ApplicationStatus), nullable=False)
    changed_at = Column(DateTime, default=lambda: datetime.now(timezone.utc).replace(tzinfo=None))
    notes = Column(Text, nullable=True)

    application = relationship("Application", back_populates="history")


# Registered here so any process that loads Application (the scheduler, the
# demo seed) can resolve the Application.interviews relationship.
from app.models.interview import Interview  # noqa: E402,F401
