"""BINO SIGNAL. FastAPI + SQLAlchemy working MVP, Zarafshon pilot.

Run: uvicorn app.main:app --reload
Note: citizen submission/voting requires a verified phone by default.
"""
from __future__ import annotations

import csv
import math
import time
import asyncio
import hashlib
import hmac
import io
import ipaddress
import json
import os
import re
import secrets
import threading
from datetime import datetime, timedelta, timezone, date
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
from pathlib import Path
from typing import Annotated, Literal
from urllib.parse import parse_qsl, urlsplit

import httpx
from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Query, Request, Response, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware
from PIL import Image, UnidentifiedImageError
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint, case, create_engine, event, func, inspect, or_, select, BigInteger, delete
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, sessionmaker
from sqlalchemy.exc import IntegrityError

from .utc_utils import as_utc

def tashkent_today() -> date:
    """Current local date in Zarafshon (Asia/Tashkent).

    Windows Python may have no OS IANA time-zone database. tzdata is the
    preferred fix; UTC+05:00 is the valid present-day Uzbekistan fallback.
    Keep day-boundary calculations from causing HTTP 500 without tzdata.
    """
    try:
        tz = ZoneInfo('Asia/Tashkent')
    except ZoneInfoNotFoundError:
        tz = timezone(timedelta(hours=5))
    return datetime.now(tz).date()


ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / 'web'
DATA = ROOT / 'data'
UPLOAD = DATA / 'uploads'
PROOF_UPLOAD = DATA / 'proofs'  # Private: never mounted as static/public files
STAFF_PHOTOS = DATA / 'staff_photos'  # Private until administrator approval
# Owner-only for newly created private storage directories. Existing deployments
# should tighten the permissions of older directories/files in a separate audited
# maintenance step, without changing ownership during an application restart.
DATA.mkdir(mode=0o700, exist_ok=True)
UPLOAD.mkdir(mode=0o700, exist_ok=True)
PROOF_UPLOAD.mkdir(mode=0o700, exist_ok=True)
STAFF_PHOTOS.mkdir(mode=0o700, exist_ok=True)

# Built-in .env loader: no extra dependency. Shell environment overrides .env.
def load_env():
    path = ROOT / '.env'
    if path.exists():
        for row in path.read_text(encoding='utf-8').splitlines():
            if not row or row.lstrip().startswith('#') or '=' not in row:
                continue
            key, value = row.split('=', 1)
            os.environ.setdefault(key.strip(), value.strip().strip('"'))
load_env()

DB_URL = os.getenv('DATABASE_URL', 'sqlite:///./data/bino.db')
if DB_URL.startswith('sqlite:///./'):
    DB_URL = 'sqlite:///' + str(ROOT / DB_URL.removeprefix('sqlite:///./'))


def _engine_options(url: str) -> dict:
    """Connection options per backend.

    SQLite (default, single server): the file is written by the web app, the
    Telegram bot and the background job at the same time, so we keep a busy
    timeout and allow the connection to cross threads.
    PostgreSQL (future multi-instance): a real pool with pre-ping.
    """
    if url.startswith('sqlite'):
        return {'connect_args': {'check_same_thread': False, 'timeout': 5}}
    return {'pool_size': 10, 'max_overflow': 20}


engine = create_engine(DB_URL, pool_pre_ping=True, **_engine_options(DB_URL))


if engine.dialect.name == 'sqlite':
    @event.listens_for(engine, 'connect')
    def _sqlite_pragmas(dbapi_connection, _record):  # pragma: no cover - driver hook
        """WAL + busy timeout: two writers (site + bot) no longer fail instantly.

        synchronous=NORMAL is the documented safe pairing with WAL (a crash can
        lose the last transaction, never corrupt the database).
        """
        cursor = dbapi_connection.cursor()
        try:
            cursor.execute('PRAGMA journal_mode=WAL')
            cursor.execute('PRAGMA busy_timeout=5000')
            cursor.execute('PRAGMA synchronous=NORMAL')
        finally:
            cursor.close()


SessionLocal = sessionmaker(bind=engine, expire_on_commit=False)

class Base(DeclarativeBase):
    pass

class CitizenPhone(Base):
    """Phone shared by the Telegram account owner, never exposed publicly."""
    __tablename__ = 'citizen_phones'
    telegram_id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    phone: Mapped[str] = mapped_column(String(20), unique=True, index=True)
    chat_id: Mapped[int] = mapped_column(BigInteger)
    verified_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

class CitizenPhoneCode(Base):
    __tablename__ = 'citizen_phone_codes'
    code_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    telegram_id: Mapped[int] = mapped_column(BigInteger, index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))

class SmsCitizen(Base):
    """Website/APK verified phone identity, independent from legacy Telegram user IDs."""
    __tablename__ = 'sms_citizens'
    id: Mapped[int] = mapped_column(primary_key=True)
    phone: Mapped[str] = mapped_column(String(20), unique=True, index=True)
    verified_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    full_name: Mapped[str] = mapped_column(String(100), default='')
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

class SmsChallenge(Base):
    __tablename__ = 'sms_challenges'
    phone: Mapped[str] = mapped_column(String(20), primary_key=True)
    code_hash: Mapped[str] = mapped_column(String(64))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    sent_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    attempts: Mapped[int] = mapped_column(Integer, default=0)

class SmsSendLog(Base):
    __tablename__ = 'sms_send_logs'
    id: Mapped[int] = mapped_column(primary_key=True)
    phone_hash: Mapped[str] = mapped_column(String(64), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

class SmsCitizenSession(Base):
    __tablename__ = 'sms_citizen_sessions'
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    citizen_id: Mapped[int] = mapped_column(ForeignKey('sms_citizens.id'))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))

class CitizenNotification(Base):
    __tablename__ = 'citizen_notifications'
    id: Mapped[int] = mapped_column(primary_key=True)
    telegram_id: Mapped[int] = mapped_column(BigInteger, index=True)
    issue_id: Mapped[int] = mapped_column(ForeignKey('issues.id'), index=True)
    text: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    delivered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    attempt_count: Mapped[int] = mapped_column(Integer, default=0)

class CitizenInboxMessage(Base):
    """Private in-site notifications for SMS/Telegram-code verified citizen accounts."""
    __tablename__ = 'citizen_inbox_messages'
    id: Mapped[int] = mapped_column(primary_key=True)
    citizen_id: Mapped[int] = mapped_column(ForeignKey('sms_citizens.id'), index=True)
    issue_id: Mapped[int | None] = mapped_column(ForeignKey('issues.id'), nullable=True)
    kind: Mapped[str] = mapped_column(String(28), default='status')
    text: Mapped[str] = mapped_column(String(350))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

class CitizenSession(Base):
    __tablename__ = 'citizen_sessions'
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    telegram_id: Mapped[int] = mapped_column(BigInteger, index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))

class Staff(Base):
    __tablename__ = 'staff'
    id: Mapped[int] = mapped_column(primary_key=True)
    username: Mapped[str] = mapped_column(String(90), unique=True, index=True)
    display_name: Mapped[str] = mapped_column(String(100), default='')
    salt: Mapped[str] = mapped_column(String(60))
    password_hash: Mapped[str] = mapped_column(String(128))
    role: Mapped[str] = mapped_column(String(30))
    must_change_password: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="0")
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="1")
    deactivated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    deactivated_reason: Mapped[str] = mapped_column(String(300), default='')
    deactivated_by: Mapped[int | None] = mapped_column(Integer, nullable=True)

class StaffDispatchProfile(Base):
    """Private routing permissions maintained by an administrator (NOT the public bio)."""
    __tablename__ = 'staff_dispatch_profiles'
    staff_id: Mapped[int] = mapped_column(ForeignKey('staff.id'), primary_key=True)
    categories_json: Mapped[str] = mapped_column(Text, default='[]')
    zone: Mapped[str] = mapped_column(String(100), default='')
    capacity: Mapped[int] = mapped_column(Integer, default=5)
    available: Mapped[bool] = mapped_column(Boolean, default=True)

class Brigade(Base):
    """Private work brigade. Members are authenticated staff, never public data."""
    __tablename__ = 'brigades'
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(110))
    leader_id: Mapped[int] = mapped_column(ForeignKey('staff.id'), index=True)
    active: Mapped[bool] = mapped_column(Boolean, default=True)

class BrigadeMember(Base):
    __tablename__ = 'brigade_members'
    __table_args__ = (UniqueConstraint('brigade_id', 'staff_id', name='uq_brigade_staff'),)
    id: Mapped[int] = mapped_column(primary_key=True)
    brigade_id: Mapped[int] = mapped_column(ForeignKey('brigades.id'), index=True)
    staff_id: Mapped[int] = mapped_column(ForeignKey('staff.id'), index=True)

class BrigadeIssue(Base):
    __tablename__ = 'brigade_issues'
    issue_id: Mapped[int] = mapped_column(ForeignKey('issues.id'), primary_key=True)
    brigade_id: Mapped[int] = mapped_column(ForeignKey('brigades.id'), index=True)
    brigade_name: Mapped[str] = mapped_column(String(110), default='')
    assigned_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

class BrigadeIssueMember(Base):
    """Immutable crew at moment of dispatch; preserves worker history across roster edits."""
    __tablename__ = 'brigade_issue_members'
    __table_args__ = (UniqueConstraint('issue_id', 'staff_id', name='uq_issue_crew_member'),)
    id: Mapped[int] = mapped_column(primary_key=True)
    issue_id: Mapped[int] = mapped_column(ForeignKey('issues.id'), index=True)
    staff_id: Mapped[int] = mapped_column(ForeignKey('staff.id'), index=True)
    is_leader: Mapped[bool] = mapped_column(Boolean, default=False)

class LoginGuard(Base):
    """One persistent counter per staff account, including all of its login aliases."""
    __tablename__ = 'staff_login_guard'
    staff_id: Mapped[int] = mapped_column(ForeignKey('staff.id'), primary_key=True)
    failures: Mapped[int] = mapped_column(Integer, default=0)
    started: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    blocked_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class SecurityAlert(Base):
    __tablename__ = 'security_alerts'
    id: Mapped[int] = mapped_column(primary_key=True)
    staff_id: Mapped[int] = mapped_column(ForeignKey('staff.id'), index=True)
    text: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    delivered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    attempt_count: Mapped[int] = mapped_column(Integer, default=0)


class StaffToken(Base):
    __tablename__ = 'staff_tokens'
    token_hash: Mapped[str] = mapped_column(String(128), primary_key=True)
    staff_id: Mapped[int] = mapped_column(ForeignKey('staff.id'))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))

class StaffTelegramLink(Base):
    """Staff-owned verified private chat binding, never visible to citizens."""
    __tablename__ = 'staff_telegram_links'
    staff_id: Mapped[int] = mapped_column(ForeignKey('staff.id'), primary_key=True)
    chat_id: Mapped[int] = mapped_column(BigInteger, unique=True, index=True)
    linked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

class StaffTelegramCode(Base):
    __tablename__ = 'staff_telegram_codes'
    code_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    staff_id: Mapped[int] = mapped_column(ForeignKey('staff.id'), index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))

class StaffNotification(Base):
    """Outbox written in same DB transaction as dispatch, sent by telegram_bot.py."""
    __tablename__ = 'staff_notifications'
    id: Mapped[int] = mapped_column(primary_key=True)
    staff_id: Mapped[int] = mapped_column(ForeignKey('staff.id'), index=True)
    issue_id: Mapped[int] = mapped_column(ForeignKey('issues.id'), index=True)
    text: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    delivered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # Read receipt for in-site worker menu; distinct from Telegram delivery.
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    attempt_count: Mapped[int] = mapped_column(Integer, default=0)

class ProfileReviewAlert(Base):
    """Administrator Telegram alert for new staff profile review submissions."""
    __tablename__ = 'profile_review_alerts'
    id: Mapped[int] = mapped_column(primary_key=True)
    staff_id: Mapped[int] = mapped_column(ForeignKey('staff.id'), index=True)
    employee_id: Mapped[int] = mapped_column(ForeignKey('staff.id'), index=True)
    text: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    delivered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    attempt_count: Mapped[int] = mapped_column(Integer, default=0)

class StaffDirectoryProfile(Base):
    __tablename__ = 'staff_directory_profiles'
    staff_id: Mapped[int] = mapped_column(ForeignKey('staff.id'), primary_key=True)
    position: Mapped[str] = mapped_column(String(90), default='')
    organization: Mapped[str] = mapped_column(String(120), default='')
    specialization: Mapped[str] = mapped_column(String(160), default='')
    work_hours: Mapped[str] = mapped_column(String(120), default='')
    about: Mapped[str] = mapped_column(Text, default='')
    public_phone: Mapped[str] = mapped_column(String(25), default='')  # Work contact only; explicitly public
    show_public_phone: Mapped[bool] = mapped_column(Boolean, default=False)
    photo_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    status: Mapped[str] = mapped_column(String(20), default='DRAFT')  # DRAFT/PENDING/PUBLISHED/REJECTED
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    approved_snapshot_json: Mapped[str] = mapped_column(Text, default='')

class StaffProfileReview(Base):
    """Immutable old/new profile submission with employee's explanation. Admin only."""
    __tablename__ = 'staff_profile_reviews'
    id: Mapped[int] = mapped_column(primary_key=True)
    staff_id: Mapped[int] = mapped_column(ForeignKey('staff.id'), index=True)
    before_json: Mapped[str] = mapped_column(Text, default='{}')
    after_json: Mapped[str] = mapped_column(Text, default='{}')
    reason: Mapped[str] = mapped_column(String(500), default='')
    decision: Mapped[str] = mapped_column(String(20), default='PENDING')
    reviewed_by: Mapped[int | None] = mapped_column(ForeignKey('staff.id'), nullable=True)
    submitted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


# v53 WORKER PRO: additive tables, never replace legacy employee or issue records.
class WorkerTaskMeta(Base):
    __tablename__ = 'worker_task_meta'
    issue_id: Mapped[int] = mapped_column(ForeignKey('issues.id'), primary_key=True)
    stage: Mapped[str] = mapped_column(String(20), default='ASSIGNED')
    planned_on: Mapped[date | None] = mapped_column(DateTime, nullable=True)
    changed_by: Mapped[int | None] = mapped_column(ForeignKey('staff.id'), nullable=True)
    changed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

class WorkerHelp(Base):
    __tablename__ = 'worker_help_requests'
    id: Mapped[int] = mapped_column(primary_key=True)
    issue_id: Mapped[int] = mapped_column(ForeignKey('issues.id'), index=True)
    staff_id: Mapped[int] = mapped_column(ForeignKey('staff.id'), index=True)
    kind: Mapped[str] = mapped_column(String(24))
    message: Mapped[str] = mapped_column(String(600))
    status: Mapped[str] = mapped_column(String(20), default='OPEN')
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    acknowledged_by: Mapped[int | None] = mapped_column(ForeignKey('staff.id'), nullable=True)

class WorkerChat(Base):
    __tablename__ = 'worker_chat_messages'
    id: Mapped[int] = mapped_column(primary_key=True)
    issue_id: Mapped[int] = mapped_column(ForeignKey('issues.id'), index=True)
    sender_id: Mapped[int] = mapped_column(ForeignKey('staff.id'), index=True)
    body: Mapped[str] = mapped_column(String(1200))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

class WorkerEvidence(Base):
    __tablename__ = 'worker_evidence'
    id: Mapped[int] = mapped_column(primary_key=True)
    issue_id: Mapped[int] = mapped_column(ForeignKey('issues.id'), index=True)
    staff_id: Mapped[int] = mapped_column(ForeignKey('staff.id'), index=True)
    phase: Mapped[str] = mapped_column(String(8))
    filename: Mapped[str] = mapped_column(String(120))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

class Building(Base):
    __tablename__ = 'buildings'
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(140))
    street: Mapped[str] = mapped_column(String(180), default='')
    number: Mapped[str] = mapped_column(String(45), default='')
    lat: Mapped[float | None] = mapped_column(Float, nullable=True)
    lng: Mapped[float | None] = mapped_column(Float, nullable=True)

class Issue(Base):
    __tablename__ = 'issues'
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(40), unique=True, index=True)
    title: Mapped[str] = mapped_column(String(150))
    category: Mapped[str] = mapped_column(String(40), index=True)
    description: Mapped[str] = mapped_column(Text)
    address: Mapped[str] = mapped_column(String(260), default='')
    building_id: Mapped[int | None] = mapped_column(ForeignKey('buildings.id'), nullable=True)
    lat: Mapped[float | None] = mapped_column(Float, nullable=True)
    lng: Mapped[float | None] = mapped_column(Float, nullable=True)
    photo_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    phone: Mapped[str] = mapped_column(String(30))  # NEVER serialize publicly
    identity: Mapped[str] = mapped_column(String(120), index=True)
    tracking_secret_hash: Mapped[str] = mapped_column(String(128))
    status: Mapped[str] = mapped_column(String(30), default='NEW', index=True)
    moderation_status: Mapped[str] = mapped_column(String(20), default='PENDING', index=True)
    public_title: Mapped[str | None] = mapped_column(String(150), nullable=True)
    public_description: Mapped[str | None] = mapped_column(Text, nullable=True)
    public_area: Mapped[str | None] = mapped_column(String(160), nullable=True)
    public_text_approved_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    public_photo_draft_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    public_photo_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    assigned_to: Mapped[int | None] = mapped_column(ForeignKey('staff.id'), nullable=True)
    resolution_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

class IssueEvent(Base):
    """Public-to-owner progress timeline; never contains reporter phone number."""
    __tablename__ = 'issue_events'
    id: Mapped[int] = mapped_column(primary_key=True)
    issue_id: Mapped[int] = mapped_column(ForeignKey('issues.id'), index=True)
    status: Mapped[str] = mapped_column(String(30))
    message: Mapped[str] = mapped_column(Text, default='')
    actor: Mapped[str] = mapped_column(String(32), default='system')
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

class StaffAction(Base):
    """Audit of actions actually performed by the authenticated staff member."""
    __tablename__ = 'staff_actions'
    id: Mapped[int] = mapped_column(primary_key=True)
    staff_id: Mapped[int] = mapped_column(ForeignKey('staff.id'), index=True)
    issue_id: Mapped[int] = mapped_column(ForeignKey('issues.id'), index=True)
    action: Mapped[str] = mapped_column(String(35))
    note: Mapped[str] = mapped_column(String(1000), default='')
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

class IssueProof(Base):
    __tablename__ = 'issue_proofs'
    id: Mapped[int] = mapped_column(primary_key=True)
    issue_id: Mapped[int] = mapped_column(ForeignKey('issues.id'), index=True)
    staff_id: Mapped[int] = mapped_column(ForeignKey('staff.id'))
    photo_name: Mapped[str] = mapped_column(String(120))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

class OwnerPhotoApproval(Base):
    """A revocable grant for one reviewed after-photo, never a public URL."""
    __tablename__ = 'owner_photo_approvals'
    issue_id: Mapped[int] = mapped_column(ForeignKey('issues.id'), primary_key=True)
    admin_id: Mapped[int] = mapped_column(ForeignKey('staff.id'))
    filename: Mapped[str] = mapped_column(String(120))
    digest: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class IssueFeedback(Base):
    """One owner rating/comment per resolved issue; visible to owner and staff only."""
    __tablename__ = 'issue_feedback'
    issue_id: Mapped[int] = mapped_column(ForeignKey('issues.id'), primary_key=True)
    stars: Mapped[int] = mapped_column(Integer)
    comment: Mapped[str] = mapped_column(String(700), default='')
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

class Vote(Base):
    __tablename__ = 'votes'
    __table_args__ = (UniqueConstraint('issue_id', 'identity', name='uq_issue_identity'),)
    id: Mapped[int] = mapped_column(primary_key=True)
    issue_id: Mapped[int] = mapped_column(ForeignKey('issues.id'), index=True)
    identity: Mapped[str] = mapped_column(String(120))

CATEGORIES = [
    ('roads', '🛣️ Yo‘llar va asfalt', 'city'),
    ('lights', '💡 Ko‘cha yoritilishi', 'city'),
    ('waste', '🗑️ Chiqindilar', 'city'),
    ('pipes', '💧 Ko‘cha suv quvurlari', 'city'),
    ('parks', '🌳 Obodonlashtirish', 'city'),
    ('traffic', '🚦 Yo‘l belgilari', 'city'),
    ('cold_water', '🚰 Sovuq suv', 'building'),
    ('hot_water', '♨️ Issiq suv', 'building'),
    ('electricity', '⚡ Elektr energiyasi', 'building'),
    ('internet', '🌐 Internet ishlamay qolishi', 'city'),
    ('heating', '🔥 Isitish', 'building'),
    ('lift', '🛗 Lift', 'building'),
    ('building', '🏚️ Bino holati', 'building'),
    ('other', '➕ Boshqa muammo', 'city'),
]
CATEGORY_IDS = {cat[0] for cat in CATEGORIES}
STATUS_SET = {'NEW', 'REVIEWING', 'FORWARDED', 'IN_PROGRESS', 'PENDING_REVIEW', 'RESOLVED', 'REJECTED'}
CLOSED_STATUSES = {'RESOLVED', 'REJECTED'}

RELEASE_BUILD = 'v87-current-features-cleanup'
_APP_ENV = (os.getenv('APP_ENV') or 'development').strip().lower()
# The interactive API schema is a development tool. On a public deployment it
# only hands an attacker a complete map of every endpoint, so it stays off there.
_PUBLIC_API_DOCS = _APP_ENV not in ('production', 'staging')
app = FastAPI(
    title='BINO SIGNAL API',
    version='0.1.0',
    docs_url='/docs' if _PUBLIC_API_DOCS else None,
    redoc_url='/redoc' if _PUBLIC_API_DOCS else None,
    openapi_url='/openapi.json' if _PUBLIC_API_DOCS else None,
)


class CachedStaticFiles(StaticFiles):
    """Static assets are content-versioned in the HTML (`?v=...`).

    A versioned request can be cached for a year as immutable, so a returning
    visitor re-downloads nothing; an unversioned one gets a short TTL. Only
    /static uses this class — /photos holds citizen uploads and must not be
    cached by shared proxies.
    """

    async def get_response(self, path, scope):
        response = await super().get_response(path, scope)
        if response.status_code in (200, 304):
            query = scope.get('query_string', b'').decode('latin-1')
            if 'v=' in query:
                response.headers['Cache-Control'] = 'public, max-age=31536000, immutable'
            else:
                response.headers['Cache-Control'] = 'public, max-age=3600'
        return response


# Fail closed on unrecognized Host headers when deployed to a public domain.
if os.getenv('APP_ENV') in ('production', 'staging'):
    allowed = [x.strip() for x in os.getenv('ALLOWED_HOSTS', '').split(',') if x.strip()]
    if not allowed:
        raise RuntimeError('Productionda ALLOWED_HOSTS=your.domain majburiy')
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=allowed)
app.mount('/static', CachedStaticFiles(directory=str(WEB)), name='static')
app.mount('/assets', StaticFiles(directory=str(ROOT / 'assets')), name='map-assets')
# BINO_PUBLIC_PRIVACY_GATE_V1
# Citizen photos are served through a moderated API route below.

def allowed_write_origin(request: Request, origin: str) -> bool:
    """Validate the *scheme and authority*, not merely the Host header.

    An http:// Origin to an HTTPS staging site is cross-origin even when its
    hostname matches. Trust PUBLIC_URL (HTTPS only) behind the Nginx TLS proxy;
    the direct backend request may appear as HTTP on loopback. The normal
    development server instead compares against its actual origin.
    """
    try:
        parsed = urlsplit(origin)
        if (not parsed.hostname or parsed.username or parsed.password or
                parsed.path or parsed.query or parsed.fragment or
                parsed.scheme not in ('http', 'https')):
            return False
        if os.getenv('APP_ENV', '').lower() in ('staging', 'production'):
            expected = urlsplit(os.getenv('PUBLIC_URL', ''))
            return (parsed.scheme == 'https' and
                    parsed.scheme == expected.scheme and
                    parsed.netloc.casefold() == expected.netloc.casefold())
        return (parsed.scheme == request.url.scheme and
                parsed.netloc.casefold() == request.headers.get('host', '').casefold())
    except ValueError:
        return False


def rate_client_ip(request: Request) -> str:
    """Only honor a proxy-supplied IP for an explicitly trusted *socket peer*.

    If a reverse proxy forwards to local Uvicorn and the ASGI server has not
    already resolved a trustworthy client address, request.client can be
    127.0.0.1 for everyone, accidentally sharing all application-level quotas.
    Set TRUSTED_PROXY_IPS and Nginx `proxy_set_header X-Real-IP $remote_addr;`
    together; NEVER trust an arbitrary Internet-supplied X-Forwarded-For header.
    """
    peer = request.client.host if request.client else 'unknown'
    trusted = {item.strip() for item in os.getenv('TRUSTED_PROXY_IPS', '').split(',')
               if item.strip()}
    if peer not in trusted:
        return peer
    claimed = request.headers.get('x-real-ip', '').strip()
    try:
        return str(ipaddress.ip_address(claimed))
    except ValueError:
        return peer


# Headers protect against MIME confusion and clickjacking. A cautious CSP keeps
# Leaflet tiles and inline map styles compatible.
@app.middleware('http')
async def security_headers(request: Request, call_next):
    # Reject cross-site browser form/JSON writes, including CSRF against citizen cookies.
    # Non-browser API clients without an Origin header continue to work.
    if request.method in {'POST', 'PATCH', 'PUT', 'DELETE'} and request.url.path.startswith('/api/'):
        # Browsers set Sec-Fetch-Site even when Origin is missing. Cross-site
        # requests must not mutate cookie-authenticated API state.
        if request.headers.get('sec-fetch-site', '').lower() == 'cross-site':
            return JSONResponse(status_code=403, content={'detail':'Cross-site so‘rov bloklandi'})
        origin = request.headers.get('origin')
        if origin and not allowed_write_origin(request, origin):
            return JSONResponse(status_code=403, content={'detail':'Boshqa saytdan yuborilgan so‘rov bloklandi'})
    response = await call_next(request)
    response.headers['X-Content-Type-Options'] = 'nosniff'
    response.headers['Referrer-Policy'] = 'strict-origin-when-cross-origin'
    response.headers['Cross-Origin-Resource-Policy'] = 'same-origin'
    response.headers['X-Permitted-Cross-Domain-Policies'] = 'none'
    response.headers['X-Frame-Options'] = 'DENY' if request.url.path.startswith('/xodim') or request.url.path.startswith('/staff') else 'SAMEORIGIN'
    response.headers['Permissions-Policy'] = 'geolocation=(self), camera=(self), microphone=(), payment=()'
    staff_page = request.url.path.startswith(('/xodim', '/staff'))
    ancestors = "'none'" if staff_page else "'self'"
    response.headers['Content-Security-Policy'] = (f"frame-ancestors {ancestors}; default-src 'self'; base-uri 'self'; object-src 'none'; "
        "script-src 'self' https://unpkg.com https://cdn.jsdelivr.net; "
        "style-src 'self' 'unsafe-inline' https://unpkg.com https://cdn.jsdelivr.net; "
        "img-src 'self' data: blob: https:; font-src 'self' data:; "
        "connect-src 'self' https:; form-action 'self'")
    if os.getenv('APP_ENV') in ('production', 'staging') and request.url.scheme == 'https':
        response.headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains'
    if staff_page or request.url.path.startswith(
            ('/api/similar-issues', '/api/staff/', '/api/my/', '/api/citizen/', '/api/track', '/api/issues/')) or request.url.path == '/api/issues':
        response.headers['Cache-Control'] = 'no-store'
    return response

# Defense in depth: in-memory limits apply per process. Multi-worker/cloud
# deployment needs matching limits at Nginx or a shared store (e.g. Redis).
_rate_lock = threading.Lock()
_rate_hits: dict[str, list[float]] = {}
def check_rate(request: Request, scope: str, max_requests: int, interval: int):
    key = scope + ':' + rate_client_ip(request)
    now = time.monotonic()
    with _rate_lock:
        if len(_rate_hits) >= 5000 and key not in _rate_hits:
            # Scavenge stale identities before refusing to allocate another key.
            for old in list(_rate_hits):
                _rate_hits[old] = [t for t in _rate_hits[old] if t > now - 3600]
                if not _rate_hits[old]: del _rate_hits[old]
        # Cap cardinality: a stream of distinct usernames may otherwise grow
        # the per-process rate-limit dictionary without bound.
        if key not in _rate_hits and len(_rate_hits) >= 5000:
            raise HTTPException(429, 'So‘rovlar juda ko‘p, keyinroq urinib ko‘ring',
                                headers={'Retry-After': '60'})
        hits = [t for t in _rate_hits.get(key, []) if now - t < interval]
        if len(hits) >= max_requests:
            raise HTTPException(429, 'So‘rovlar juda ko‘p, keyinroq urinib ko‘ring',
                                headers={'Retry-After': str(max(1, int(interval - (now - hits[0]))))})
        hits.append(now)
        _rate_hits[key] = hits

def queue_citizen_notification(db: Session, issue: Issue, text: str, kind: str = 'status'):
    """Persist notice with the issue transaction; don't send identifying details externally.

    v35 Telegram code login creates sms:<id> citizen identities. Older
    citizen:<telegram_id> identities retain their existing notification outbox.
    """
    if issue.identity.startswith('sms:'):
        try:
            person_id = int(issue.identity.partition(':')[2])
        except ValueError:
            return
        if person_id > 0:
            db.add(CitizenInboxMessage(citizen_id=person_id, issue_id=issue.id,
                                       kind=kind[:28], text=f'{issue.code} — {text[:270]}'))
    elif issue.identity.startswith('citizen:'):
        try:
            citizen_id = int(issue.identity.partition(':')[2])
        except ValueError:
            return
        db.add(CitizenNotification(telegram_id=citizen_id, issue_id=issue.id,
                                   text=f'🏙️ {issue.code} — {text[:300]}'))


def queue_staff_notification(db: Session, issue: Issue, staff_ids: list[int]):
    """No phone number in Telegram messages; only authorized staff receives an alert."""
    message = f'🚨 Yangi vazifa: {issue.code}\n{issue.title[:120]}\n📍 {issue.address[:180]}\n🔎 /xodim kabinetida oching.'
    for sid in set(staff_ids):
        db.add(StaffNotification(staff_id=sid, issue_id=issue.id, text=message))
    # Independent Web Push outbox, committed atomically with the task assignment.
    from .smart_features import queue_push
    queue_push(db, issue, list(set(staff_ids)), f'{issue.code}: yangi vazifa biriktirildi')


def get_db():
    with SessionLocal() as db:
        yield db

def hash_password(password: str, salt: str) -> str:
    return hashlib.pbkdf2_hmac('sha256', password.encode(), bytes.fromhex(salt), 310_000).hex()

def create_staff_if_missing(db: Session, username: str, password: str, role: str, display_name: str = ''):
    if not username or not password:
        return
    if db.scalar(select(Staff).where(Staff.username == username)):
        return
    salt = secrets.token_hex(16)
    db.add(Staff(username=username, display_name=display_name.strip()[:100], salt=salt, password_hash=hash_password(password, salt), role=role))
    db.commit()

def assert_staging_configuration():
    """Fail closed before DB initialization in a HTTPS/password-protected pilot.

    Production remains intentionally disabled; this gate is not a public-launch audit.
    """
    if os.getenv('COOKIE_SECURE') != '1':
        raise RuntimeError('Staging: COOKIE_SECURE=1 shart')
    if os.getenv('REQUIRE_VERIFIED_PHONE') != '1':
        raise RuntimeError('Staging: REQUIRE_VERIFIED_PHONE=1 shart')
    if os.getenv('SMS_PROVIDER', 'disabled').lower() != 'disabled':
        raise RuntimeError('Staging: SMS_PROVIDER=disabled (Telegram bot) shart')
    botname = os.getenv('BOT_USERNAME', '').lstrip('@')
    if not re.fullmatch(r'[a-zA-Z0-9_]{5,32}', botname):
        raise RuntimeError('Staging: BOT_USERNAME haqiqiy Telegram bot nomi bo‘lsin')
    token = os.getenv('BOT_TOKEN', '')
    if ':' not in token or len(token) < 20:
        raise RuntimeError('Staging: yangi BOT_TOKEN maxfiy konfiguratsiyada shart')
    public_url = os.getenv('PUBLIC_URL', '').strip()
    from urllib.parse import urlsplit
    parsed = urlsplit(public_url)
    hosts = [x.strip().lower() for x in os.getenv('ALLOWED_HOSTS', '').split(',') if x.strip()]
    if parsed.scheme != 'https' or not parsed.hostname or parsed.path not in ('', '/') or parsed.username or parsed.password:
        raise RuntimeError('Staging: PUBLIC_URL=https://domen.uz shaklida bo‘lsin')
    if parsed.hostname.lower() not in hosts or '*' in hosts:
        raise RuntimeError('Staging: ALLOWED_HOSTS domen bilan bir xil bo‘lsin; * mumkin emas')
    admin_name = os.getenv('ADMIN_USERNAME', '').strip()
    admin_password = os.getenv('ADMIN_PASSWORD', '')
    if not admin_name or len(admin_password) < 16 or any(
        term in admin_password.upper() for term in ('CHANGE_', 'ADMIN_123', 'PASSWORD')
    ):
        raise RuntimeError('Staging: kuchli ADMIN_USERNAME/ADMIN_PASSWORD shart')
    worker_username = os.getenv('WORKER_USERNAME', '').strip()
    worker_password = os.getenv('WORKER_PASSWORD', '')
    if bool(worker_username) != bool(worker_password):
        raise RuntimeError('Staging: WORKER_USERNAME/WORKER_PASSWORD birga berilsin')
    if worker_password and (len(worker_password) < 16 or any(
        term in worker_password.upper() for term in ('CHANGE_', 'WORKER_123', 'PASSWORD')
    )):
        raise RuntimeError('Staging: kuchli WORKER_PASSWORD shart')
    # SQLite is the default single-server backend; PostgreSQL is supported for a
    # multi-instance deployment. Anything else has no migration path yet.
    if not (DB_URL.startswith('sqlite:///') or DB_URL.startswith('postgresql')):
        raise RuntimeError('Staging FAQAT SQLite yoki PostgreSQL bilan ishlaydi')



def migrate_worker_pro_schema(db_engine):
    """Conservative additive SQLite migration for older Worker Pro installations.

    Never drop/recreate tables, reset credentials, or overwrite old staff/issue
    records. Only explicit nullable/defaulted fields may be added.
    """
    definitions = {
        'worker_task_meta': {
            'stage': "VARCHAR(20) NOT NULL DEFAULT 'ASSIGNED'",
            'planned_on': 'DATETIME',
            'changed_by': 'INTEGER',
            'changed_at': 'DATETIME',
        },
        'worker_help_requests': {
            'kind': "VARCHAR(24) NOT NULL DEFAULT 'other'",
            'message': "VARCHAR(600) NOT NULL DEFAULT ''",
            'status': "VARCHAR(20) NOT NULL DEFAULT 'OPEN'",
            'created_at': 'DATETIME',
            'acknowledged_by': 'INTEGER',
        },
        'worker_chat_messages': {'created_at': 'DATETIME'},
        'worker_evidence': {'created_at': 'DATETIME'},
        # A v41/v52 installation can have a partial directory/dispatch
        # table even though the Worker Pro tables have already migrated.
        # Both are read by /worker-pro/summary, and previously raised 500.
        'staff_directory_profiles': {
            'work_hours': "VARCHAR(120) NOT NULL DEFAULT ''",
        },
        'staff_dispatch_profiles': {
            'zone': "VARCHAR(100) NOT NULL DEFAULT ''",
            'available': 'BOOLEAN NOT NULL DEFAULT 1',
        },
        'staff_notifications': {'read_at': 'DATETIME'},
    }
    inspector = inspect(db_engine)
    missing = [(table, col, spec)
               for table, schema in definitions.items()
               if inspector.has_table(table)
               for col, spec in schema.items()
               if col not in {item['name'] for item in inspector.get_columns(table)}]
    # A genuine legacy table missing a key column cannot safely be fixed
    # by ADD COLUMN; that requires an explicit data migration. Report it
    # at startup rather than shipping a silently failing Worker dashboard.
    essential = {
        'worker_task_meta': ('issue_id',),
        'worker_help_requests': ('id','issue_id','staff_id'),
        'worker_chat_messages': ('id','issue_id','sender_id','body'),
        'worker_evidence': ('id','issue_id','staff_id','phase','filename'),
    }
    for table, keys in essential.items():
        if inspector.has_table(table):
            existing = {column['name'] for column in inspector.get_columns(table)}
            absent = [key for key in keys if key not in existing]
            if absent:
                raise RuntimeError(
                    'Worker Pro schema nomosligi: ' + table + ' ustunlar: ' + ', '.join(absent) +
                    '. CHECK_WORKER_V67_WINDOWS.bat diagnostikasini ishga tushiring.'
                )
    if not missing:
        return []
    # Make a consistent backup (SQLite WAL safe) BEFORE changing the schema.
    if db_engine.dialect.name == 'sqlite':
        import sqlite3
        from sqlalchemy.engine import make_url
        database = make_url(str(db_engine.url)).database
        if database and database != ':memory:':
            source = Path(database)
            if source.is_file():
                backups = source.parent / 'backups'
                backups.mkdir(parents=True, exist_ok=True)
                backup = backups / ('before_v66_worker_migration_' +
                         datetime.now(timezone.utc).strftime('%Y%m%d_%H%M%S_%f') + '.sqlite3')
                with sqlite3.connect(str(source)) as original, sqlite3.connect(str(backup)) as target:
                    original.backup(target)
    with db_engine.begin() as connection:
        for table, col, spec in missing:
            # Table names and columns are hard-coded above, not user input.
            connection.exec_driver_sql(f'ALTER TABLE "{table}" ADD COLUMN "{col}" {spec}')
            if table == 'staff_notifications' and col == 'read_at':
                # Existing notifications predate this feature. Treat them as
                # already seen to avoid reporting years of old tasks as "new".
                connection.exec_driver_sql(
                    'UPDATE staff_notifications SET read_at = COALESCE(created_at, CURRENT_TIMESTAMP) WHERE read_at IS NULL'
                )
    return [f'{table}.{col}' for table, col, _ in missing]


@app.on_event('startup')
def startup():
    if os.getenv('APP_ENV') == 'staging':
        assert_staging_configuration()
    if os.getenv('APP_ENV') == 'production':
        if os.getenv('COOKIE_SECURE') != '1':
            raise RuntimeError('Production uchun COOKIE_SECURE=1 bo‘lishi kerak')
        # SMS OTP implementation is required before public launch. No fake verification.
        raise RuntimeError('Production vaqtincha bloklangan: SMS OTP autentifikatsiyasi va ommaviy xavfsizlik tekshiruvlari tugallanmagan.')
        if not os.getenv('ADMIN_USERNAME') or not os.getenv('ADMIN_PASSWORD'):
            raise RuntimeError('Production: ADMIN_USERNAME va ADMIN_PASSWORD majburiy')
        if bool(os.getenv('WORKER_USERNAME')) != bool(os.getenv('WORKER_PASSWORD')):
            raise RuntimeError('WORKER_USERNAME va WORKER_PASSWORD birga to‘ldiriladi')
        for name in ('ADMIN_PASSWORD', 'WORKER_PASSWORD'):
            value = os.getenv(name, '')
            if value and (len(value) < 16 or 'CHANGE_ME' in value):
                raise RuntimeError(name + ': kuchli, kamida 16 belgili parol tanlang')
    Base.metadata.create_all(engine)

    # Moderation migration: preserve existing reports.
    issue_columns = {
        col['name']
        for col in inspect(engine).get_columns('issues')
    }
    if 'moderation_status' not in issue_columns:
        with engine.begin() as connection:
            connection.exec_driver_sql(
                "ALTER TABLE issues "
                "ADD COLUMN moderation_status VARCHAR(20) "
                "NOT NULL DEFAULT 'PENDING'"
            )

    with engine.begin() as connection:
        connection.exec_driver_sql(
            "CREATE INDEX IF NOT EXISTS "
            "ix_issues_moderation_status "
            "ON issues (moderation_status)"
        )

    # BINO_PUBLIC_FIELDS_MIGRATION_V3364
    # Add nullable approved-public fields without copying private data.
    public_field_types = {
        'public_title': 'VARCHAR(150)',
        'public_description': 'TEXT',
        'public_area': 'VARCHAR(160)',
    }

    existing_public_columns = {
        col['name']
        for col in inspect(engine).get_columns('issues')
    }

    with engine.begin() as connection:
        for column_name, column_type in public_field_types.items():
            if column_name not in existing_public_columns:
                connection.exec_driver_sql(
                    f'ALTER TABLE issues '
                    f'ADD COLUMN {column_name} {column_type}'
                )


    # BINO_PUBLIC_PHOTO_STORAGE_V3372
    # New fields start NULL. Original citizen photos are untouched.
    public_photo_columns = {
        'public_photo_draft_name': 'VARCHAR(120)',
        'public_photo_name': 'VARCHAR(120)',
    }

    existing_photo_columns = {
        col['name']
        for col in inspect(engine).get_columns('issues')
    }

    with engine.begin() as connection:
        for column_name, column_type in public_photo_columns.items():
            if column_name not in existing_photo_columns:
                connection.exec_driver_sql(
                    f'ALTER TABLE issues '
                    f'ADD COLUMN {column_name} {column_type}'
                )

    # BINO_PUBLIC_TEXT_REVIEW_SCHEMA_V3
    # Additive and nullable. Existing public text remains unapproved.
    if 'public_text_approved_hash' not in {
        column['name'] for column in inspect(engine).get_columns('issues')
    }:
        with engine.begin() as connection:
            connection.exec_driver_sql(
                'ALTER TABLE issues ADD COLUMN public_text_approved_hash VARCHAR(64)'
            )

    # create_all() adds indexes only to brand-new tables. An installation made
    # before v97 keeps its issues table without them, and the public list plus
    # /api/my/issues would keep scanning every row. Both SQLite and PostgreSQL
    # understand CREATE INDEX IF NOT EXISTS, so this is safe to run every boot.
    with engine.begin() as connection:
        connection.exec_driver_sql('CREATE INDEX IF NOT EXISTS ix_issues_identity ON issues (identity)')
        connection.exec_driver_sql('CREATE INDEX IF NOT EXISTS ix_issues_created_at ON issues (created_at)')
    # v66: CREATE TABLE IF NOT EXISTS does not migrate columns of pre-existing
    # Worker Pro tables. A partial/old table caused /worker-pro/summary HTTP 500.
    migrate_worker_pro_schema(engine)
    # v32: non-destructive migrations, existing SMS accounts and issues remain valid.
    sms_cols = {col['name'] for col in inspect(engine).get_columns('sms_citizens')}
    with engine.begin() as connection:
        if 'full_name' not in sms_cols:
            connection.exec_driver_sql("ALTER TABLE sms_citizens ADD COLUMN full_name VARCHAR(100) NOT NULL DEFAULT ''")
        if 'created_at' not in sms_cols:
            connection.exec_driver_sql("ALTER TABLE sms_citizens ADD COLUMN created_at DATETIME")
    # Additive migration: preserve existing accounts, passwords and task assignments from v10.
    if 'display_name' not in {col['name'] for col in inspect(engine).get_columns('staff')}:
        with engine.begin() as connection:
            connection.exec_driver_sql("ALTER TABLE staff ADD COLUMN display_name VARCHAR(100) NOT NULL DEFAULT ''")
    # v20: existing employees retain normal login, newly invited employees must change the temporary password.
    if 'must_change_password' not in {col['name'] for col in inspect(engine).get_columns('staff')}:
        with engine.begin() as connection:
            connection.exec_driver_sql("ALTER TABLE staff ADD COLUMN must_change_password BOOLEAN NOT NULL DEFAULT 0")
    # v23: soft-deactivation preserves report histories, ratings and audit links.
    staff_cols = {col['name'] for col in inspect(engine).get_columns('staff')}
    with engine.begin() as connection:
        if 'is_active' not in staff_cols:
            connection.exec_driver_sql("ALTER TABLE staff ADD COLUMN is_active BOOLEAN NOT NULL DEFAULT 1")
        if 'deactivated_at' not in staff_cols:
            connection.exec_driver_sql("ALTER TABLE staff ADD COLUMN deactivated_at DATETIME")
        if 'deactivated_reason' not in staff_cols:
            connection.exec_driver_sql("ALTER TABLE staff ADD COLUMN deactivated_reason VARCHAR(300) NOT NULL DEFAULT ''")
        if 'deactivated_by' not in staff_cols:
            connection.exec_driver_sql("ALTER TABLE staff ADD COLUMN deactivated_by INTEGER")
    # v18: additive, backward-compatible staff work-contact columns (never copy private contact fields).
    profile_columns = {col['name'] for col in inspect(engine).get_columns('staff_directory_profiles')}
    with engine.begin() as connection:
        if 'public_phone' not in profile_columns:
            connection.exec_driver_sql("ALTER TABLE staff_directory_profiles ADD COLUMN public_phone VARCHAR(25) NOT NULL DEFAULT ''")
        if 'show_public_phone' not in profile_columns:
            connection.exec_driver_sql("ALTER TABLE staff_directory_profiles ADD COLUMN show_public_phone BOOLEAN NOT NULL DEFAULT 0")
        if 'approved_snapshot_json' not in profile_columns:
            connection.exec_driver_sql("ALTER TABLE staff_directory_profiles ADD COLUMN approved_snapshot_json TEXT NOT NULL DEFAULT ''")
    with SessionLocal() as db:
        create_staff_if_missing(db, os.getenv('ADMIN_USERNAME', ''), os.getenv('ADMIN_PASSWORD', ''), 'admin', os.getenv('ADMIN_NAME', ''))
        create_staff_if_missing(db, os.getenv('WORKER_USERNAME', ''), os.getenv('WORKER_PASSWORD', ''), 'worker', os.getenv('WORKER_NAME', ''))
    # Buildings are imported explicitly to avoid accidental duplication.

@app.get('/')
def index():
    return FileResponse(WEB / 'index.html')

@app.get('/xodim')
@app.get('/staff')
def staff_portal():
    # The portal shell is public, but every actual staff datum/action is role protected.
    return FileResponse(WEB / 'staff.html', headers={'Cache-Control':'no-store'})

# Public geographic workbench: same FastAPI database as citizen and staff portals.
# Geocoding is server-proxied/rate-limited; only rounded public coordinates leave the site.
from geo_service import GeoService, near_center


def _public_map_issue_rows() -> list[dict]:
    """Fail closed: never publish raw citizen GPS, even rounded.

    An independent, explicitly approved public map location will be required
    before citizen issue markers are enabled. The public map itself remains up.
    """
    return []


_public_geo_service = GeoService(issues_provider=_public_map_issue_rows)


@app.get('/map.html', include_in_schema=False)
def public_geo_workbench():
    return FileResponse(ROOT / 'map.html', headers={'Cache-Control': 'no-store'})


@app.get('/api/bs-map/{action}', include_in_schema=False)
def public_geo_api(action: str, request: Request):
    if action not in {'boundary', 'search', 'reverse', 'buildings', 'issues'}:
        raise HTTPException(404, 'Xarita API topilmadi')
    # Cached GeoService still applies fair-usage upstream throttling.
    check_rate(request, 'geo57_'+action, 50 if action == 'issues' else 16, 60)
    query: dict[str, list[str]] = {}
    for key, value in request.query_params.multi_items():
        if len(key) < 30 and len(value) <= 180:
            query.setdefault(key, []).append(value)
    status, data = _public_geo_service.handle('/api/bs-map/'+action, query)
    response = JSONResponse(data, status_code=status)
    if action in {'issues', 'reverse'}:
        response.headers['Cache-Control'] = 'no-store'
    return response


@app.get('/.well-known/assetlinks.json', include_in_schema=False)
def twa_assetlinks():
    target = WEB / 'assetlinks.json'
    if not target.is_file():
        raise HTTPException(404, 'Android package signing fingerprint is not configured')
    return FileResponse(target, media_type='application/json')

@app.get('/sw.js', include_in_schema=False)
def sw_script():
    response = FileResponse(WEB / 'sw.js', media_type='application/javascript')
    response.headers['Cache-Control'] = 'no-cache'
    response.headers['Service-Worker-Allowed'] = '/'
    return response

@app.get('/api/health')
def health():
    return {'ok': True, 'name': 'BINO SIGNAL', 'mode': 'mvp', 'build': RELEASE_BUILD}

@app.get('/healthz', include_in_schema=False)
def healthz(response: Response, db: Session = Depends(get_db)):
    response.headers['Cache-Control'] = 'no-store'
    # No user/admin or Telegram secrets in health responses.
    db.execute(select(1)).scalar_one()
    return {'ok': True}


@app.get('/api/meta')
def meta():
    return {'city': 'Zarafshon', 'public_suggestions': public_issue_publication_enabled(), 'categories': [{'id': k, 'name': label, 'scope': scope} for k, label, scope in CATEGORIES], 'thresholds': [5, 10], 'bot_username': '', 'login_bot_username': os.getenv('BOT_USERNAME', '').lstrip('@'), 'phone_verification_required': os.getenv('REQUIRE_VERIFIED_PHONE', '1') != '0', 'phone_verification_available': bool(os.getenv('BOT_TOKEN', '').strip()) or sms_enabled()}

@app.get('/api/buildings')
def buildings(q: str = '', db: Session = Depends(get_db)):
    query = select(Building).order_by(Building.name).limit(30)
    if q.strip():
        term = '%' + q.strip()[:100] + '%'
        from sqlalchemy import or_
        query = select(Building).where(or_(Building.name.ilike(term), Building.street.ilike(term), Building.number.ilike(term))).limit(30)
    return [building_public(b) for b in db.scalars(query)]

# Pilot hudud qidiruvi: bu shahar markazidagi taxminiy tekshirish oynasi,
# rasmiy ma'muriy chegara emas. Ma'lumotlar kelgach haqiqiy GeoJSON polygon bilan
# almashtirish lozim. Zarafshondan tashqaridagi manzillar TAKLIF qilinmaydi.
ZARAFSHON_BBOX = (64.145, 41.535, 64.270, 41.625)  # minLon,minLat,maxLon,maxLat
ZARAFSHON_CENTER = (41.5716, 64.2053)
GEOCODER_URL = os.getenv('GEOCODER_URL', 'https://photon.komoot.io/api/')  # Photon supports search-as-you-type (NOT Nominatim)
_address_cache: dict[tuple[str, str], tuple[float, list[dict]]] = {}
_geocode_lock = asyncio.Lock()
_last_geocode_at = 0.0

def in_pilot_bounds(lat: float, lon: float) -> bool:
    return (math.isfinite(lat) and math.isfinite(lon) and
            ZARAFSHON_BBOX[0] <= lon <= ZARAFSHON_BBOX[2] and
            ZARAFSHON_BBOX[1] <= lat <= ZARAFSHON_BBOX[3])

def is_zarafshan_place(properties: dict) -> bool:
    # Reject explicit city conflicts, even if a provider point is in the bbox.
    def clean(v):
        return str(v or '').casefold().replace('ʻ', '').replace('‘', '').replace('’', '').replace(' ', '')
    city = clean(properties.get('city'))
    allowed = ('zarafshon', 'zarafshan', 'зарафшон', 'зарафшан', 'zarafšon')
    if city and not any(c in city for c in allowed):
        return False
    country = clean(properties.get('countrycode'))
    return not country or country == 'uz'

def photon_to_options(features: list) -> list[dict]:
    out, seen = [], set()
    for feature in features:
        try:
            props = feature.get('properties') or {}
            lon, lat = map(float, feature['geometry']['coordinates'][:2])
            if not in_pilot_bounds(lat, lon) or not is_zarafshan_place(props):
                continue
            name = str(props.get('name') or props.get('street') or '').strip()
            number = str(props.get('housenumber') or '').strip()
            street = str(props.get('street') or '').strip()
            district = str(props.get('district') or props.get('locality') or '').strip()
            if not name: continue
            pieces = [name + (f', {number}' if number and number not in name else '')]
            if street and street.casefold() not in name.casefold(): pieces.append(street)
            if district and district.casefold() not in ' '.join(pieces).casefold(): pieces.append(district)
            pieces.append('Zarafshon')
            label = ', '.join(pieces)[:240]
            key = (label.casefold(), round(lat,5),round(lon,5))
            if key in seen: continue
            seen.add(key)
            out.append({'label':label, 'lat':lat,'lng':lon,'building_id':None,'source':'osm'})
        except (ValueError, TypeError, KeyError, IndexError, AttributeError):
            continue
    return out

# On-demand reverse address lookup and visible building footprints for map selection.
# OSM community services may throttle; manual pin selection always remains available.
OVERPASS_URL = os.getenv('OVERPASS_URL', 'https://overpass.kumi.systems/api/interpreter')
_REVERSE_CACHE = {}
_BUILDING_CACHE = {}
_last_reverse_at = 0.0
_reverse_lock = asyncio.Lock()

@app.get('/gps-test', include_in_schema=False)
def gps_test_page():
    # Privacy: no position is sent to the server. Diagnostic values stay in browser memory.
    return FileResponse(WEB / 'gps-test-v57.html', headers={'Cache-Control': 'no-store'})

@app.get('/api/map/config')
def map_config():
    """Approximate pilot rectangle, not an official boundary."""
    west, south, east, north = ZARAFSHON_BBOX
    return {'center': {'lat': ZARAFSHON_CENTER[0], 'lng': ZARAFSHON_CENTER[1]},
            'bounds': {'south': south, 'west': west, 'north': north, 'east': east},
            'buildings_min_zoom': 17, 'boundary_type': 'pilot_rectangle'}


def nearest_local_building(db: Session, lat: float, lng: float, radius_m: float = 70):
    """Choose an existing mapped building before asking Nominatim for an address."""
    lat_delta = radius_m / 111_200
    coslat = max(0.05, math.cos(math.radians(lat)))
    lng_delta = radius_m / (111_200 * coslat)
    buildings = db.scalars(select(Building).where(
        Building.lat.between(lat-lat_delta, lat+lat_delta),
        Building.lng.between(lng-lng_delta, lng+lng_delta)).limit(120))
    best = None
    best_distance = radius_m
    for building in buildings:
        dy = (building.lat-lat)*111_200
        dx = (building.lng-lng)*111_200*coslat
        distance = math.hypot(dx, dy)
        if distance <= best_distance:
            best = building
            best_distance = distance
    return best


@app.get('/api/map/reverse')
async def reverse_map_address(lat: float, lng: float, request: Request, db: Session = Depends(get_db)):
    global _last_reverse_at
    if not in_pilot_bounds(lat, lng):
        raise HTTPException(422, 'Zarafshon pilot hududidan tashqarida')
    check_rate(request, 'map_reverse', 30, 60)
    local = nearest_local_building(db, lat, lng)
    if local:
        name = ', '.join(x for x in (local.name, local.street, local.number, 'Zarafshon') if x)
        return {'label': name[:240], 'lat': lat, 'lng': lng,
                'building_id': local.id, 'source': 'local'}
    key = (round(lat, 5), round(lng, 5))
    cached = _REVERSE_CACHE.get(key)
    if cached and time.monotonic()-cached[0] < 3600:
        return cached[1]
    async with _reverse_lock:
        cached = _REVERSE_CACHE.get(key)
        if cached and time.monotonic()-cached[0] < 3600:
            return cached[1]
        delta = time.monotonic()-_last_reverse_at
        if delta < 1.1:
            await asyncio.sleep(1.1-delta)
        _last_reverse_at = time.monotonic()
        result = {'label': '', 'lat': lat, 'lng': lng, 'source': 'coordinates'}
        try:
            async with httpx.AsyncClient(timeout=8.0, headers={'User-Agent': 'BinoSignalPilot/0.6 (Zarafshon address picker)'}) as client:
                response = await client.get('https://nominatim.openstreetmap.org/reverse', params={
                    'lat':lat, 'lon':lng, 'format':'jsonv2', 'addressdetails':1, 'zoom':18, 'accept-language':'uz,ru'
                })
                response.raise_for_status()
                item=response.json()
                addr=item.get('address') or {}
                house=addr.get('house_number') or addr.get('building') or ''
                street=addr.get('road') or addr.get('pedestrian') or addr.get('residential') or ''
                area=addr.get('suburb') or addr.get('neighbourhood') or addr.get('quarter') or ''
                chunks=[x for x in [street, house, area] if x]
                if chunks:
                    result['label']=', '.join(chunks)+', Zarafshon'
                    result['source']='osm'
        except (httpx.HTTPError, ValueError, TypeError):
            pass
        if len(_REVERSE_CACHE)>300: _REVERSE_CACHE.clear()
        _REVERSE_CACHE[key]=(time.monotonic(),result)
        return result

@app.get('/api/map/buildings')
async def map_buildings(south: float, west: float, north: float, east: float, request: Request):
    # Tiny viewport only; avoid large Overpass queries and service abuse.
    if (not all(math.isfinite(x) for x in [south,west,north,east]) or
        south>=north or west>=east or north-south > .014 or east-west > .018 or
        not in_pilot_bounds(south,west) or not in_pilot_bounds(north,east)):
        return {'features':[], 'available':False}
    check_rate(request, 'map_footprints', 15, 60)
    key=tuple(round(x,4) for x in [south,west,north,east])
    cached=_BUILDING_CACHE.get(key)
    if cached and time.monotonic()-cached[0]<1200: return cached[1]
    query=f'[out:json][timeout:9];way["building"]({south:.6f},{west:.6f},{north:.6f},{east:.6f});out geom 220;'
    try:
        async with httpx.AsyncClient(timeout=12.0) as client:
            response=await client.post(OVERPASS_URL,data={'data':query})
            response.raise_for_status()
            elements=response.json().get('elements',[])
        features=[]
        for el in elements[:220]:
            geometry = el.get('geometry') or []
            if not isinstance(geometry, list) or not 3 <= len(geometry) <= 150:
                continue
            coords = []
            valid = True
            for point in geometry:
                if not isinstance(point, dict):
                    valid = False
                    break
                try:
                    lon = float(point.get('lon'))
                    lat = float(point.get('lat'))
                except (TypeError, ValueError):
                    valid = False
                    break
                if not in_pilot_bounds(lat, lon):
                    valid = False
                    break
                coords.append([lon, lat])
            if not valid or len(coords) < 3:
                continue
            if max(c[0] for c in coords) - min(c[0] for c in coords) > .012:
                continue
            if max(c[1] for c in coords) - min(c[1] for c in coords) > .012:
                continue
            if coords[0] != coords[-1]:
                coords.append(coords[0])
            tags=el.get('tags') or {}
            name=tags.get('addr:street') or tags.get('name') or ''
            house=tags.get('addr:housenumber') or ''
            label=', '.join(x for x in [name,house] if x)
            if label: label+=', Zarafshon'
            features.append({'type':'Feature','geometry':{'type':'Polygon','coordinates':[coords]},'properties':{'label':label,'osm_id':el.get('id')}})
        result={'features':features,'available':True}
        if len(_BUILDING_CACHE)>48: _BUILDING_CACHE.clear()
        _BUILDING_CACHE[key]=(time.monotonic(),result)
        return result
    except (httpx.HTTPError, ValueError, TypeError, KeyError):
        return {'features':[], 'available':False}

@app.get('/api/addresses/suggest')
async def suggest_addresses(q: str = Query(min_length=2, max_length=90),
                            lang: Literal['uz', 'ru'] = 'uz',
                            db: Session = Depends(get_db)):
    """Local imported buildings + bounded Photon results. No remote call for <3 chars.

    Built-in local list works offline. Third-party data may omit house numbers.
    Upstream calls are cached, throttled and restricted to a small bbox.
    """
    query = ' '.join(q.split())
    if len(query) < 2:
        return {'items': [], 'provider_available': True}
    from sqlalchemy import or_
    pat = '%' + query[:80].replace('%', '').replace('_', '') + '%'
    records = db.scalars(select(Building).where(or_(
        Building.name.ilike(pat), Building.street.ilike(pat),
        Building.number.ilike(pat))).limit(8))
    items = []
    for b in records:
        if b.lat is not None and b.lng is not None and not in_pilot_bounds(b.lat, b.lng):
            continue  # incorrectly entered building cannot leak out of pilot area
        label=', '.join(x for x in [b.street.strip(), (b.name or b.number).strip(), 'Zarafshon'] if x)
        items.append({'label':label[:240], 'lat':b.lat,'lng':b.lng,'building_id':b.id,'source':'local'})
    if len(query) < 3:
        return {'items':items,'provider_available':True}
    key=(query.casefold(),lang)
    now=time.monotonic()
    cached=_address_cache.get(key)
    if cached and now-cached[0]<300:
        remote, ok=cached[1], True
    else:
        # Shared demo service is for small pilot testing only; do not flood it.
        global _last_geocode_at
        async with _geocode_lock:
            now=time.monotonic()
            cached=_address_cache.get(key)
            if cached and now-cached[0]<300:
                remote,ok=cached[1],True
            else:
                # Let the current user finish autocomplete instead of silently skipping.
                if now-_last_geocode_at<1.0:
                    await asyncio.sleep(1.0-(now-_last_geocode_at))
                _last_geocode_at=time.monotonic()
                try:
                    async with httpx.AsyncClient(timeout=6.0) as client:
                        response=await client.get(GEOCODER_URL,params={
                            'q':query,'lat':ZARAFSHON_CENTER[0],'lon':ZARAFSHON_CENTER[1],
                            'bbox':','.join(map(str,ZARAFSHON_BBOX)),
                            'countrycode':'UZ','lang':lang,'limit':18,
                        })
                        response.raise_for_status()
                        remote=photon_to_options(response.json().get('features',[]))
                        ok=True
                        if len(_address_cache)>256: _address_cache.clear()
                        _address_cache[key]=(time.monotonic(),remote)
                except (httpx.HTTPError, ValueError, TypeError, KeyError):
                    remote,ok=[],False
    known={(i['label'].casefold(),i['building_id']) for i in items}
    for opt in remote:
        k=(opt['label'].casefold(),opt['building_id'])
        if k not in known and len(items)<9:
            items.append(opt);known.add(k)
    return {'items':items,'provider_available':ok}

def building_public(b: Building):
    return {'id': b.id, 'name': b.name, 'street': b.street, 'number': b.number, 'lat': b.lat, 'lng': b.lng}

def priority(votes: int, category: str) -> str:
    # The category alone cannot prove emergency. Human review flags immediate hazards.
    return 'HIGH' if votes >= 10 else 'MEDIUM' if votes >= 5 else 'LOW'

def issue_public(i: Issue, db: Session, *, votes: int | None = None, building: Building | None = None):
    """Public projection of a report.

    A single report costs two extra queries (vote count + building). Callers that
    serialise a list must pass the pre-resolved values from public_issue_context()
    so N reports cost 3 queries instead of 2N+1 (the old N+1 pattern).
    """
    count = votes if votes is not None else (db.scalar(select(func.count(Vote.id)).where(Vote.issue_id == i.id)) or 0)
    if building is None and i.building_id:
        building = db.get(Building, i.building_id)
    return {
        'building': building_public(building) if building else None,
        'id': i.id, 'code': i.code, 'title': i.title, 'category': i.category,
        'description': i.description, 'address': i.address, 'building_id': i.building_id,
        'lat': i.lat, 'lng': i.lng, 'photo_url': f'/photos/{i.photo_name}' if i.photo_name else None,
        'status': i.status, 'votes': count, 'priority': priority(count, i.category),
        'created_at': i.created_at.isoformat() if i.created_at else None,
        'updated_at': i.updated_at.isoformat() if i.updated_at else None,
    }



# BINO_STAGING_PUBLICATION_GATE_V142
def public_issue_publication_enabled() -> bool:
    """Off by default; production and all other environments always stay locked.

    Enabled only for controlled staging privacy-review E2E, never by changing
    APP_ENV to evade the production startup lock.
    """
    return (os.getenv('APP_ENV') == 'staging'
            and os.getenv('ENABLE_PUBLIC_ISSUE_PUBLISH', '0') == '1')


# BINO_SAFE_PUBLIC_SERIALIZER_V3362
def issue_public_safe(
    i,
    db,
    *,
    votes=None,
    building=None,
):
    """Strict allowlist for anonymous public issue responses.

    Never expose raw user text, precise location,
    private building data, or original photos.
    """

    count = (
        votes
        if votes is not None
        else (
            db.scalar(
                select(func.count(Vote.id)).where(
                    Vote.issue_id == i.id
                )
            ) or 0
        )
    )

    # BINO_RELEASE_GATE_V4: public content must match the exact reviewed version.
    reviewed_hash = _bino_public_text_digest(i)
    text_approved = bool(
        i.moderation_status == 'PUBLISHED'
        and reviewed_hash
        and i.public_text_approved_hash
        and hmac.compare_digest(reviewed_hash, i.public_text_approved_hash)
    )

    return {
        'building': None,
        'id': i.id,
        'code': i.code,
        'title': (i.public_title if (
            text_approved and i.public_title
        ) else 'Shahar infratuzilmasi bo‘yicha murojaat'),
        'category': (
            i.category
            if i.category in CATEGORY_IDS
            else ''
        ),
        'description': (i.public_description if (
            text_approved and i.public_description
        ) else 'Murojaatning shaxsiy tafsilotlari ommaga ko‘rsatilmaydi.'),
        'address': (i.public_area if (
            text_approved and i.public_area
        ) else 'Zarafshon shahri (aniq manzil yashirilgan)'),
        'building_id': None,
        'lat': None,
        'lng': None,
        'photo_url': (
            f'/public-photos/{i.public_photo_name}'
            if i.moderation_status == 'PUBLISHED'
            and i.public_photo_name
            and re.fullmatch(r'[0-9a-f]{32}\.jpg', i.public_photo_name)
            else None
        ),
        'status': i.status,
        'votes': count,
        'priority': priority(
            count,
            i.category,
        ),
        'created_at': (
            i.created_at.isoformat()
            if i.created_at
            else None
        ),
        'updated_at': (
            i.updated_at.isoformat()
            if i.updated_at
            else None
        ),
    }


def public_issue_context(db: Session, issues) -> tuple[dict[int, int], dict[int, Building]]:
    """Two queries for a whole page of reports instead of two queries per report."""
    items = list(issues)
    ids = [i.id for i in items if i.id is not None]
    if not ids:
        return {}, {}
    votes = {issue_id: n for issue_id, n in db.execute(
        select(Vote.issue_id, func.count(Vote.id))
        .where(Vote.issue_id.in_(ids))
        .group_by(Vote.issue_id))}
    building_ids = {i.building_id for i in items if i.building_id}
    buildings = {}
    if building_ids:
        buildings = {b.id: b for b in db.scalars(select(Building).where(Building.id.in_(building_ids)))}
    return votes, buildings

def issue_history(i: Issue, db: Session):
    events = list(db.scalars(select(IssueEvent).where(IssueEvent.issue_id == i.id).order_by(IssueEvent.id)))
    if not events:  # Previous-version reports must remain visible after upgrade.
        return [{'status': 'NEW', 'message': '', 'actor': 'system',
                 'created_at': i.created_at.isoformat() if i.created_at else None}]
    return [{'status': e.status, 'message': e.message, 'actor': e.actor,
             'kind': 'PROGRESS' if e.actor in ('worker_update', 'admin_update') else 'STATUS',
             'created_at': e.created_at.isoformat() if e.created_at else None} for e in events]

def public_responsible(issue: Issue, db: Session) -> dict | None:
    """Citizen-facing assignee: expose ONLY admin-approved directory identities.

    Internal staff logins, unpublished display names and private phone numbers
    must not be disclosed via the report-owner API.
    """
    link = db.get(BrigadeIssue, issue.id)
    if link:
        members = db.scalars(select(BrigadeIssueMember).where(
            BrigadeIssueMember.issue_id == issue.id,
            BrigadeIssueMember.is_leader.is_(True))).all()
        leader = db.get(Staff, members[0].staff_id) if members else None
        profile = db.get(StaffDirectoryProfile, leader.id) if leader else None
        visible = bool(leader and leader.is_active and profile and profile.status == 'PUBLISHED')
        return {'type': 'brigade', 'name': link.brigade_name,
                'leader': leader.display_name or leader.username if leader and visible else None,
                'leader_profile_id': leader.id if leader and visible else None,
                'organization': profile.organization if visible else None}
    if issue.assigned_to:
        worker = db.get(Staff, issue.assigned_to)
        profile = db.get(StaffDirectoryProfile, worker.id) if worker else None
        visible = bool(worker and worker.is_active and profile and profile.status == 'PUBLISHED')
        return {'type': 'worker', 'name': worker.display_name or worker.username if visible else None,
                'profile_id': worker.id if visible else None,
                'position': profile.position if visible else None,
                'organization': profile.organization if visible else None}
    return None

def plan_date_iso(value: date | None) -> str | None:
    if isinstance(value, datetime):
        value = value.date()
    return value.isoformat() if value else None


def citizen_issue_plan_dates(db: Session, issues: list[Issue]) -> dict[int, str | None]:
    active_ids = [issue.id for issue in issues
                  if issue.status not in CLOSED_STATUSES and issue.status != 'PENDING_REVIEW']
    if not active_ids:
        return {}
    return {
        issue_id: plan_date_iso(planned_on)
        for issue_id, planned_on in db.execute(
            select(WorkerTaskMeta.issue_id, WorkerTaskMeta.planned_on)
            .where(WorkerTaskMeta.issue_id.in_(active_ids), WorkerTaskMeta.planned_on.is_not(None))
        )
    }


@app.get('/api/my/issues')
def my_issues(request: Request, response: Response,
              x_telegram_init_data: Annotated[str | None, Header()] = None,
              db: Session = Depends(get_db)):
    """Reports owned by this browser cookie or verified Telegram identity.
    No ID/key entry is needed on the original browser / Telegram account.
    """
    identity = citizen_identity(request, x_telegram_init_data, db, required=False) or identify(request, response, x_telegram_init_data)
    rows = list(db.scalars(select(Issue).where(Issue.identity == identity)
                          .order_by(Issue.created_at.desc()).limit(100)))
    votes, buildings = public_issue_context(db, rows)
    approved = set(db.scalars(select(OwnerPhotoApproval.issue_id).where(
        OwnerPhotoApproval.issue_id.in_([i.id for i in rows])))) if rows else set()
    plans = citizen_issue_plan_dates(db, rows)
    return [{**issue_public(i, db, votes=votes.get(i.id, 0), building=buildings.get(i.building_id)),
             'history': issue_history(i, db),
             'planned_on': plans.get(i.id),
             'has_after_photo': i.status == 'RESOLVED' and i.id in approved,
             'resolution_note': i.resolution_note,
             'responsible': public_responsible(i, db), 'feedback': feedback_public(i.id, db)} for i in rows]

def issue_brigade_detail(issue_id: int, db: Session):
    link = db.get(BrigadeIssue, issue_id)
    if not link:
        return None
    team = db.get(Brigade, link.brigade_id)
    if not team:
        return None
    roster = db.scalars(select(BrigadeIssueMember).where(BrigadeIssueMember.issue_id == issue_id)).all()
    members = [(db.get(Staff, row.staff_id), row.is_leader) for row in roster]
    leader_id = next((member.id for member, lead in members if member and lead), team.leader_id)
    return {'id': team.id, 'name': link.brigade_name or team.name, 'leader_id': leader_id,
            'members': [{'id': member.id, 'name': member.display_name or member.username,
                         'is_leader': is_leader} for member, is_leader in members if member]}


def brigade_member_access(issue_id: int, staff_id: int, db: Session) -> bool:
    return db.scalar(select(BrigadeIssueMember.id).where(BrigadeIssueMember.issue_id == issue_id,
                                  BrigadeIssueMember.staff_id == staff_id)) is not None


def accessible_worker_issues(db: Session, staff_id: int):
    """Worker sees assigned standalone tasks plus all tasks of their brigades."""
    brigade_issues = select(BrigadeIssueMember.issue_id).where(BrigadeIssueMember.staff_id == staff_id)
    return or_(Issue.assigned_to == staff_id, Issue.id.in_(brigade_issues))


def worker_can_manage(issue: Issue, staff_id: int, db: Session) -> bool:
    """Brigade leader writes a single coordinated report; members have read-only access."""
    if db.get(BrigadeIssue, issue.id):
        return db.scalar(select(BrigadeIssueMember.id).where(BrigadeIssueMember.issue_id == issue.id,
                         BrigadeIssueMember.staff_id == staff_id, BrigadeIssueMember.is_leader.is_(True))) is not None
    return issue.assigned_to == staff_id


def staff_issue(i: Issue, db: Session):
    out = issue_public(i, db)
    out['moderation_status'] = i.moderation_status
    proofs = db.scalars(select(IssueProof).where(IssueProof.issue_id == i.id).order_by(IssueProof.id.desc()))
    out.update({'phone': i.phone, 'assigned_to': i.assigned_to, 'resolution_note': i.resolution_note,
                'history': issue_history(i, db), 'brigade': issue_brigade_detail(i.id, db),
                'feedback': feedback_public(i.id, db),
                'proofs': [{'id': p.id, 'created_at': p.created_at.isoformat() if p.created_at else None}
                           for p in proofs]})
    return out

def feedback_public(issue_id: int, db: Session):
    record = db.get(IssueFeedback, issue_id)
    return {'stars': record.stars, 'comment': record.comment,
            'created_at': record.created_at.isoformat()} if record else None


class ReviewRequest(BaseModel):
    tracking_secret: str | None = Field(default=None, max_length=150)


def require_issue_owner(issue: Issue, identity: str | None, secret: str | None) -> None:
    if identity and identity == issue.identity:
        return
    if secret and hmac.compare_digest(issue.tracking_secret_hash, hashlib.sha256(secret.encode()).hexdigest()):
        return
    raise HTTPException(403, 'Faqat murojaat muallifiga ruxsat etilgan')


@app.post('/api/issues/{issue_id}/recheck')
def request_recheck(issue_id: int, form: ReviewRequest, request: Request,
                    x_telegram_init_data: Annotated[str | None, Header()] = None,
                    db: Session = Depends(get_db)):
    check_rate(request, 'issue_recheck', 15, 3600)
    identity = citizen_identity(request, x_telegram_init_data, db, required=False)
    issue = db.scalar(select(Issue).where(Issue.id == issue_id).with_for_update())
    if not issue:
        raise HTTPException(404, 'Murojaat topilmadi')
    require_issue_owner(issue, identity, form.tracking_secret)
    if issue.status != 'RESOLVED':
        raise HTTPException(409, 'Faqat hal qilingan murojaatni qayta tekshirish mumkin')
    if db.scalar(select(IssueEvent.id).where(IssueEvent.issue_id == issue_id, IssueEvent.actor == 'recheck')):
        return {'ok': True}
    message = 'Fuqaro muammo hal bo‘lmaganini bildirdi. Qayta tekshirish so‘raldi.'
    db.add(IssueEvent(issue_id=issue_id, status=issue.status, actor='recheck', message=message))
    for admin_id in db.scalars(select(Staff.id).where(Staff.role == 'admin', Staff.is_active.is_(True))):
        db.add(StaffNotification(staff_id=admin_id, issue_id=issue_id, text=f'{issue.code} · {message}'))
    db.commit()
    return {'ok': True}


class FeedbackForm(BaseModel):
    stars: int = Field(ge=1, le=5)
    comment: str = Field(default='', max_length=700)
    tracking_secret: str | None = Field(default=None, max_length=150)


@app.post('/api/issues/{issue_id}/feedback', status_code=201)
def submit_issue_feedback(issue_id: int, form: FeedbackForm, request: Request, response: Response,
                          x_telegram_init_data: Annotated[str | None, Header()] = None,
                          db: Session = Depends(get_db)):
    check_rate(request, 'rating', 30, 3600)
    issue = db.get(Issue, issue_id)
    if not issue:
        raise HTTPException(404, 'Murojaat topilmadi')
    identity = citizen_identity(request, x_telegram_init_data, db, required=False)
    require_issue_owner(issue, identity, form.tracking_secret)
    if issue.status != 'RESOLVED':
        raise HTTPException(409, 'Faqat hal qilingan murojaat baholanadi')
    if db.get(IssueFeedback, issue_id):
        raise HTTPException(409, 'Bu murojaat allaqachon baholangan')
    comment = ' '.join(form.comment.strip().split())
    db.add(IssueFeedback(issue_id=issue_id, stars=form.stars, comment=comment))
    db.add(IssueEvent(issue_id=issue_id, status='RESOLVED', actor='citizen',
                      message=f'Fuqaro ishni {form.stars}/5 deb baholadi.'))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, 'Bu murojaat allaqachon baholangan')
    return {'ok': True, 'feedback': feedback_public(issue_id, db)}



@app.get('/photos/{filename}', name='photos')

def published_issue_photo(filename: str):
    """Raw report photos must never be published directly."""
    raise HTTPException(
        status_code=404,
        detail='Ommaviy fotosurat hali mavjud emas',
    )



# BINO_FINAL_PUBLIC_PHOTOS_V1
@app.get('/public-photos/{filename}')
def approved_public_issue_photo(filename: str, db: Session = Depends(get_db)):
    """Serve only an approved copy belonging to a published report.

    Raw uploads and draft photos remain private. Publication is still locked.
    """
    if not public_issue_publication_enabled():
        raise HTTPException(404, 'Rasm topilmadi')
    if not re.fullmatch(r'[0-9a-f]{32}\.jpg', filename):
        raise HTTPException(404, 'Rasm topilmadi')
    approved = db.scalar(select(Issue.id).where(
        Issue.moderation_status == 'PUBLISHED',
        Issue.public_photo_name == filename,
    ).limit(1))
    if approved is None:
        raise HTTPException(404, 'Rasm topilmadi')
    path = DATA / 'public_photos' / filename
    if path.is_symlink() or not path.is_file():
        raise HTTPException(404, 'Rasm topilmadi')
    return FileResponse(path, media_type='image/jpeg', headers={
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
    })


# BINO_CITIZEN_PRIVATE_PHOTO_V1
@app.get('/api/my/issues/{issue_id}/photo')
def private_citizen_issue_photo(
    issue_id: int,
    request: Request,
    x_telegram_init_data: Annotated[str | None, Header()] = None,
    db: Session = Depends(get_db),
):
    """Allow only the original reporter to view an unpublished photo."""

    verified_identity = citizen_identity(
        request,
        x_telegram_init_data,
        db,
        required=False,
    )

    device_identity = None
    device_token = request.cookies.get('bino_device', '')

    if (
        len(device_token) == 48
        and re.fullmatch(r'[a-f0-9]{48}', device_token)
    ):
        device_identity = (
            'web:'
            + hashlib.sha256(
                device_token.encode()
            ).hexdigest()[:48]
        )

    if verified_identity is None and device_identity is None:
        raise HTTPException(
            401,
            'Murojaat egasini aniqlab bo‘lmadi',
        )

    issue = db.get(Issue, issue_id)

    if issue is None or issue.identity not in (
        verified_identity,
        device_identity,
    ):
        raise HTTPException(404, 'Rasm topilmadi')

    filename = issue.photo_name

    if not filename or not re.fullmatch(
        r'[0-9a-f]{32}\.jpg',
        filename,
    ):
        raise HTTPException(404, 'Rasm topilmadi')

    path = UPLOAD / filename

    if not path.is_file():
        raise HTTPException(404, 'Rasm topilmadi')

    return FileResponse(
        path,
        media_type='image/jpeg',
        headers={
            'Cache-Control': 'private, no-store',
            'X-Content-Type-Options': 'nosniff',
        },
    )


@app.get('/api/issues')
def list_issues(category: str = '', status: str = '', db: Session = Depends(get_db)):
    if not public_issue_publication_enabled():
        return []
    query = select(Issue).where(Issue.moderation_status == 'PUBLISHED').order_by(Issue.created_at.desc()).limit(200)
    if category in CATEGORY_IDS:
        query = query.where(Issue.category == category)
    if status in STATUS_SET:
        query = query.where(Issue.status == status)
    rows = db.scalars(query).all()
    votes, buildings = public_issue_context(db, rows)
    return [issue_public_safe(i, db, votes=votes.get(i.id, 0), building=buildings.get(i.building_id)) for i in rows]

@app.get('/api/issues/{issue_id}')
def get_issue(issue_id: int, db: Session = Depends(get_db)):
    if not public_issue_publication_enabled():
        raise HTTPException(404, 'Murojaat topilmadi')
    issue = db.get(Issue, issue_id)
    if not issue or issue.moderation_status != 'PUBLISHED':
        raise HTTPException(404, 'Murojaat topilmadi')
    return issue_public_safe(issue, db)


def identify(request: Request, response: Response, x_telegram_init_data: str | None = None) -> str:
    token = request.cookies.get('bino_device', '')
    if not (len(token) == 48 and re.fullmatch(r'[a-f0-9]{48}', token)):
        token = secrets.token_hex(24)
        response.set_cookie('bino_device', token, max_age=3600 * 24 * 365,
                            samesite='lax', httponly=True,
                            secure=os.getenv('COOKIE_SECURE', '0') == '1' or request.url.scheme == 'https')
    return 'web:' + hashlib.sha256(token.encode()).hexdigest()[:48]


def normalize_phone(value: str) -> str | None:
    digits = re.sub(r'\D', '', value)
    if len(digits) == 9:
        digits = '998' + digits
    elif len(digits) == 10 and digits.startswith('8'):
        digits = '998' + digits[1:]  # 8 90 123 45 67 -> +998901234567
    return '+' + digits if len(digits) == 12 and digits.startswith('998') else None


# Separate OTP signing key. Generate a transient secret for local dev; require a
# durable secret in real provider mode. No SMS code is stored as plaintext.
_SMS_DEV_KEY = secrets.token_bytes(32)
def sms_key() -> bytes:
    secret = os.getenv('SMS_OTP_SECRET', '')
    if secret and len(secret) >= 32:
        return secret.encode('utf-8')
    if os.getenv('SMS_PROVIDER', 'disabled').lower() == 'console' and os.getenv('APP_ENV') == 'development':
        return _SMS_DEV_KEY
    raise HTTPException(503, 'SMS_OTP_SECRET (kamida 32 belgi) sozlanmagan')

def sms_digest(phone: str, code: str) -> str:
    return hmac.new(sms_key(), (phone + ':' + code).encode(), hashlib.sha256).hexdigest()

def sms_enabled() -> bool:
    provider = os.getenv('SMS_PROVIDER', 'disabled').lower()
    if provider == 'console':
        return os.getenv('APP_ENV') == 'development'
    if provider == 'devsms':
        return bool(os.getenv('DEVSMS_API_TOKEN') and len(os.getenv('SMS_OTP_SECRET', '')) >= 32)
    return False

def send_sms_provider(phone: str, code: str) -> None:
    provider = os.getenv('SMS_PROVIDER', 'disabled').lower()
    if provider == 'console' and os.getenv('APP_ENV') == 'development':
        # Console OTP is ONLY a local development adapter. Never expose it via API.
        print(f'[LOCAL SMS TEST ONLY] {phone}: {code}', flush=True)
        return
    if provider != 'devsms':
        raise HTTPException(503, 'SMS provayderi ulanmagan')
    token = os.getenv('DEVSMS_API_TOKEN', '').strip()
    if not token:
        raise HTTPException(503, 'DEVSMS_API_TOKEN sozlanmagan')
    # Uses DevSMS universal OTP template for registration; requires provider credentials.
    try:
        result = httpx.post('https://devsms.uz/api/sms/send',
            headers={'Authorization': f'Bearer {token}'},
            json={'phone': phone.removeprefix('+'), 'type': 'universal_otp',
                  'template_type': 3, 'service_name': os.getenv('SMS_SERVICE_NAME', 'BINO SIGNAL'), 'otp_code': code},
            timeout=12.0)
        result.raise_for_status()
        payload = result.json()
        if payload.get('success') is False or payload.get('error'):
            raise ValueError('Provider rejected SMS')
    except (httpx.HTTPError, ValueError, json.JSONDecodeError):
        # Avoid sending provider token or internals to clients.
        raise HTTPException(503, 'SMS yuborilmadi. Keyinroq urinib ko‘ring')

class CitizenProfileEdit(BaseModel):
    full_name: str = Field(min_length=2, max_length=100)

    @field_validator('full_name')
    @classmethod
    def validate_name(cls, value: str) -> str:
        value = ' '.join(value.strip().split())
        if not re.fullmatch(r"[\w\s.'ʻ’‘\-]{2,100}", value, re.UNICODE):
            raise ValueError('Ismni to‘g‘ri kiriting')
        return value


def get_or_create_citizen(db: Session, phone: str, full_name: str) -> SmsCitizen:
    citizen = db.scalar(select(SmsCitizen).where(SmsCitizen.phone == phone))
    if citizen is not None:
        return citizen

    try:
        name = CitizenProfileEdit.validate_name(full_name) if full_name.strip() else ''
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    citizen = SmsCitizen(phone=phone, full_name=name)
    db.add(citizen)
    db.flush()
    return citizen


def start_citizen_session(
    db: Session, citizen: SmsCitizen, request: Request, response: Response, now: datetime,
) -> None:
    db.execute(delete(SmsCitizenSession).where(SmsCitizenSession.citizen_id == citizen.id))
    token = secrets.token_urlsafe(42)
    session_duration = timedelta(days=30)
    db.add(SmsCitizenSession(
        token_hash=hashlib.sha256(token.encode()).hexdigest(),
        citizen_id=citizen.id,
        expires_at=now + session_duration,
    ))
    db.commit()
    response.set_cookie(
        'bino_sms_session', token, max_age=int(session_duration.total_seconds()),
        httponly=True, secure=request.url.scheme == 'https' or os.getenv('COOKIE_SECURE') == '1',
        samesite='lax', path='/',
    )


class SmsStartRequest(BaseModel):
    phone: str = Field(min_length=9, max_length=30)

class SmsConfirmRequest(BaseModel):
    phone: str = Field(min_length=9, max_length=30)
    code: str = Field(pattern=r'^\d{6}$')
    full_name: str = Field(default='', max_length=100)

@app.post('/api/citizen/sms/request')
def sms_start(data: SmsStartRequest, request: Request, db: Session = Depends(get_db)):
    check_rate(request, 'sms_send_ip', 7, 3600)
    if not sms_enabled():
        raise HTTPException(503, 'SMS xizmati hali sozlanmagan')
    if os.getenv('SMS_PROVIDER') == 'console':
        if os.getenv('APP_ENV') != 'development' or request.url.hostname not in {'127.0.0.1', 'localhost', 'testserver'}:
            raise HTTPException(403, 'Test SMS faqat localhost uchun')
    phone = normalize_phone(data.phone)
    if not phone:
        raise HTTPException(422, 'O‘zbekiston telefon raqamini kiriting')
    # DB-backed send limit persists across worker processes/restarts.
    now = datetime.now(timezone.utc)
    phone_hash = hashlib.sha256(phone.encode()).hexdigest()
    hour_ago = now - timedelta(hours=1)
    sent_count = db.scalar(select(func.count()).select_from(SmsSendLog).where(
        SmsSendLog.phone_hash == phone_hash, SmsSendLog.created_at >= hour_ago)) or 0
    if sent_count >= 4:
        raise HTTPException(429, 'Bu raqamga kodlar ko‘p yuborildi. Keyinroq urinib ko‘ring')
    current = db.get(SmsChallenge, phone)
    if current and (now - current.sent_at.replace(tzinfo=timezone.utc) if current.sent_at.tzinfo is None
                    else now - current.sent_at).total_seconds() < 60:
        raise HTTPException(429, 'Yangi kod uchun 60 soniya kuting')
    code = f'{secrets.randbelow(1_000_000):06d}'
    send_sms_provider(phone, code)
    if current:
        current.code_hash = sms_digest(phone, code)
        current.sent_at = now
        current.expires_at = now + timedelta(minutes=5)
        current.attempts = 0
    else:
        db.add(SmsChallenge(phone=phone, code_hash=sms_digest(phone, code), sent_at=now,
                            expires_at=now + timedelta(minutes=5), attempts=0))
    db.add(SmsSendLog(phone_hash=phone_hash, created_at=now))
    db.commit()
    return {'ok': True, 'expires_in_seconds': 300, 'retry_after_seconds': 60}

@app.post('/api/citizen/sms/confirm')
def sms_confirm(data: SmsConfirmRequest, request: Request, response: Response,
                db: Session = Depends(get_db)):
    check_rate(request, 'sms_verify_ip', 18, 600)
    phone = normalize_phone(data.phone)
    if not phone:
        raise HTTPException(422, 'Raqam noto‘g‘ri')
    entry = db.get(SmsChallenge, phone)
    now = datetime.now(timezone.utc)
    invalid = not entry
    if entry:
        exp = entry.expires_at.replace(tzinfo=timezone.utc) if entry.expires_at.tzinfo is None else entry.expires_at
        invalid = (exp <= now or entry.attempts >= 5 or not hmac.compare_digest(entry.code_hash, sms_digest(phone, data.code)))
        entry.attempts += 1
    if invalid:
        if entry and (entry.attempts >= 5 or entry.expires_at.replace(tzinfo=timezone.utc) <= now):
            db.delete(entry)
        db.commit()
        raise HTTPException(400, 'Kod xato yoki muddati tugagan')
    citizen = get_or_create_citizen(db, phone, data.full_name)
    db.delete(entry)
    start_citizen_session(db, citizen, request, response, now)
    return {'verified': True, 'phone': phone}

def verified_citizen(request: Request, x_telegram_init_data: str | None, db: Session):
    """Verified website/APK citizen via a code-bound secure cookie."""
    sms_cookie = request.cookies.get('bino_sms_session', '')
    if sms_cookie and len(sms_cookie) <= 160:
        sms_session = db.get(SmsCitizenSession, hashlib.sha256(sms_cookie.encode()).hexdigest())
        if sms_session:
            expiry = sms_session.expires_at.replace(tzinfo=timezone.utc) if sms_session.expires_at.tzinfo is None else sms_session.expires_at
            if expiry > datetime.now(timezone.utc):
                citizen = db.get(SmsCitizen, sms_session.citizen_id)
                if citizen:
                    return citizen
    cookie = request.cookies.get('bino_citizen', '')
    if not cookie or len(cookie) > 160:
        return None
    session = db.get(CitizenSession, hashlib.sha256(cookie.encode()).hexdigest())
    if not session:
        return None
    expiry = session.expires_at.replace(tzinfo=timezone.utc) if session.expires_at.tzinfo is None else session.expires_at
    return db.get(CitizenPhone, session.telegram_id) if expiry > datetime.now(timezone.utc) else None


def citizen_identity(request: Request, x_telegram_init_data: str | None, db: Session, required: bool = True) -> str | None:
    citizen = verified_citizen(request, x_telegram_init_data, db)
    if not citizen and required:
        raise HTTPException(403, 'Telefonni tasdiqlash xizmati hali ulanmagan')
    return ('sms:' + str(citizen.id) if isinstance(citizen, SmsCitizen) else f'citizen:{citizen.telegram_id}') if citizen else None


@app.get('/api/citizen/phone/status')
def citizen_phone_status(request: Request, x_telegram_init_data: Annotated[str | None, Header()] = None,
                         db: Session = Depends(get_db)):
    citizen = verified_citizen(request, x_telegram_init_data, db)
    if not citizen:
        return {'verified': False, 'cabinet': False}
    return {'verified': True, 'phone': citizen.phone, 'cabinet': isinstance(citizen, SmsCitizen)}


def require_sms_citizen(request: Request, db: Session) -> SmsCitizen:
    citizen = verified_citizen(request, None, db)
    if not isinstance(citizen, SmsCitizen):
        raise HTTPException(401, 'Shaxsiy kabinet uchun telefoningizni tasdiqlang')
    return citizen

@app.get('/api/citizen/dashboard')
def citizen_dashboard(request: Request, db: Session = Depends(get_db)):
    person = require_sms_citizen(request, db)
    identity = f'sms:{person.id}'
    groups = db.execute(select(Issue.status, func.count(Issue.id)).where(
        Issue.identity == identity).group_by(Issue.status)).all()
    counts = dict(groups)
    total = sum(counts.values())
    pending_rating = db.scalar(select(func.count(Issue.id)).outerjoin(
        IssueFeedback, IssueFeedback.issue_id == Issue.id).where(
        Issue.identity == identity, Issue.status == 'RESOLVED', IssueFeedback.issue_id.is_(None))) or 0
    recent = db.scalars(select(Issue).where(Issue.identity == identity)
                        .order_by(Issue.created_at.desc()).limit(5)).all()
    return {'verified': True, 'phone': person.phone, 'full_name': person.full_name or '',
            'created_at': person.created_at.isoformat() if person.created_at else None,
            'total': total,
            'active': sum(n for st, n in groups if st not in CLOSED_STATUSES),
            'resolved': counts.get('RESOLVED', 0),
            'rejected': counts.get('REJECTED', 0),
            'to_rate': pending_rating,
            'recent': [{'id': x.id, 'title': x.title, 'status': x.status,
                        'code': x.code, 'created_at': x.created_at.isoformat()} for x in recent]}

@app.get('/api/citizen/notifications')
def citizen_inbox(request: Request, db: Session = Depends(get_db)):
    person = require_sms_citizen(request, db)
    messages = db.scalars(select(CitizenInboxMessage).where(
        CitizenInboxMessage.citizen_id == person.id
    ).order_by(CitizenInboxMessage.id.desc()).limit(60)).all()
    unread = db.scalar(select(func.count(CitizenInboxMessage.id)).where(
        CitizenInboxMessage.citizen_id == person.id,
        CitizenInboxMessage.read_at.is_(None))) or 0
    return {'unread': unread, 'items': [
        {'id': row.id, 'issue_id': row.issue_id, 'kind': row.kind, 'text': row.text,
         'created_at': row.created_at.isoformat(), 'read': row.read_at is not None}
        for row in messages]}


@app.post('/api/citizen/notifications/{notification_id}/read')
def citizen_notification_read(notification_id: int, request: Request, db: Session = Depends(get_db)):
    check_rate(request, 'citizen_notice_read', 90, 60)
    person = require_sms_citizen(request, db)
    notice = db.scalar(select(CitizenInboxMessage).where(
        CitizenInboxMessage.id == notification_id,
        CitizenInboxMessage.citizen_id == person.id))
    if notice is None:
        raise HTTPException(404, 'Bildirishnoma topilmadi')
    if notice.read_at is None:
        notice.read_at = datetime.now(timezone.utc)
        db.commit()
    return {'ok': True}


@app.post('/api/citizen/notifications/read-all')
def citizen_notifications_read_all(request: Request, db: Session = Depends(get_db)):
    check_rate(request, 'citizen_notice_all', 12, 60)
    person = require_sms_citizen(request, db)
    from sqlalchemy import update
    db.execute(update(CitizenInboxMessage).where(
        CitizenInboxMessage.citizen_id == person.id,
        CitizenInboxMessage.read_at.is_(None)
    ).values(read_at=datetime.now(timezone.utc)))
    db.commit()
    return {'ok': True}


@app.get('/api/citizen/activity')
def citizen_activity(request: Request, db: Session = Depends(get_db)):
    person = require_sms_citizen(request, db)
    rows = db.execute(select(IssueEvent, Issue.code, Issue.title).join(
        Issue, Issue.id == IssueEvent.issue_id).where(
            Issue.identity == f'sms:{person.id}'
        ).order_by(IssueEvent.id.desc()).limit(25)).all()
    return [{'issue_id': event.issue_id, 'code': code, 'title': title,
             'status': event.status, 'message': event.message,
             'created_at': event.created_at.isoformat()}
            for event, code, title in rows]


@app.patch('/api/citizen/profile')
def citizen_update_profile(data: CitizenProfileEdit, request: Request,
                           db: Session = Depends(get_db)):
    check_rate(request, 'citizen_profile', 12, 3600)
    person = require_sms_citizen(request, db)
    person.full_name = data.full_name
    db.commit()
    return {'ok': True, 'full_name': person.full_name}

class ClaimOldIssue(BaseModel):
    code: str = Field(min_length=8, max_length=40)
    key: str = Field(min_length=10, max_length=150)

@app.post('/api/citizen/claim')
def citizen_claim_issue(data: ClaimOldIssue, request: Request,
                        db: Session = Depends(get_db)):
    """Import an old anonymous report ONLY with its original private recovery key."""
    check_rate(request, 'citizen_claim', 8, 3600)
    person = require_sms_citizen(request, db)
    issue = db.scalar(select(Issue).where(Issue.code == data.code.strip().upper()))
    if not issue or not hmac.compare_digest(issue.tracking_secret_hash, hashlib.sha256(data.key.encode()).hexdigest()):
        raise HTTPException(404, 'Murojaat yoki maxfiy kalit noto‘g‘ri')
    new_identity = f'sms:{person.id}'
    if issue.identity == new_identity:
        return {'ok': True, 'already_linked': True}
    if issue.identity.startswith(('sms:', 'citizen:', 'telegram:')):
        raise HTTPException(409, 'Bu murojaat boshqa tasdiqlangan akkauntga bog‘langan')
    old_identity = issue.identity
    issue.identity = new_identity
    previous = db.scalar(select(Vote).where(Vote.issue_id == issue.id, Vote.identity == old_identity))
    if previous:
        existing = db.scalar(select(Vote).where(Vote.issue_id == issue.id, Vote.identity == new_identity))
        if existing:
            db.delete(previous)
        else:
            previous.identity = new_identity
    db.commit()
    return {'ok': True, 'already_linked': False}

class ConfirmCitizenPhone(BaseModel):
    code: str = Field(min_length=5, max_length=30)
    full_name: str = Field(default='', max_length=100)


@app.post('/api/citizen/phone/confirm')
def confirm_citizen_phone(data: ConfirmCitizenPhone, request: Request, response: Response,
                          db: Session = Depends(get_db)):
    """Telegram-owned contact + private one-time code creates the SAME website account.

    Never trust user-supplied phone or telegram ID. Values come only from the bot's
    contact.user_id == from.id check and the stored one-time code record.
    """
    check_rate(request, 'phone_code', 10, 600)
    hashed = hashlib.sha256(data.code.strip().upper().encode()).hexdigest()
    now = datetime.now(timezone.utc)
    # Atomically claim the one-time code BEFORE creating a session. A SELECT
    # followed by a later DELETE permits two concurrent confirmations to read
    # the same code on PostgreSQL. DELETE ... RETURNING allows only one winner.
    telegram_id = db.execute(
        delete(CitizenPhoneCode)
        .where(CitizenPhoneCode.code_hash == hashed,
               CitizenPhoneCode.expires_at > now)
        .returning(CitizenPhoneCode.telegram_id)
    ).scalar_one_or_none()
    if telegram_id is None:
        # Retain the old behavior of pruning an expired submitted code.
        db.execute(delete(CitizenPhoneCode).where(
            CitizenPhoneCode.code_hash == hashed,
            CitizenPhoneCode.expires_at <= now))
        db.commit()
        raise HTTPException(400, 'Kod xato yoki muddati tugagan')
    person_phone = db.get(CitizenPhone, telegram_id)
    if not person_phone:
        db.commit()
        raise HTTPException(400, 'Kod xato yoki muddati tugagan')
    phone = person_phone.phone
    citizen = get_or_create_citizen(db, phone, data.full_name)
    start_citizen_session(db, citizen, request, response, now)
    return {'verified': True, 'phone': phone}


@app.post('/api/citizen/sessions/revoke-others')
def revoke_other_citizen_sessions(request: Request, db: Session = Depends(get_db)):
    citizen = verified_citizen(request, None, db)
    if not citizen:
        raise HTTPException(401, 'Avval kabinetga kiring')
    if isinstance(citizen, SmsCitizen):
        model, owner, cookie = SmsCitizenSession, SmsCitizenSession.citizen_id == citizen.id, 'bino_sms_session'
    else:
        model, owner, cookie = CitizenSession, CitizenSession.telegram_id == citizen.telegram_id, 'bino_citizen'
    digest = hashlib.sha256(request.cookies[cookie].encode()).hexdigest()
    removed = db.execute(delete(model).where(owner, model.token_hash != digest,
                                            model.expires_at > datetime.now(timezone.utc))).rowcount
    db.commit()
    return {'revoked': removed}


@app.post('/api/citizen/logout')
def citizen_logout(request: Request, response: Response, db: Session = Depends(get_db)):
    cookie = request.cookies.get('bino_citizen', '')
    if cookie:
        session = db.get(CitizenSession, hashlib.sha256(cookie.encode()).hexdigest())
        if session:
            db.delete(session)
            db.commit()
    sms_cookie = request.cookies.get('bino_sms_session', '')
    if sms_cookie:
        sms_session = db.get(SmsCitizenSession, hashlib.sha256(sms_cookie.encode()).hexdigest())
        if sms_session:
            db.delete(sms_session)
            db.commit()
    response.delete_cookie('bino_sms_session', path='/')
    response.delete_cookie('bino_citizen', path='/')
    return {'ok': True}


def save_image(photo: UploadFile | None, target_dir: Path = UPLOAD) -> str | None:
    if photo is None or not photo.filename:
        return None
    if not (photo.content_type or '').startswith('image/'):
        raise HTTPException(400, 'Faqat rasm yuklash mumkin')
    content = photo.file.read(6 * 1024 * 1024 + 1)
    if len(content) > 6 * 1024 * 1024:
        raise HTTPException(400, 'Rasm hajmi 6 MB dan oshmasin')
    try:
        with Image.open(io.BytesIO(content), formats=('JPEG', 'PNG', 'WEBP', 'GIF', 'BMP')) as img:
            if img.width * img.height > 25_000_000:
                raise HTTPException(400, 'Rasm o‘lchami juda katta')
            img = img.convert('RGB')
            img.thumbnail((1800, 1800))
            name = secrets.token_hex(16) + '.jpg'
            destination = target_dir / name
            # Private photos must NEVER be briefly created world-readable.
            # O_EXCL also protects against an unlikely filename collision.
            fd = os.open(destination, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            try:
                with os.fdopen(fd, 'wb') as output:
                    img.save(output, format='JPEG', quality=84, optimize=True)  # EXIF discarded
            except Exception:
                destination.unlink(missing_ok=True)
                raise
            return name
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
        raise HTTPException(400, 'Rasm fayli yaroqsiz')

def queue_admin_alert(db: Session, issue: Issue, text: str) -> None:
    """Operational alert for every active administrator.

    It reuses the staff notification outbox that telegram_bot.py already drains,
    so the alert is persisted in the same transaction as the event and no extra
    network call is made inside the request. Replaces the previous notify_admin()
    stub, which silently discarded these messages.

    Disabled by default: with a real city load every new report would ping every
    administrator. Set ADMIN_ALERTS=1 to switch it on.
    """
    if os.getenv('ADMIN_ALERTS', '0') != '1':
        return
    if issue is None or issue.id is None:
        return
    admin_ids = db.scalars(select(Staff.id).where(Staff.role == 'admin', Staff.is_active.is_(True))).all()
    for admin_id in sorted(set(admin_ids)):
        db.add(StaffNotification(staff_id=admin_id, issue_id=issue.id, text=text[:600]))

@app.post('/api/issues', status_code=201)
async def create_issue(
    request: Request, response: Response,
    title: Annotated[str, Form(min_length=5, max_length=150)],
    category: Annotated[str, Form()],
    description: Annotated[str, Form(min_length=10, max_length=3000)],
    phone: Annotated[str, Form(min_length=9, max_length=30)],
    address: Annotated[str, Form(max_length=260)] = '',
    building_id: Annotated[int | None, Form()] = None,
    lat: Annotated[float | None, Form()] = None,
    lng: Annotated[float | None, Form()] = None,
    photo: UploadFile | None = File(default=None),
    x_telegram_init_data: Annotated[str | None, Header()] = None,
    db: Session = Depends(get_db),
):
    check_rate(request, 'new_issue', 20, 3600)
    if category not in CATEGORY_IDS:
        raise HTTPException(422, 'Kategoriya noto‘g‘ri')
    title = title.strip()
    description = description.strip()
    address = address.strip()
    if len(title) < 5 or len(description) < 10:
        raise HTTPException(422, 'Sarlavha kamida 5, tavsif kamida 10 belgidan iborat bo‘lishi kerak')
    normalized = normalize_phone(phone)
    if not normalized:
        raise HTTPException(422, 'O‘zbekiston telefon raqamini to‘g‘ri kiriting')
    citizen = verified_citizen(request, x_telegram_init_data, db)
    if os.getenv('REQUIRE_VERIFIED_PHONE', '1') != '0':
        if not citizen:
            raise HTTPException(403, 'Avval Telegram bot orqali telefoningizni tasdiqlang')
        if normalized != citizen.phone:
            raise HTTPException(403, 'Telefon raqami tasdiqlangan raqamingiz bilan mos emas')
    if not address and building_id is None and lat is None:
        raise HTTPException(422, 'Manzil yoki xaritadagi nuqta kerak')
    if (lat is None) != (lng is None) or (lat is not None and not in_pilot_bounds(lat, lng)):
        raise HTTPException(422, 'Nuqtani Zarafshon pilot hududi ichidan belgilang')
    b = db.get(Building, building_id) if building_id is not None else None
    if building_id is not None and b is None:
        raise HTTPException(422, 'Bino topilmadi')
    if b and not address:
        address = f'{b.street}, {b.name}'.strip(', ')
    if b and lat is None and b.lat is not None and b.lng is not None:
        if not in_pilot_bounds(b.lat, b.lng):
            raise HTTPException(422, 'Bino koordinatasi pilot hududidan tashqarida')
        lat, lng = b.lat, b.lng
    identity = citizen_identity(request, x_telegram_init_data, db, required=False) or identify(request, response, x_telegram_init_data)
    # v63: block only exact rapid repeats by the SAME identity; never merge distinct reports automatically.
    match = db.scalar(select(Issue).where(Issue.identity == identity,
        Issue.category == category, Issue.title == title,
        Issue.description == description, Issue.address == address,
        Issue.lat == lat, Issue.lng == lng,
        Issue.created_at > datetime.now(timezone.utc) - timedelta(minutes=10))
        .order_by(Issue.created_at.desc()).limit(1))
    if match:
        raise HTTPException(409, f'Bu murojaat 10 daqiqa ichida yuborilgan ({match.code}). Mavjud murojaatni ko‘ring.')
    uploaded = save_image(photo)
    secret = secrets.token_urlsafe(24)
    issue = Issue(code='BINO-' + secrets.token_hex(5).upper(), title=title, category=category,
                  description=description, phone=normalized, address=address,
                  lat=lat, lng=lng, building_id=building_id, photo_name=uploaded, identity=identity,
                  tracking_secret_hash=hashlib.sha256(secret.encode()).hexdigest())
    db.add(issue)
    db.flush()
    db.add(Vote(issue_id=issue.id, identity=identity))
    db.add(IssueEvent(issue_id=issue.id, status='NEW', actor='system'))
    queue_citizen_notification(db, issue, '📝 Murojaatingiz qabul qilindi', 'created')
    queue_admin_alert(db, issue, f'🏙️ Yangi murojaat {issue.code}\n{issue.title}\n📍 {issue.address}')
    db.commit()
    db.refresh(issue)
    return {'issue': issue_public(issue, db), 'tracking_secret': secret}

@app.post('/api/issues/{issue_id}/support')
async def support_issue(issue_id: int, request: Request, response: Response,
                        x_telegram_init_data: Annotated[str | None, Header()] = None,
                        db: Session = Depends(get_db)):
    check_rate(request, 'support', 120, 3600)
    if not public_issue_publication_enabled():
        raise HTTPException(404, 'Murojaat topilmadi')
    issue = db.get(Issue, issue_id)
    if not issue or issue.moderation_status != 'PUBLISHED':
        raise HTTPException(404, 'Murojaat topilmadi')
    if issue.status in CLOSED_STATUSES:
        raise HTTPException(409, 'Bu murojaat yopilgan')
    identity = citizen_identity(request, x_telegram_init_data, db,
                                required=os.getenv('REQUIRE_VERIFIED_PHONE', '1') != '0') or identify(request, response, x_telegram_init_data)
    if db.scalar(select(Vote).where(Vote.issue_id == issue_id, Vote.identity == identity)):
        raise HTTPException(409, 'Siz bu muammoni allaqachon tasdiqlagansiz')
    before = db.scalar(select(func.count(Vote.id)).where(Vote.issue_id == issue_id)) or 0
    db.add(Vote(issue_id=issue_id, identity=identity))
    if before == 9:
        queue_admin_alert(db, issue, f'🔴 YUQORI USTUVORLIK: {issue.code}\n{issue.title}\n10 ta tasdiq to‘plandi!')
    db.commit()
    return issue_public_safe(issue, db)

class TrackRequest(BaseModel):
    code: str = Field(min_length=8, max_length=40)
    key: str = Field(min_length=10, max_length=150)

@app.post('/api/track')
def track(data: TrackRequest, request: Request, db: Session = Depends(get_db)):
    check_rate(request, 'issue_tracking', 40, 300)
    # The secret is in POST body, not a URL that can leak to logs/history.
    issue = db.scalar(select(Issue).where(Issue.code == data.code.upper()))
    if not issue or not hmac.compare_digest(issue.tracking_secret_hash, hashlib.sha256(data.key.encode()).hexdigest()):
        raise HTTPException(404, 'Murojaat yoki maxfiy kuzatuv kaliti topilmadi')
    out = issue_public(issue, db)
    out['resolution_note'] = issue.resolution_note
    out['history'] = issue_history(issue, db)
    out['feedback'] = feedback_public(issue.id, db)
    out['responsible'] = public_responsible(issue, db)
    out['planned_on'] = citizen_issue_plan_dates(db, [issue]).get(issue.id)
    return out


# BINO_TRACK_PRIVATE_PHOTO_V3346
@app.post('/api/track/photo')
def tracking_private_photo(
    data: TrackRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    """Allow photo access using the report's recovery credentials."""

    check_rate(
        request,
        'issue_tracking_photo',
        40,
        300,
    )

    issue = db.scalar(
        select(Issue).where(
            Issue.code == data.code.upper()
        )
    )

    supplied_hash = hashlib.sha256(
        data.key.encode()
    ).hexdigest()

    if (
        issue is None
        or not hmac.compare_digest(
            issue.tracking_secret_hash,
            supplied_hash,
        )
    ):
        raise HTTPException(
            404,
            'Murojaat yoki maxfiy kalit topilmadi',
        )

    filename = issue.photo_name

    if (
        not filename
        or not re.fullmatch(
            r'[0-9a-f]{32}\.jpg',
            filename,
        )
    ):
        raise HTTPException(
            404,
            'Rasm topilmadi',
        )

    photo_path = UPLOAD / filename

    if not photo_path.is_file():
        raise HTTPException(
            404,
            'Rasm topilmadi',
        )

    return FileResponse(
        photo_path,
        media_type='image/jpeg',
        headers={
            'Cache-Control': 'private, no-store',
            'X-Content-Type-Options': 'nosniff',
            'Referrer-Policy': 'no-referrer',
        },
    )


class Credentials(BaseModel):
    username: str
    password: str

def check_staff_password(db: Session, staff: Staff | None, password: str) -> None:
    invalid = HTTPException(401, 'Login yoki parol noto‘g‘ri')
    if not staff or not staff.is_active or staff.role not in ('admin', 'worker'):
        hash_password(password, '0' * 32)
        raise invalid

    # Serialize first use on SQLite and concurrent requests across PostgreSQL workers.
    from sqlalchemy.dialects.postgresql import insert as pg_insert
    from sqlalchemy.dialects.sqlite import insert as sqlite_insert
    insert = sqlite_insert if db.get_bind().dialect.name == 'sqlite' else pg_insert
    db.execute(insert(LoginGuard).values(staff_id=staff.id, failures=0)
               .on_conflict_do_nothing(index_elements=['staff_id']))
    guard = db.scalar(select(LoginGuard).where(LoginGuard.staff_id == staff.id).with_for_update())
    db.refresh(staff, with_for_update=True)
    now = datetime.now(timezone.utc)
    if not staff.is_active or staff.role not in ('admin', 'worker'):
        raise invalid
    if guard.blocked_until and as_utc(guard.blocked_until) > now:
        wait = math.ceil((as_utc(guard.blocked_until) - now).total_seconds())
        raise HTTPException(429, f'Kirish vaqtincha cheklangan. {math.ceil(wait / 60)} daqiqadan keyin urining.',
                            headers={'Retry-After': str(wait)})
    if hmac.compare_digest(hash_password(password, staff.salt), staff.password_hash):
        guard.failures = 0
        guard.started = guard.blocked_until = None
        return
    if guard.blocked_until or not guard.started or now - as_utc(guard.started) >= timedelta(minutes=10):
        guard.started, guard.failures, guard.blocked_until = now, 0, None
    guard.failures += 1
    if guard.failures >= 5:
        guard.blocked_until = now + timedelta(minutes=15)
        message = (f'⚠️ BINO SIGNAL · Xodim #{staff.id} ({staff.role})\n'
                   '10 daqiqada 5 marta noto‘g‘ri parol kiritildi. Kirish 15 daqiqaga cheklandi.')
        recipients = select(Staff.id).join(StaffTelegramLink).where(
            Staff.role == 'admin', Staff.is_active.is_(True), StaffTelegramLink.chat_id > 0)
        for admin_id in db.scalars(recipients):
            db.add(SecurityAlert(staff_id=admin_id, text=message))
    db.commit()
    raise invalid


@app.post('/api/staff/login')
def staff_login(credentials: Credentials, request: Request, db: Session = Depends(get_db)):
    check_rate(request, 'login_ip', 120, 300)
    check_rate(request, 'login:' + hashlib.sha256(credentials.username.strip().casefold().encode()).hexdigest()[:16], 8, 300)
    if len(credentials.username) > 100 or len(credentials.password) > 256:
        raise HTTPException(401, 'Login yoki parol noto‘g‘ri')
    login_name = credentials.username.strip().casefold()
    # Accept employee username OR their unique, registered real display name.
    staff = db.scalar(select(Staff).where(func.lower(Staff.username) == login_name))
    if staff is None:
        # Display names are not unique. Never pick an arbitrary employee when
        # two employees have the same real name (e.g. identical passwords).
        matches = db.scalars(select(Staff).where(
            func.lower(Staff.display_name) == login_name).limit(2)).all()
        staff = matches[0] if len(matches) == 1 else None
    check_staff_password(db, staff, credentials.password)
    if staff.role == 'admin':
        _audit_v135_admin(db, staff, 'ADMIN_LOGIN', 'staff', staff.id, {})
    token = secrets.token_urlsafe(32)
    db.add(StaffToken(token_hash=hashlib.sha256(token.encode()).hexdigest(), staff_id=staff.id,
                      expires_at=datetime.now(timezone.utc) + timedelta(hours=12)))
    db.commit()
    return {'token': token, 'role': staff.role, 'username': staff.username, 'display_name': staff.display_name or staff.username,
            'must_change_password': bool(staff.must_change_password)}

def staff_bearer_token(authorization: str | None, x_bino_staff_token: str | None) -> str:
    # In a password-gated staging site, the Authorization header belongs to
    # Caddy's HTTP Basic Auth, so the SPA carries its staff bearer separately.
    # The legacy Bearer header remains supported for API clients and local tests.
    if x_bino_staff_token:
        return x_bino_staff_token.strip()
    if authorization and authorization.startswith('Bearer '):
        return authorization.removeprefix('Bearer ').strip()
    raise HTTPException(401, 'Avval xodim sifatida kiring')


def current_staff(request: Request, authorization: Annotated[str | None, Header()] = None,
                  x_bino_staff_token: Annotated[str | None, Header()] = None,
                  db: Session = Depends(get_db)):
    token = staff_bearer_token(authorization, x_bino_staff_token)
    session = db.get(StaffToken, hashlib.sha256(token.encode()).hexdigest())
    if not session:
        raise HTTPException(401, 'Sessiya topilmadi')
    expiry = session.expires_at.replace(tzinfo=timezone.utc) if session.expires_at.tzinfo is None else session.expires_at
    if expiry < datetime.now(timezone.utc):
        raise HTTPException(401, 'Sessiya muddati tugadi')
    staff = db.get(Staff, session.staff_id)
    if not staff or not staff.is_active:
        raise HTTPException(401, 'Akkaunt faol emas yoki mavjud emas')
    if staff.role not in ('admin', 'worker'):
        raise HTTPException(403, 'Ruxsat berilmagan xodim roli')
    # Do NOT permit a temporary password to access work items, public profiles, or admin APIs.
    if staff.must_change_password and request.url.path not in (
            '/api/staff/me', '/api/staff/logout', '/api/staff/change-password'):
        raise HTTPException(403, 'Avval vaqtinchalik parolni o‘zgartiring')
    # v134: trusted actor attribution bound to the SAME DB transaction.
    db.info['bino_actor'] = (staff.id, staff.username, staff.role)
    return staff

@app.post('/api/staff/sessions/revoke-others')
def revoke_other_staff_sessions(request: Request, staff: Staff = Depends(current_staff),
                                db: Session = Depends(get_db)):
    token = staff_bearer_token(request.headers.get('authorization'), request.headers.get('x-bino-staff-token'))
    digest = hashlib.sha256(token.encode()).hexdigest()
    removed = db.execute(delete(StaffToken).where(
        StaffToken.staff_id == staff.id, StaffToken.token_hash != digest,
        StaffToken.expires_at > datetime.now(timezone.utc))).rowcount
    if staff.role == 'admin':
        _audit_v135_admin(db, staff, 'SESSIONS_REVOKED', 'staff', staff.id, {'count': removed})
    db.commit()
    return {'revoked': removed}


@app.post('/api/staff/logout')
def staff_logout(authorization: Annotated[str | None, Header()] = None,
                 x_bino_staff_token: Annotated[str | None, Header()] = None,
                 staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    # Invalidate current server-side token, not just the browser's copy.
    token = staff_bearer_token(authorization, x_bino_staff_token)
    session = db.get(StaffToken, hashlib.sha256(token.encode()).hexdigest())
    if session:
        if staff.role == 'admin':
            _audit_v135_admin(db, staff, 'ADMIN_LOGOUT', 'staff', staff.id, {})
        db.delete(session)
        db.commit()
    return {'ok': True}

@app.get('/api/staff/me')
def staff_me(staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    # Provide the worker's own specialty for the sidebar badge immediately on login.
    # This is private workspace data: pending/draft profiles do not become public.
    specialty = ''
    if staff.role == 'worker':
        profile = db.get(StaffDirectoryProfile, staff.id)
        specialty = (profile.specialization or '') if profile else ''
    return {'id': staff.id, 'username': staff.username,
            'display_name': staff.display_name or staff.username, 'role': staff.role,
            'must_change_password': bool(staff.must_change_password),
            'specialization': specialty,
            'direction_badge': staff_direction_badge(specialty) if staff.role == 'worker' else {'icon': '🛡️', 'name': 'Administrator'}}

class PasswordChange(BaseModel):
    current_password: str = Field(min_length=1, max_length=256)
    new_password: str = Field(min_length=12, max_length=128)


@app.post('/api/staff/change-password')
def staff_change_password(data: PasswordChange, request: Request,
                          staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    check_rate(request, 'staff_pw_change:' + str(staff.id), 10, 600)
    if not hmac.compare_digest(hash_password(data.current_password, staff.salt), staff.password_hash):
        raise HTTPException(400, 'Joriy parol noto‘g‘ri')
    if hmac.compare_digest(data.current_password, data.new_password):
        raise HTTPException(422, 'Yangi parol eskisidan farq qilishi kerak')
    if data.new_password.isspace() or data.new_password.strip() != data.new_password:
        raise HTTPException(422, 'Yangi parol boshida yoki oxirida bo‘sh joy bo‘lmasin')
    salt = secrets.token_hex(16)
    staff.salt, staff.password_hash = salt, hash_password(data.new_password, salt)
    staff.must_change_password = False
    # Immediately revoke every session, including the current one; re-login with new password.
    db.execute(delete(StaffToken).where(StaffToken.staff_id == staff.id))
    db.commit()
    return {'ok': True, 'relogin_required': True}


@app.get('/api/staff/telegram')
def telegram_connection(staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    link = db.get(StaffTelegramLink, staff.id)
    return {'linked': bool(link), 'linked_at': link.linked_at.isoformat() if link else None}

@app.post('/api/staff/telegram/code')
def telegram_link_code(request: Request, staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    check_rate(request, 'telegram_code', 20, 3600)
    if not os.getenv('BOT_TOKEN', ''):
        raise HTTPException(503, 'Telegram bot tokeni hali sozlanmagan')
    for row in db.scalars(select(StaffTelegramCode).where(StaffTelegramCode.staff_id == staff.id)).all():
        db.delete(row)
    code = secrets.token_urlsafe(12)
    expires = datetime.now(timezone.utc) + timedelta(minutes=10)
    db.add(StaffTelegramCode(code_hash=hashlib.sha256(code.encode()).hexdigest(), staff_id=staff.id, expires_at=expires))
    db.commit()
    return {'code': code, 'expires_at': expires.isoformat(), 'command': '/link ' + code}

@app.delete('/api/staff/telegram')
def telegram_unlink(staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    link = db.get(StaffTelegramLink, staff.id)
    if link:
        if staff.role == 'admin':
            _audit_v135_admin(db, staff, 'TELEGRAM_UNLINK', 'staff', staff.id, {})
        db.delete(link)
    for row in db.scalars(select(StaffTelegramCode).where(StaffTelegramCode.staff_id == staff.id)).all():
        db.delete(row)
    db.commit()
    return {'ok': True}

# v81: worker-only visual menu alert. Site read receipt is independent of Telegram delivery.
# Authorization is repeated on both endpoints; admins and other workers cannot consume it.
@app.get('/api/staff/new-tasks')
def staff_new_tasks(staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    if staff.role != 'worker':
        raise HTTPException(403, 'Faqat ijrochilar uchun')
    allowed = accessible_worker_issues(db, staff.id)
    base = (select(StaffNotification, Issue)
            .join(Issue, Issue.id == StaffNotification.issue_id)
            .where(StaffNotification.staff_id == staff.id,
                   StaffNotification.read_at.is_(None),
                   Issue.status.not_in(CLOSED_STATUSES | {'PENDING_REVIEW'}), allowed))
    # The exact count is derived on the server, not guessed from cached UI tasks.
    count = db.scalar(select(func.count(func.distinct(StaffNotification.issue_id)))
        .select_from(StaffNotification)
        .join(Issue, Issue.id == StaffNotification.issue_id)
        .where(StaffNotification.staff_id == staff.id,
               StaffNotification.read_at.is_(None),
               Issue.status.not_in(CLOSED_STATUSES | {'PENDING_REVIEW'}), allowed)) or 0
    rows = db.execute(base.order_by(StaffNotification.id.desc()).limit(120)).all()
    seen_issues = set()
    items = []
    for notice, issue in rows:
        if issue.id in seen_issues:
            continue
        seen_issues.add(issue.id)
        items.append({'notification_id': notice.id, 'issue_id': issue.id,
                      'title': issue.title, 'address': issue.address,
                      'created_at': notice.created_at.isoformat()})
        if len(items) >= 15:
            break
    return {'count': count, 'items': items}


@app.post('/api/staff/new-tasks/{notification_id}/read')
def staff_new_task_read(notification_id: int, staff: Staff = Depends(current_staff),
                        db: Session = Depends(get_db)):
    if staff.role != 'worker':
        raise HTTPException(403, 'Faqat ijrochilar uchun')
    notice = db.get(StaffNotification, notification_id)
    if notice is None or notice.staff_id != staff.id:
        raise HTTPException(404, 'Bildirishnoma topilmadi')
    issue = db.get(Issue, notice.issue_id)
    if issue is None or issue.status in CLOSED_STATUSES | {'PENDING_REVIEW'} or db.scalar(select(Issue.id).where(Issue.id == issue.id, accessible_worker_issues(db, staff.id))) is None:
        raise HTTPException(404, 'Vazifa mavjud emas yoki sizga tegishli emas')
    # Acknowledging one task clears its earlier duplicate dispatch messages,
    # but not a new assignment message that arrives in the future.
    now = datetime.now(timezone.utc)
    db.query(StaffNotification).filter(
        StaffNotification.staff_id == staff.id,
        StaffNotification.issue_id == issue.id,
        StaffNotification.id <= notice.id,
        StaffNotification.read_at.is_(None),
    ).update({'read_at': now}, synchronize_session=False)
    db.commit()
    return {'ok': True, 'issue_id': issue.id}


@app.get('/api/staff/notifications')
def staff_notifications(staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    rows = db.scalars(select(StaffNotification).where(StaffNotification.staff_id == staff.id)
                      .order_by(StaffNotification.id.desc()).limit(30)).all()
    alerts = [{'id': n.id, 'issue_id': n.issue_id, 'kind': 'task', 'text': n.text,
               'created_at': n.created_at.isoformat(), 'delivered': bool(n.delivered_at)} for n in rows]
    if staff.role == 'admin':
        reviews = db.scalars(select(ProfileReviewAlert).where(ProfileReviewAlert.staff_id == staff.id)
                             .order_by(ProfileReviewAlert.id.desc()).limit(20)).all()
        alerts += [{'id': n.id, 'employee_id': n.employee_id, 'issue_id': None,
                    'kind': 'profile_review', 'text': n.text,
                    'created_at': n.created_at.isoformat(), 'delivered': bool(n.delivered_at)} for n in reviews]
    alerts.sort(key=lambda n: n['created_at'], reverse=True)
    return alerts[:30]

class StaffProfileUpdate(BaseModel):
    display_name: str = Field(min_length=2, max_length=100)

    @field_validator('display_name')
    @classmethod
    def clean_name(cls, value: str):
        name = ' '.join(value.split())
        if len(name) < 2 or not all(ch.isalpha() or ch in " '-‘ʻʼ." for ch in name):
            raise ValueError('Ismingizni harflar bilan kiriting')
        return name

@app.patch('/api/staff/profile')
def update_profile(data: StaffProfileUpdate, staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    # Real name is editable; privileges are not. Uniqueness prevents ambiguous name logins.
    folded = data.display_name.casefold()
    collision = db.scalar(select(Staff.id).where(Staff.id != staff.id).where(
        or_(func.lower(Staff.display_name) == folded, func.lower(Staff.username) == folded)
    ))
    if collision:
        raise HTTPException(409, 'Bu ism boshqa xodim tomonidan ishlatilmoqda')
    original_profile = db.get(StaffDirectoryProfile, staff.id)
    if staff.role == 'worker' and original_profile and original_profile.status == 'PUBLISHED' and staff.display_name != data.display_name:
        ensure_approved_staff_snapshot(original_profile, staff)
    staff.display_name = data.display_name
    # A newly edited public-facing name must be approved again.
    published_profile = db.get(StaffDirectoryProfile, staff.id)
    if published_profile and published_profile.status in {'PUBLISHED', 'PENDING'}:
        published_profile.status = 'DRAFT'
    db.commit()
    return {'id': staff.id, 'username': staff.username, 'display_name': staff.display_name, 'role': staff.role}

# Staff directory: employees edit their own information; administrator approves what the public sees.
REVIEW_FIELDS = ('name','position','organization','specialization','work_hours','about','public_phone','show_public_phone')

def profile_snapshot(profile: StaffDirectoryProfile, staff: Staff) -> dict:
    return {'name': staff.display_name or staff.username,
            'position': profile.position or '', 'organization': profile.organization or '',
            'specialization': profile.specialization or '', 'work_hours': profile.work_hours or '',
            'about': profile.about or '', 'public_phone': profile.public_phone or '',
            'show_public_phone': bool(profile.show_public_phone)}

def ensure_approved_staff_snapshot(profile: StaffDirectoryProfile, staff: Staff):
    # Old v21 published profiles have no snapshot; capture it BEFORE first edit.
    if profile.status == 'PUBLISHED' and not profile.approved_snapshot_json:
        profile.approved_snapshot_json = json.dumps(profile_snapshot(profile, staff), ensure_ascii=False)

def profile_change_report(before: dict, after: dict) -> list[dict]:
    return [{'field': k, 'before': before.get(k, ''), 'after': after.get(k, '')}
            for k in REVIEW_FIELDS if before.get(k, '') != after.get(k, '')]

def latest_profile_review(db: Session, staff_id: int, decision: str | None = None):
    query = select(StaffProfileReview).where(StaffProfileReview.staff_id == staff_id)
    if decision:
        query = query.where(StaffProfileReview.decision == decision)
    return db.scalar(query.order_by(StaffProfileReview.id.desc()).limit(1))

def serialize_profile_review(rev: StaffProfileReview):
    before, after = json.loads(rev.before_json), json.loads(rev.after_json)
    return {'id':rev.id,'reason':rev.reason,'decision':rev.decision,
            'changes':profile_change_report(before, after),
            'submitted_at':rev.submitted_at.isoformat() if rev.submitted_at else None,
            'reviewed_at':rev.reviewed_at.isoformat() if rev.reviewed_at else None}

def employee_performance(db: Session, staff_id: int) -> dict:
    """Count resolved assignments (solo and brigade), not just a worker's self-claims.
    Ratings belong to resolved issues, not a certified individual staff score.
    """
    ids = staff_task_ids(db, staff_id)
    if not ids:
        return {'total_tasks': 0, 'completed_tasks': 0, 'ratings_count': 0, 'average_stars': None,
                'rating_breakdown': {'1': 0, '2': 0, '3': 0, '4': 0, '5': 0}}
    records = db.execute(select(Issue.status, IssueFeedback.stars).outerjoin(
        IssueFeedback, IssueFeedback.issue_id == Issue.id).where(Issue.id.in_(ids))).all()
    stars = [score for status, score in records if status == 'RESOLVED' and score is not None and 1 <= score <= 5]
    distribution = {str(n): stars.count(n) for n in range(1, 6)}
    return {'total_tasks': len(records), 'completed_tasks': sum(status == 'RESOLVED' for status, _ in records),
            'ratings_count': len(stars), 'average_stars': round(sum(stars)/len(stars), 2) if stars else None,
            'rating_breakdown': distribution}


def staff_direction_badge(specialization: str) -> dict:
    """Visual category hint, derived only from approved public speciality text."""
    words = (specialization or '').casefold()
    choices = [
        (('elektr', 'электр', 'tok', 'svet', 'ток'), '⚡'),
        (('internet', 'wifi', 'wi-fi', 'интернет', 'tarmoq', 'сеть'), '🌐'),
        (('suv', 'вода', 'водопровод', 'quvur', 'труба', 'водо'), '💧'),
        (('yo‘l', 'yol', 'asfalt', 'дорог', 'асфальт'), '🛣️'),
        (('chiqindi', 'мусор', 'уборк', 'sanitar'), '🗑️'),
        (('obodon', 'park', 'зелён', 'озелен', 'daraxt'), '🌳'),
        (('isit', 'отопл', 'тепло'), '🔥'),
        (('lift', 'лифт'), '🛗'),
        (('bino', 'dom', 'строит', 'tom', 'ремонт'), '🏢'),
        (('svetofor', 'светофор', 'yo‘l belg', 'дорожн знак'), '🚦'),
    ]
    return {'icon': next((icon for patterns, icon in choices if any(w in words for w in patterns)), '🛠️'),
            'name': (specialization or '').strip()[:160]}


def staff_profile_data(profile: StaffDirectoryProfile | None, staff: Staff, *, owner: bool = False,
                       db: Session | None = None):
    specialist = profile.specialization if profile else ''
    return {
        'id': staff.id, 'name': staff.display_name or staff.username,
        'position': profile.position if profile else '',
        'organization': profile.organization if profile else '',
        'specialization': specialist,
        'direction_badge': staff_direction_badge(specialist),
        'work_hours': profile.work_hours if profile else '',
        'about': profile.about if profile else '',
        # Only explicitly consented PUBLIC WORK phone numbers. Never a private phone.
        'public_phone': profile.public_phone if profile and profile.show_public_phone else None,
        **({'saved_public_phone': profile.public_phone if profile else '',
            'show_public_phone': bool(profile.show_public_phone) if profile else False,
            'has_approved_profile': bool(profile.approved_snapshot_json) if profile else False} if owner else {}),
        'status': profile.status if profile else 'DRAFT',
        'photo_url': f'/api/employees/{staff.id}/photo' if profile and profile.photo_name and profile.status == 'PUBLISHED' and staff.is_active else None,
        **(employee_performance(db, staff.id) if db is not None else {}),
    }

@app.get('/api/employees')
def public_employees(db: Session = Depends(get_db)):
    rows = db.execute(select(Staff, StaffDirectoryProfile).join(
        StaffDirectoryProfile, StaffDirectoryProfile.staff_id == Staff.id
    ).where(Staff.role == 'worker', Staff.is_active.is_(True), StaffDirectoryProfile.status == 'PUBLISHED').order_by(Staff.display_name, Staff.id)).all()
    return [staff_profile_data(p, s, db=db) for s, p in rows]

@app.get('/api/employees/{staff_id}/photo')
def employee_photo(staff_id: int, db: Session = Depends(get_db)):
    s, p = db.get(Staff, staff_id), db.get(StaffDirectoryProfile, staff_id)
    if not s or s.role != 'worker' or not s.is_active or not p or p.status != 'PUBLISHED' or not p.photo_name:
        raise HTTPException(404, 'Rasm mavjud emas')
    path = STAFF_PHOTOS / p.photo_name
    if not path.is_file():
        raise HTTPException(404, 'Rasm mavjud emas')
    return FileResponse(path, media_type='image/jpeg', headers={'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'public, max-age=300'})

class StaffDirectoryEdit(BaseModel):
    position: str = Field(default='', max_length=90)
    organization: str = Field(default='', max_length=120)
    specialization: str = Field(default='', max_length=160)
    work_hours: str = Field(default='', max_length=120)
    about: str = Field(default='', max_length=800)
    public_phone: str = Field(default='', max_length=25)
    show_public_phone: bool = False

    @field_validator('public_phone')
    @classmethod
    def normalize_public_phone(cls, value: str):
        value = value.strip()
        if not value:
            return ''
        digits = re.sub(r'\D', '', value)
        if not re.fullmatch(r'\+?[0-9][0-9 ()-]{7,24}', value) or not 9 <= len(digits) <= 15:
            raise ValueError('To‘g‘ri ish telefon raqamini kiriting (9–15 ta raqam)')
        return value

    @field_validator('position', 'organization', 'specialization', 'work_hours', 'about')
    @classmethod
    def normalize(cls, value: str):
        return value.strip()


def only_worker(staff: Staff):
    if staff.role != 'worker':
        raise HTTPException(403, 'Xodim profili faqat ijrochilar uchun')

@app.get('/api/staff/directory/me')
def employee_own_profile(staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    only_worker(staff)
    return staff_profile_data(db.get(StaffDirectoryProfile, staff.id), staff, owner=True, db=db)

@app.put('/api/staff/directory/me')
def employee_edit_profile(data: StaffDirectoryEdit, staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    only_worker(staff)
    profile = db.get(StaffDirectoryProfile, staff.id)
    if profile is None:
        profile = StaffDirectoryProfile(staff_id=staff.id)
        db.add(profile)
    if data.show_public_phone and not data.public_phone:
        raise HTTPException(422, 'Ommaga ko‘rsatish uchun xizmat telefon raqamini kiriting')
    changed = any(getattr(profile, key) != value for key, value in data.model_dump().items())
    if changed:
        ensure_approved_staff_snapshot(profile, staff)
        for key, value in data.model_dump().items():
            setattr(profile, key, value)
        # Only text changes require a fresh check. Identical saves keep approval.
        profile.status = 'DRAFT'
        profile.updated_at = datetime.now(timezone.utc)
    db.commit()
    return staff_profile_data(profile, staff, owner=True, db=db)

@app.post('/api/staff/directory/me/photo')
def employee_upload_photo(photo: UploadFile = File(...), staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    only_worker(staff)
    name = save_image(photo, STAFF_PHOTOS)
    if not name:
        raise HTTPException(422, 'Rasm tanlang')
    profile = db.get(StaffDirectoryProfile, staff.id)
    if profile is None:
        profile = StaffDirectoryProfile(staff_id=staff.id)
        db.add(profile)
    old_name = profile.photo_name
    profile.photo_name = name
    # A photo changes immediately; it must not unpublish an already approved profile.
    # Draft/pending text profiles still require administrator approval.
    profile.updated_at = datetime.now(timezone.utc)
    db.commit()
    if old_name:
        (STAFF_PHOTOS / old_name).unlink(missing_ok=True)
    return {'ok': True, 'photo_url': '/api/staff/directory/me/photo'}

@app.get('/api/staff/directory/me/photo')
def employee_own_photo(staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    only_worker(staff)
    p = db.get(StaffDirectoryProfile, staff.id)
    if not p or not p.photo_name or not (STAFF_PHOTOS / p.photo_name).is_file():
        raise HTTPException(404, 'Rasm mavjud emas')
    return FileResponse(STAFF_PHOTOS / p.photo_name, media_type='image/jpeg', headers={'Cache-Control':'private, no-store', 'X-Content-Type-Options':'nosniff'})

class ProfileSubmitReason(BaseModel):
    reason: str = Field(default='', max_length=500)

    @field_validator('reason')
    @classmethod
    def clean_reason(cls, value: str):
        return ' '.join(value.split())

@app.post('/api/staff/directory/me/submit')
def employee_submit_profile(payload: ProfileSubmitReason | None = None, staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    only_worker(staff)
    p = db.get(StaffDirectoryProfile, staff.id)
    if not p or not (staff.display_name and staff.display_name.strip()) or not all((p.position, p.organization, p.specialization)):
        raise HTTPException(422, 'Ism, lavozim, tashkilot va faoliyat yo‘nalishini to‘ldiring')
    if p.status == 'PENDING':
        # Repeated clicks are idempotent: never duplicate a review or admin alert.
        return staff_profile_data(p, staff, owner=True, db=db)
    before = json.loads(p.approved_snapshot_json) if p.approved_snapshot_json else {}
    after = profile_snapshot(p, staff)
    changes = profile_change_report(before, after)
    # Revising an approved profile requires an explanation; initial registration may omit it.
    reason = (payload.reason if payload else '').strip()
    if before and changes and len(reason) < 10:
        raise HTTPException(422, 'Nega o‘zgartirayotganingizni kamida 10 belgi bilan tushuntiring')
    if before and not changes:
        raise HTTPException(409, 'Tasdiqlangan profildan hech qanday o‘zgarish yo‘q')
    # Keep history: superseded drafts cannot receive an obsolete admin approval.
    for old in db.scalars(select(StaffProfileReview).where(
        StaffProfileReview.staff_id == staff.id, StaffProfileReview.decision == 'PENDING')):
        old.decision, old.reviewed_at = 'SUPERSEDED', datetime.now(timezone.utc)
    db.add(StaffProfileReview(staff_id=staff.id,
                              before_json=json.dumps(before, ensure_ascii=False),
                              after_json=json.dumps(after, ensure_ascii=False), reason=reason))
    is_new_request = True
    reason_text = reason[:130] or 'Yangi profil'
    p.status = 'PENDING'
    p.updated_at = datetime.now(timezone.utc)
    # Notify administrators on Telegram as well as in their review queue.
    # Never include employee secrets or private phone numbers in the alert.
    if is_new_request:
        for admin_id in db.scalars(select(Staff.id).where(Staff.role == 'admin')):
            db.add(ProfileReviewAlert(staff_id=admin_id, employee_id=staff.id,
                text=f'📇 Xodim profilini tekshirish kerak!\n👤 {staff.display_name or staff.username}\n🏢 {p.organization}\n📝 Sabab: {reason_text}\n🔎 /xodim → Profillarni tekshirish'))
    db.commit()
    return staff_profile_data(p, staff, owner=True, db=db)

@app.get('/api/staff/directory/review')
def directory_reviews(staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    if staff.role != 'admin':
        raise HTTPException(403, 'Administrator huquqi kerak')
    rows = db.execute(select(Staff, StaffDirectoryProfile).join(
        StaffDirectoryProfile, StaffDirectoryProfile.staff_id == Staff.id
    ).where(Staff.role == 'worker', Staff.is_active.is_(True), StaffDirectoryProfile.status == 'PENDING').order_by(StaffDirectoryProfile.updated_at)).all()
    output = []
    for s, p in rows:
        item = staff_profile_data(p, s, owner=True, db=db)
        rev = latest_profile_review(db, s.id, 'PENDING')
        item['review'] = serialize_profile_review(rev) if rev else None
        output.append(item)
    return output

@app.get('/api/staff/directory/review/{staff_id}/photo')
def directory_review_photo(staff_id: int, staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    if staff.role != 'admin':
        raise HTTPException(403, 'Administrator huquqi kerak')
    target = db.get(Staff, staff_id)
    profile = db.get(StaffDirectoryProfile, staff_id)
    if not target or target.role != 'worker' or not profile or profile.status != 'PENDING' or not profile.photo_name:
        raise HTTPException(404, 'Rasm mavjud emas')
    path = STAFF_PHOTOS / profile.photo_name
    if not path.is_file():
        raise HTTPException(404, 'Rasm mavjud emas')
    return FileResponse(path, media_type='image/jpeg', headers={'Cache-Control':'private, no-store', 'X-Content-Type-Options':'nosniff'})

class DirectoryDecision(BaseModel):
    approve: bool

@app.post('/api/staff/directory/{staff_id}/decision')
def directory_decision(staff_id: int, decision: DirectoryDecision, staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    if staff.role != 'admin':
        raise HTTPException(403, 'Administrator huquqi kerak')
    target = db.get(Staff, staff_id)
    profile = db.get(StaffDirectoryProfile, staff_id)
    if not target or target.role != 'worker' or not profile or profile.status != 'PENDING':
        raise HTTPException(409, 'Tasdiqlash uchun yangi profil topilmadi')
    review = latest_profile_review(db, staff_id, 'PENDING')
    if not review:
        raise HTTPException(409, 'Amaldagi tekshiruv so‘rovi mavjud emas')
    review.decision = 'APPROVED' if decision.approve else 'REJECTED'
    review.reviewed_by = staff.id
    review.reviewed_at = datetime.now(timezone.utc)
    profile.status = 'PUBLISHED' if decision.approve else 'REJECTED'
    if decision.approve:
        profile.approved_snapshot_json = json.dumps(profile_snapshot(profile, target), ensure_ascii=False)
    profile.updated_at = datetime.now(timezone.utc)
    db.commit()
    return staff_profile_data(profile, target, db=db)

# v22: administrator-private staff directory, completed work and report ratings.
def staff_task_ids(db: Session, staff_id: int) -> list[int]:
    # A worker may be assigned alone or as a brigadier/member. Count every issue once.
    crew_ids = select(BrigadeIssueMember.issue_id).where(BrigadeIssueMember.staff_id == staff_id)
    return list(db.scalars(select(Issue.id).where(
        or_(Issue.assigned_to == staff_id, Issue.id.in_(crew_ids))).order_by(Issue.id.desc())))

def admin_employee_summary(db: Session, employee: Staff, detailed: bool = False):
    ids = staff_task_ids(db, employee.id)
    issues = list(db.scalars(select(Issue).where(Issue.id.in_(ids)).order_by(Issue.updated_at.desc()))) if ids else []
    feedback = {f.issue_id: f for f in db.scalars(select(IssueFeedback).where(IssueFeedback.issue_id.in_(ids)))} if ids else {}
    performance = employee_performance(db, employee.id)
    profile = db.get(StaffDirectoryProfile, employee.id)
    base = {'id':employee.id,'name':employee.display_name or employee.username,
            'is_active': bool(employee.is_active), 'deactivated_at': employee.deactivated_at.isoformat() if employee.deactivated_at else None,
            'direction_badge': staff_direction_badge(profile.specialization if profile else ''),
            'username':employee.username,'position':profile.position if profile else '',
            'organization':profile.organization if profile else '',
            'specialization':profile.specialization if profile else '',
            'work_hours':profile.work_hours if profile else '',
            'about':profile.about if profile else '',
            'status':profile.status if profile else 'DRAFT',
            'total_tasks':performance['total_tasks'],
            'resolved':performance['completed_tasks'],
            'active':sum(i.status not in {'RESOLVED','REJECTED'} for i in issues),
            'reviewing':sum(i.status == 'PENDING_REVIEW' for i in issues),
            'ratings_count':performance['ratings_count'], 'average_stars':performance['average_stars'],
            'rating_breakdown':performance['rating_breakdown']}
    if not detailed:
        return base
    base['deactivated_reason'] = employee.deactivated_reason if not employee.is_active else ''
    base['tasks'] = [{'id':i.id,'code':i.code,'title':i.title,'category':i.category,
                      'address':i.address,'status':i.status,
                      'assigned_as':'individual' if i.assigned_to == employee.id else 'brigade',
                      'updated_at':i.updated_at.isoformat() if i.updated_at else None,
                      'rating':feedback[i.id].stars if i.id in feedback else None,
                      'comment':feedback[i.id].comment if i.id in feedback else None,
                      'proofs_submitted':db.scalar(select(func.count()).select_from(IssueProof).where(
                          IssueProof.issue_id == i.id, IssueProof.staff_id == employee.id)) or 0}
                     for i in issues[:60]]
    reviews = list(db.scalars(select(StaffProfileReview).where(
        StaffProfileReview.staff_id == employee.id).order_by(StaffProfileReview.id.desc()).limit(15)))
    base['profile_reviews'] = [serialize_profile_review(r) for r in reviews]
    actions = db.execute(select(StaffAction, Issue.code).join(Issue, Issue.id == StaffAction.issue_id).where(
        StaffAction.staff_id == employee.id).order_by(StaffAction.id.desc()).limit(40)).all()
    base['activity'] = [{'issue_id':a.issue_id,'issue_code':code,'action':a.action,'note':a.note,
                         'at':a.created_at.isoformat() if a.created_at else None} for a,code in actions]
    # ratings are for the RESOLVED ISSUES, NOT an independent judgment of the employee.
    return base

@app.get('/api/staff/admin/employees')
def admin_employees(view: Literal['active', 'archive'] = 'active',
                    staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    # An archived employee never appears in the current staff directory.
    dispatch_admin(staff)
    workers = db.scalars(select(Staff).where(
        Staff.role == 'worker', Staff.is_active.is_(view == 'active')
    ).order_by(Staff.display_name, Staff.id)).all()
    return [admin_employee_summary(db, worker) for worker in workers]


@app.get('/api/staff/admin/citizens')
def admin_citizens(page: Annotated[int, Query(ge=1, le=10000)] = 1,
                   staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    dispatch_admin(staff)
    return citizen_page(db, page)


class CitizenSearch(BaseModel):
    query: str = Field(max_length=100)
    page: int = Field(default=1, ge=1, le=10000)


@app.post('/api/staff/admin/citizens/search')
def search_citizens(data: CitizenSearch, request: Request,
                    staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    dispatch_admin(staff)
    check_rate(request, 'citizen_search', 90, 60)
    # Keep names and phone numbers out of access logs and browser history.
    return citizen_page(db, data.page, data.query.strip())


def citizen_page(db: Session, page: int, term: str = '') -> dict:
    query = select(SmsCitizen.full_name, SmsCitizen.phone, SmsCitizen.created_at)
    if term:
        digits = re.sub(r'[+()\s-]', '', term)
        if digits.isdecimal():
            query = query.where(SmsCitizen.phone.contains(digits, autoescape=True))
        else:
            query = query.where(SmsCitizen.full_name.icontains(term, autoescape=True))
    page_size = 50
    rows = db.execute(
        query
        .order_by(SmsCitizen.created_at.desc(), SmsCitizen.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size + 1)
    ).all()
    return {
        'items': [
            {'full_name': name, 'phone': phone,
             'created_at': as_utc(created_at).isoformat() if created_at else None}
            for name, phone, created_at in rows[:page_size]
        ],
        'has_more': len(rows) > page_size,
    }

@app.get('/api/staff/admin/employees/{employee_id}')
def admin_employee_details(employee_id: int, staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    dispatch_admin(staff)
    employee = db.get(Staff, employee_id)
    if not employee or employee.role != 'worker':
        raise HTTPException(404, 'Xodim topilmadi')
    return admin_employee_summary(db, employee, detailed=True)

class OffboardEmployee(BaseModel):
    reason: str = Field(min_length=8, max_length=300)
    confirm_username: str = Field(min_length=1, max_length=90)

    @field_validator('reason')
    @classmethod
    def valid_reason(cls, value: str):
        cleaned = ' '.join(value.split())
        if len(cleaned) < 8:
            raise ValueError('Sabab kamida 8 belgidan iborat bo‘lsin')
        return cleaned


@app.delete('/api/staff/admin/employees/{employee_id}')
def offboard_employee(employee_id: int, data: OffboardEmployee, request: Request,
                      staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    """Safely deactivate (do not erase) a departed employee; preserve reports and audit.

    Refuse while they are assigned an open issue or belong to an active brigade.
    Prevent revocation of an administrator and all employee tokens/Telegram links.
    """
    dispatch_admin(staff)
    check_rate(request, 'offboard:' + str(staff.id), 12, 3600)
    worker = db.get(Staff, employee_id)
    if not worker or worker.role != 'worker':
        raise HTTPException(404, 'Xodim topilmadi')
    if not worker.is_active:
        raise HTTPException(409, 'Xodim akkaunti allaqachon o‘chirilgan')
    if data.confirm_username.strip() != worker.username:
        raise HTTPException(422, 'Tasdiqlash uchun xodim loginini aniq kiriting')
    ids = staff_task_ids(db, employee_id)
    if ids and db.scalar(select(func.count(Issue.id)).where(
            Issue.id.in_(ids), Issue.status.not_in(CLOSED_STATUSES))):
        raise HTTPException(409, 'Xodimda ochiq vazifalar mavjud. Avval ularni boshqa ijrochiga o‘tkazing yoki yakunlang.')
    active_teams = db.scalar(select(func.count(BrigadeMember.id)).join(
        Brigade, Brigade.id == BrigadeMember.brigade_id).where(
            BrigadeMember.staff_id == employee_id, Brigade.active.is_(True))) or 0
    if active_teams:
        raise HTTPException(409, 'Xodim faol brigadada bor. Avval uni brigadadan chiqaring yoki brigadani faolsizlantiring.')
    worker.is_active = False
    worker.deactivated_at = datetime.now(timezone.utc)
    worker.deactivated_reason = data.reason
    worker.deactivated_by = staff.id
    dispatch = db.get(StaffDispatchProfile, worker.id)
    if dispatch:
        dispatch.available = False
    db.execute(delete(StaffToken).where(StaffToken.staff_id == worker.id))
    db.execute(delete(StaffTelegramLink).where(StaffTelegramLink.staff_id == worker.id))
    db.execute(delete(StaffTelegramCode).where(StaffTelegramCode.staff_id == worker.id))
    db.execute(delete(StaffNotification).where(StaffNotification.staff_id == worker.id, StaffNotification.delivered_at.is_(None)))
    db.commit()
    return {'ok': True, 'employee_id': worker.id, 'status': 'DEACTIVATED',
            'message': 'Kirish o‘chirildi. Eski ishlar va baholar arxivda saqlanadi.'}


# v14 · Dispatcher: specialization + zone + shift availability + current load.
# Recommendations are NOT automatic assignments: admin confirms each match.
def dispatch_admin(user: Staff):
    if user.role != 'admin':
        raise HTTPException(403, 'Bu bo‘lim faqat administrator uchun')


def clean_dispatch_categories(values: list[str]):
    if len(values) > len(CATEGORY_IDS) or any(v not in CATEGORY_IDS for v in values):
        raise HTTPException(422, 'Noto‘g‘ri faoliyat yo‘nalishi')
    return sorted(set(values))


class DispatchWorkerSettings(BaseModel):
    categories: list[str] = Field(default_factory=list)
    zone: str = Field(default='', max_length=100)
    capacity: int = Field(default=5, ge=1, le=30)
    available: bool = True


class DispatchNewWorker(DispatchWorkerSettings):
    username: str = Field(min_length=3, max_length=50, pattern=r'^[A-Za-z0-9_.-]+$')
    display_name: str = Field(min_length=2, max_length=100)
    password: str = Field(min_length=12, max_length=128)


class DispatchAssign(BaseModel):
    issue_id: int = Field(ge=1)
    worker_id: int = Field(ge=1)


def dispatch_workloads(db: Session) -> dict[int, int]:
    rows = db.execute(select(Issue.assigned_to, func.count(Issue.id))
                      .where(Issue.assigned_to.is_not(None))
                      .where(Issue.status.not_in(CLOSED_STATUSES))
                      .group_by(Issue.assigned_to)).all()
    loads = {staff_id: count for staff_id, count in rows}
    # Brigade's non-leader participants also carry an active task on their workload.
    additional = db.execute(
        select(BrigadeIssueMember.staff_id, func.count(BrigadeIssueMember.issue_id))
        .join(Issue, Issue.id == BrigadeIssueMember.issue_id)
        .where(Issue.status.not_in(CLOSED_STATUSES), BrigadeIssueMember.staff_id != Issue.assigned_to)
        .group_by(BrigadeIssueMember.staff_id)).all()
    for sid, count in additional:
        loads[sid] = loads.get(sid, 0) + count
    return loads


def dispatch_info(worker: Staff, profile: StaffDispatchProfile | None, loads: dict[int, int]):
    try:
        categories = json.loads(profile.categories_json) if profile else []
    except (TypeError, ValueError):
        categories = []
    return {
        'id': worker.id, 'name': worker.display_name or worker.username,
        'username': worker.username, 'categories': categories,
        'zone': profile.zone if profile else '', 'capacity': profile.capacity if profile else 5,
        'available': bool(profile.available) if profile else True,
        'open_tasks': loads.get(worker.id, 0),
    }


def dispatch_eligibility(worker: dict, issue: Issue) -> bool:
    if not worker['available'] or worker['open_tasks'] >= worker['capacity']:
        return False
    if issue.category not in worker['categories']:
        return False
    # Pilot zone is a literal locality label in the free-form address. If it is
    # set but cannot be found, do not silently assume a geographic match.
    zone = worker['zone'].strip().casefold()
    return not zone or zone in (issue.address or '').casefold()


def brigade_public(team: Brigade, db: Session):
    ids = db.scalars(select(BrigadeMember.staff_id).where(BrigadeMember.brigade_id == team.id)).all()
    names = {s.id: s.display_name or s.username for s in db.scalars(select(Staff).where(Staff.id.in_(ids))).all()}
    return {'id': team.id, 'name': team.name, 'leader_id': team.leader_id, 'active': bool(team.active),
            'members': [{'id': sid, 'name': names.get(sid, '?'), 'is_leader': sid == team.leader_id} for sid in ids]}


def brigade_eligible(team: dict, issue: Issue, workers: dict[int, dict]) -> bool:
    if not team['active'] or len(team['members']) < 2:
        return False
    leader = workers.get(team['leader_id'])
    if not leader or not dispatch_eligibility(leader, issue):
        return False
    # An electrician must not be dispatched to a water-only call even as a
    # brigade member. Every member must be qualified for this issue category.
    for member in team['members']:
        worker = workers.get(member['id'])
        if not worker or not dispatch_eligibility(worker, issue):
            return False
    return True


def dispatch_worker_list(db: Session):
    loads = dispatch_workloads(db)
    workers = db.scalars(select(Staff).where(Staff.role == 'worker', Staff.is_active.is_(True)).order_by(Staff.id)).all()
    profiles = {p.staff_id: p for p in db.scalars(select(StaffDispatchProfile))}
    return [dispatch_info(w, profiles.get(w.id), loads) for w in workers]


@app.get('/api/staff/dispatch/board')
def dispatch_board(page: int = Query(default=1, ge=1, le=10000),
                   per_page: int = Query(default=30, ge=1, le=100),
                   staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    dispatch_admin(staff)
    workers = dispatch_worker_list(db)
    worker_by_id = {w['id']: w for w in workers}
    brigades = [brigade_public(b, db) for b in db.scalars(select(Brigade).order_by(Brigade.id.desc()))]
    open_filter = (Issue.assigned_to.is_(None), Issue.status.not_in(CLOSED_STATUSES))
    total = db.scalar(select(func.count(Issue.id)).where(*open_filter)) or 0
    votes = func.count(Vote.id)
    ranking = case((votes >= 10, 0), (votes >= 5, 1), else_=2)
    # Page on the server, prioritizing most-supported issues without loading all.
    statement = (select(Issue).outerjoin(Vote, Vote.issue_id == Issue.id)
                 .where(*open_filter).group_by(Issue.id)
                 .order_by(ranking, Issue.created_at.asc(), Issue.id.asc())
                 .offset((page - 1) * per_page).limit(per_page))
    issues = db.scalars(statement).all()
    queue = []
    for issue in issues:
        match = [w for w in workers if dispatch_eligibility(w, issue)]
        # Least occupied workers first; ties prefer greater free capacity.
        match.sort(key=lambda w: (w['open_tasks'] / w['capacity'], w['open_tasks'], w['id']))
        public = issue_public(issue, db)
        queue.append({**public, 'recommended': [w['id'] for w in match[:5]],
                      'recommended_brigades': [b['id'] for b in brigades if brigade_eligible(b, issue, worker_by_id)]})
    return {'queue': queue, 'workers': workers, 'brigades': brigades,
            'pagination': {'page': page, 'per_page': per_page, 'total': total,
                           'has_next': page * per_page < total},
            'summary': {'unassigned': total, 'without_match': sum(not i['recommended'] for i in queue),
                        'workers': len(workers), 'available': sum(w['available'] and w['open_tasks'] < w['capacity'] for w in workers)}}


@app.get('/api/staff/dispatch/shortages')
def dispatch_shortages(staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    """Admin-only staffing shortages for ALL unassigned open issues, not one page.

    A missing specialty is different from a worker temporarily unavailable
    because of their shift, area or capacity. Never leak reporter identity.
    """
    dispatch_admin(staff)
    workers = dispatch_worker_list(db)
    categories = {cat[0]: cat[1] for cat in CATEGORIES}
    grouped = {}
    pending = (select(Issue.id, Issue.code, Issue.title, Issue.category,
                      Issue.address, Issue.status)
               .where(Issue.assigned_to.is_(None), Issue.status.not_in(CLOSED_STATUSES))
               .order_by(Issue.created_at.asc(), Issue.id.asc()))
    # Stream DB records rather than loading whole ORM Issue objects into memory.
    for iid, code, title, category, address, status in db.execute(pending).yield_per(300):
        specialists = [w for w in workers if category in w['categories']]
        if not specialists:
            reason = 'NO_SPECIALIST'
        elif not any(w['available'] and w['open_tasks'] < w['capacity'] and
                     (not w['zone'].strip() or w['zone'].strip().casefold() in
                      (address or '').casefold()) for w in specialists):
            reason = 'UNAVAILABLE'
        else:
            continue  # This issue can already be assigned by an administrator.
        group_key = (category, reason)
        if group_key not in grouped:
            grouped[group_key] = dict(category=category,
                name=categories.get(category, category), reason=reason,
                issue_count=0, active_specialists=len(specialists), examples=[])
        item = grouped[group_key]
        item['issue_count'] += 1
        if len(item['examples']) < 3:
            item['examples'].append(dict(id=iid, code=code, title=title,
                                         address=address, status=status))
    groups = sorted(grouped.values(), key=lambda r: (-r['issue_count'],
                                r['reason'] != 'NO_SPECIALIST', r['category']))
    return {'groups': groups,
            'summary': {'issues_without_specialist': sum(
                g['issue_count'] for g in groups if g['reason'] == 'NO_SPECIALIST'),
                'issues_unavailable': sum(g['issue_count'] for g in groups if g['reason'] == 'UNAVAILABLE'),
                'categories_without_specialist': len({g['category'] for g in groups
                                                       if g['reason'] == 'NO_SPECIALIST'})}}


# v15 · Brigade work. Admin manually creates teams and confirms each assignment.
class BrigadeForm(BaseModel):
    name: str = Field(min_length=3, max_length=110)
    leader_id: int = Field(ge=1)
    member_ids: list[int] = Field(min_length=2, max_length=12)
    active: bool = True


class BrigadeAssign(BaseModel):
    issue_id: int = Field(ge=1)
    brigade_id: int = Field(ge=1)


def validated_brigade_members(data: BrigadeForm, db: Session):
    ids = data.member_ids
    if len(ids) != len(set(ids)) or data.leader_id not in ids:
        raise HTTPException(422, 'Brigada a’zolari takrorlanmasin va rahbar ro‘yxatda bo‘lsin')
    found = db.scalars(select(Staff).where(Staff.id.in_(ids), Staff.role == 'worker', Staff.is_active.is_(True))).all()
    if len(found) != len(ids):
        raise HTTPException(422, 'Brigadaga faqat mavjud xodimlarni tanlang')
    return ids


@app.get('/api/staff/brigades')
def brigade_list(staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    dispatch_admin(staff)
    teams = db.scalars(select(Brigade).order_by(Brigade.id.desc())).all()
    return [brigade_public(t, db) for t in teams]


@app.post('/api/staff/brigades', status_code=201)
def brigade_create(data: BrigadeForm, staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    dispatch_admin(staff)
    ids = validated_brigade_members(data, db)
    name = ' '.join(data.name.split())
    if len(name) < 3:
        raise HTTPException(422, 'Brigada nomi kamida 3 belgi bo‘lishi kerak')
    team = Brigade(name=name, leader_id=data.leader_id, active=data.active)
    db.add(team)
    db.flush()
    db.add_all([BrigadeMember(brigade_id=team.id, staff_id=sid) for sid in ids])
    _audit_v135_admin(db, staff, 'BRIGADE_CREATED', 'brigade', team.id,
                      {'leader_id': team.leader_id, 'members': len(ids), 'active': bool(team.active)})
    db.commit()
    return brigade_public(team, db)


@app.put('/api/staff/brigades/{brigade_id}')
def brigade_update(brigade_id: int, data: BrigadeForm,
                   staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    dispatch_admin(staff)
    team = db.get(Brigade, brigade_id)
    if not team:
        raise HTTPException(404, 'Brigada topilmadi')
    if db.scalar(select(BrigadeIssue.issue_id).join(Issue, Issue.id == BrigadeIssue.issue_id)
                 .where(BrigadeIssue.brigade_id == brigade_id, Issue.status.not_in(CLOSED_STATUSES))):
        raise HTTPException(409, 'Faol vazifasi bor brigadani tahrirlashdan oldin ishni yakunlang')
    ids = validated_brigade_members(data, db)
    team.name = ' '.join(data.name.split())
    team.leader_id = data.leader_id
    team.active = data.active
    for old in db.scalars(select(BrigadeMember).where(BrigadeMember.brigade_id == team.id)).all():
        db.delete(old)
    db.flush()
    db.add_all([BrigadeMember(brigade_id=team.id, staff_id=sid) for sid in ids])
    _audit_v135_admin(db, staff, 'BRIGADE_UPDATED', 'brigade', team.id,
                      {'leader_id': team.leader_id, 'members': len(ids), 'active': bool(team.active)})
    db.commit()
    return brigade_public(team, db)


@app.post('/api/staff/brigades/assign')
def brigade_assign(data: BrigadeAssign, staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    dispatch_admin(staff)
    issue = db.scalar(select(Issue).where(Issue.id == data.issue_id).with_for_update())
    if not issue:
        raise HTTPException(404, 'Murojaat topilmadi')
    if issue.assigned_to is not None or db.get(BrigadeIssue, issue.id) or issue.status in CLOSED_STATUSES or issue.status in ('IN_PROGRESS', 'PENDING_REVIEW'):
        raise HTTPException(409, 'Bu murojaat allaqachon biriktirilgan yoki yopilgan')
    team = db.get(Brigade, data.brigade_id)
    if not team:
        raise HTTPException(404, 'Brigada topilmadi')
    workers = {w['id']: w for w in dispatch_worker_list(db)}
    if not brigade_eligible(brigade_public(team, db), issue, workers):
        raise HTTPException(409, 'Brigada yo‘nalishi, hududi, bandligi yoki rahbari mos emas')
    issue.assigned_to = team.leader_id  # backward-compatible field for the leader
    issue.status = 'FORWARDED'
    issue.updated_at = datetime.now(timezone.utc)
    db.add(BrigadeIssue(issue_id=issue.id, brigade_id=team.id, brigade_name=team.name))
    members = db.scalars(select(BrigadeMember.staff_id).where(BrigadeMember.brigade_id == team.id)).all()
    db.add_all([BrigadeIssueMember(issue_id=issue.id, staff_id=sid, is_leader=(sid == team.leader_id))
                for sid in members])
    db.add(IssueEvent(issue_id=issue.id, status='FORWARDED', actor='admin',
                      message='Vazifa ' + team.name + ' brigadasiga biriktirildi'))
    queue_staff_notification(db, issue, members)
    queue_citizen_notification(db, issue, '👷 Murojaatingiz brigadaga biriktirildi', 'assigned')
    _audit_v135_admin(db, staff, 'DISPATCH_BRIGADE_ASSIGNED', 'issue', issue.id,
                      {'brigade_id': team.id, 'leader_id': team.leader_id,
                       'worker_count': len(members)})
    db.commit()
    return {'ok': True, 'issue_id': issue.id, 'brigade_id': team.id, 'status': issue.status}


@app.post('/api/staff/dispatch/workers', status_code=201)
def dispatch_create_worker(data: DispatchNewWorker, staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    dispatch_admin(staff)
    categories = clean_dispatch_categories(data.categories)
    name = ' '.join(data.display_name.strip().split())
    if len(name) < 2:
        raise HTTPException(422, 'Xodim ismini kiriting')
    clash = db.scalar(select(Staff.id).where(or_(func.lower(Staff.username) == data.username.casefold(),
                         func.lower(Staff.display_name) == name.casefold())))
    if clash:
        raise HTTPException(409, 'Login yoki ism band')
    salt = secrets.token_hex(16)
    worker = Staff(username=data.username, display_name=name, role='worker', salt=salt,
                   password_hash=hash_password(data.password, salt))
    db.add(worker)
    db.flush()
    db.add(StaffDispatchProfile(staff_id=worker.id, categories_json=json.dumps(categories),
                                zone=data.zone.strip(), capacity=data.capacity, available=data.available))
    _audit_v135_admin(db, staff, 'WORKER_CREATED', 'staff', worker.id,
                      {'capacity': data.capacity, 'available': bool(data.available)})
    db.commit()
    return dispatch_info(worker, db.get(StaffDispatchProfile, worker.id), dispatch_workloads(db))


# Dedicated admin onboarding. Admin chooses username; server generates the one-time secret.
# The plaintext secret is returned ONLY in the successful creation response and never persisted.
class AdminNewWorker(DispatchWorkerSettings):
    username: str = Field(min_length=3, max_length=50, pattern=r'^[A-Za-z0-9_.-]+$')
    display_name: str = Field(min_length=2, max_length=100)


@app.post('/api/staff/admin/workers', status_code=201)
def admin_add_worker(data: AdminNewWorker, request: Request,
                     staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    dispatch_admin(staff)
    check_rate(request, 'admin_create_worker:' + str(staff.id), 30, 3600)
    categories = clean_dispatch_categories(data.categories)
    name = ' '.join(data.display_name.strip().split())
    login_name = data.username.strip()
    if len(name) < 2 or not login_name:
        raise HTTPException(422, 'Xodim ismi va logini majburiy')
    clash = db.scalar(select(Staff.id).where(or_(
        func.lower(Staff.username) == login_name.casefold(),
        func.lower(Staff.display_name) == name.casefold(),
        func.lower(Staff.display_name) == login_name.casefold(),
        func.lower(Staff.username) == name.casefold())))
    if clash:
        raise HTTPException(409, 'Login yoki ism allaqachon mavjud')
    temporary_password = secrets.token_urlsafe(24)
    salt = secrets.token_hex(16)
    worker = Staff(username=login_name, display_name=name, role='worker', salt=salt,
                   password_hash=hash_password(temporary_password, salt), must_change_password=True)
    db.add(worker)
    try:
        db.flush()
        db.add(StaffDispatchProfile(staff_id=worker.id, categories_json=json.dumps(categories),
                                    zone=data.zone.strip(), capacity=data.capacity, available=data.available))
        _audit_v135_admin(db, staff, 'WORKER_CREATED', 'staff', worker.id,
                          {'capacity': data.capacity, 'available': bool(data.available)})
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, 'Login allaqachon band')
    return {'id': worker.id, 'username': worker.username, 'display_name': worker.display_name,
            'role': 'worker', 'must_change_password': True, 'temporary_password': temporary_password}


@app.post('/api/staff/admin/workers/{worker_id}/reset-password')
def admin_reset_worker_password(worker_id: int, request: Request,
                                staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    dispatch_admin(staff)
    check_rate(request, 'admin_reset_pw:' + str(staff.id), 15, 3600)
    if worker_id == staff.id:
        raise HTTPException(403, 'Administrator o‘z parolini xodim qayta tiklash orqali o‘zgartira olmaydi')
    worker = db.get(Staff, worker_id)
    if worker is None or worker.role != 'worker' or not worker.is_active:
        raise HTTPException(404, 'Xodim topilmadi')
    temporary = secrets.token_urlsafe(24)
    salt = secrets.token_hex(16)
    worker.salt = salt
    worker.password_hash = hash_password(temporary, salt)
    _audit_v135_admin(db, staff, 'PASSWORD_RESET', 'staff', worker.id, {})
    worker.must_change_password = True
    db.execute(delete(StaffToken).where(StaffToken.staff_id == worker.id))
    db.commit()
    return {'ok': True, 'username': worker.username, 'temporary_password': temporary,
            'must_change_password': True}


@app.put('/api/staff/dispatch/workers/{worker_id}')
def dispatch_update_worker(worker_id: int, data: DispatchWorkerSettings,
                           staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    dispatch_admin(staff)
    target = db.get(Staff, worker_id)
    if not target or target.role != 'worker' or not target.is_active:
        raise HTTPException(404, 'Ijrochi topilmadi')
    categories = clean_dispatch_categories(data.categories)
    profile = db.get(StaffDispatchProfile, worker_id)
    if profile is None:
        profile = StaffDispatchProfile(staff_id=worker_id)
        db.add(profile)
    profile.categories_json = json.dumps(categories)
    profile.zone = data.zone.strip()
    profile.capacity = data.capacity
    profile.available = data.available
    _audit_v135_admin(db, staff, 'WORKER_DISPATCH_UPDATED', 'staff', worker_id,
                      {'available': bool(profile.available), 'capacity': profile.capacity,
                       'category_count': len(categories), 'zone_changed': True})
    db.commit()
    return dispatch_info(target, profile, dispatch_workloads(db))


@app.post('/api/staff/dispatch/assign')
def dispatch_assign(data: DispatchAssign, staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    dispatch_admin(staff)
    # Serialize competing dispatchers' writes on PostgreSQL; SQLite pilot uses
    # a single dispatch operator and explicit revalidation immediately before commit.
    query = select(Issue).where(Issue.id == data.issue_id).with_for_update()
    issue = db.scalar(query)
    if not issue:
        raise HTTPException(404, 'Murojaat topilmadi')
    if issue.assigned_to is not None or db.get(BrigadeIssue, issue.id) or issue.status in CLOSED_STATUSES or issue.status in ('IN_PROGRESS', 'PENDING_REVIEW'):
        raise HTTPException(409, 'Murojaat boshqa xodimga biriktirilgan yoki yopilgan')
    worker = db.get(Staff, data.worker_id)
    if not worker or worker.role != 'worker' or not worker.is_active:
        raise HTTPException(404, 'Xodim topilmadi')
    profile = db.get(StaffDispatchProfile, worker.id)
    if not dispatch_eligibility(dispatch_info(worker, profile, dispatch_workloads(db)), issue):
        raise HTTPException(409, 'Xodimning yo‘nalishi, hududi, navbatchiligi yoki bo‘sh joyi mos emas')
    issue.assigned_to = worker.id
    issue.status = 'FORWARDED'
    issue.updated_at = datetime.now(timezone.utc)
    db.add(IssueEvent(issue_id=issue.id, status=issue.status,
                      actor='admin', message='Vazifa mas’ul xodimga biriktirildi'))
    queue_staff_notification(db, issue, [worker.id])
    queue_citizen_notification(db, issue, '👷 Murojaatingiz mas’ul ijrochiga biriktirildi', 'assigned')
    _audit_v135_admin(db, staff, 'DISPATCH_WORKER_ASSIGNED', 'issue', issue.id,
                      {'worker_id': worker.id})
    db.commit()
    return {'ok': True, 'issue_id': issue.id, 'worker_id': worker.id, 'status': issue.status}


# WORKER PRO v53. All routes require an active staff bearer token.
# The worker may see their own/brigade tasks; only the assigned worker or
# brigade leader may mutate task progress. Admin is allowed to review all.
def wp_issue(issue_id: int, staff: Staff, db: Session, *, write: bool = False) -> Issue:
    issue = db.get(Issue, issue_id)
    if issue is None:
        raise HTTPException(404, 'Vazifa topilmadi')
    if staff.role == 'admin':
        return issue
    if staff.role != 'worker':
        raise HTTPException(403, 'Ruxsat yo‘q')
    if write:
        allowed = worker_can_manage(issue, staff.id, db)
    else:
        allowed = db.scalar(select(Issue.id).where(Issue.id == issue_id,
                       accessible_worker_issues(db, staff.id))) is not None
    if not allowed:
        raise HTTPException(403, 'Bu vazifaga ruxsatingiz yo‘q')
    return issue


def wp_overview(issue: Issue, db: Session, *, meta: WorkerTaskMeta | None = None) -> dict:
    # This helper is also used by the individual task endpoint; the summary
    # sends pre-fetched metadata for faster, consistent results.
    if meta is None:
        meta = db.get(WorkerTaskMeta, issue.id)
    return {'issue_id':issue.id, 'code':issue.code, 'title':issue.title,
            'address':issue.address, 'status':issue.status,
            'stage':meta.stage if meta and meta.stage else 'ASSIGNED',
            'planned_on':plan_date_iso(meta.planned_on) if meta else None,
            'latitude':issue.lat, 'longitude':issue.lng}

@app.get('/api/staff/worker-pro/summary')
def wp_summary(staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    q = select(Issue).order_by(Issue.created_at.desc()).limit(500)
    if staff.role == 'worker':
        q = q.where(accessible_worker_issues(db, staff.id))
    issues = list(db.scalars(q).all())
    ids = [i.id for i in issues]
    # One SELECT each instead of hundreds of per-task SELECTs. Large sites
    # otherwise risk slow responses and SQLite lock contention.
    metadata = {m.issue_id: m for m in db.scalars(
        select(WorkerTaskMeta).where(WorkerTaskMeta.issue_id.in_(ids))).all()} if ids else {}
    feedback_by_issue = {f.issue_id: f.stars for f in db.scalars(
        select(IssueFeedback).where(IssueFeedback.issue_id.in_(ids))).all()} if ids else {}
    plans = [wp_overview(i, db, meta=metadata[i.id]) if i.id in metadata
             else {'issue_id':i.id, 'code':i.code, 'title':i.title,
                   'address':i.address, 'status':i.status, 'stage':'ASSIGNED',
                   'planned_on':None, 'latitude':i.lat, 'longitude':i.lng}
             for i in issues]
    # v75: include actual per-task priority/SLA in the already authorized
    # Worker Pro summary. Avoid per-row queries and avoid invented deadlines.
    # Keep the original issue list/order, permissions, and DB schema intact.
    from .smart_features import SmartIssuePolicy, suggested_priority, aware
    policy_by_id = {p.issue_id: p for p in db.scalars(
        select(SmartIssuePolicy).where(SmartIssuePolicy.issue_id.in_(ids))).all()} if ids else {}
    vote_counts = dict(db.execute(
        select(Vote.issue_id, func.count(Vote.id)).where(Vote.issue_id.in_(ids))
        .group_by(Vote.issue_id)).all()) if ids else {}
    for row, issue in zip(plans, issues):
        policy = policy_by_id.get(issue.id)
        level = policy.priority if policy and policy.priority != 'AUTO' else suggested_priority(
            issue, vote_counts.get(issue.id, 0))
        row['priority'] = level
        row['due_at'] = aware(policy.due_at).isoformat() if policy and policy.due_at else None
    now = tashkent_today()
    week_end = now + timedelta(days=6)
    scheduled = [p for p in plans if p['planned_on'] and
                 now.isoformat() <= p['planned_on'] <= week_end.isoformat() and
                 p['status'] not in CLOSED_STATUSES]
    scheduled.sort(key=lambda p: (p['planned_on'], p['code']))
    done = sum(1 for i in issues if i.status == 'RESOLVED')
    open_count = sum(1 for i in issues if i.status not in CLOSED_STATUSES)
    active = sum(1 for i in issues if i.status == 'IN_PROGRESS')
    # Existing feedback is tied to the issue; no fictional worker rating.
    feedbacks = list(feedback_by_issue.values())
    dispatch = db.get(StaffDispatchProfile, staff.id) if staff.role == 'worker' else None
    directory = db.get(StaffDirectoryProfile, staff.id) if staff.role == 'worker' else None
    plans.sort(key=lambda task: (task['status'] in CLOSED_STATUSES, task['planned_on'] != now.isoformat()))
    return {'tasks': plans, 'today_date': now.isoformat(), 'total':len(issues), 'active': active,
            'open':open_count, 'done':done, 'today':sum(p['planned_on']==now.isoformat() for p in scheduled),
            'week':scheduled, 'rating':round(sum(feedbacks)/len(feedbacks),1) if feedbacks else None,
            'rating_count':len(feedbacks),
            'shift': {'available': bool(dispatch.available),
                      'zone':dispatch.zone, 'work_hours':directory.work_hours if directory else ''}
                    if dispatch else None}

@app.get('/api/staff/worker-pro/issues/{issue_id}')
def wp_detail(issue_id: int, staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    issue = wp_issue(issue_id, staff, db)
    helps = db.scalars(select(WorkerHelp).where(WorkerHelp.issue_id == issue.id).order_by(WorkerHelp.id.desc()).limit(30)).all()
    chats = db.scalars(select(WorkerChat).where(WorkerChat.issue_id == issue.id).order_by(WorkerChat.id.desc()).limit(80)).all()
    photos = db.scalars(select(WorkerEvidence).where(WorkerEvidence.issue_id == issue.id).order_by(WorkerEvidence.id.desc()).limit(30)).all()
    legacy_photos = db.scalars(select(IssueProof).where(IssueProof.issue_id == issue.id).order_by(IssueProof.id.desc()).limit(20)).all()
    return {'task':wp_overview(issue, db),
            'can_edit': staff.role == 'admin' or worker_can_manage(issue, staff.id, db),
            'help':[{'id':h.id,'kind':h.kind,'message':h.message,'status':h.status,
                     'created_at':h.created_at.isoformat()} for h in helps],
            'chat':[{'id':m.id,'by':db.get(Staff,m.sender_id).display_name or db.get(Staff,m.sender_id).username if db.get(Staff,m.sender_id) else 'Xodim',
                     'mine':m.sender_id==staff.id,'message':m.body,'created_at':m.created_at.isoformat()} for m in reversed(chats)],
            'photos':([{'id':x.id,'phase':x.phase,'legacy':False,'created_at':x.created_at.isoformat()}
                      for x in photos] +
                      [{'id':x.id,'phase':'after','legacy':True,'created_at':x.created_at.isoformat()}
                      for x in legacy_photos])}

class WorkerStageUpdate(BaseModel):
    stage: Literal['ASSIGNED','ON_ROUTE','ON_SITE']

@app.patch('/api/staff/worker-pro/issues/{issue_id}/stage')
def wp_change_stage(issue_id: int, data: WorkerStageUpdate, request: Request,
                    staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    if staff.role != 'worker':
        raise HTTPException(403, 'Ish bosqichini faqat ijrochi xodim o‘zgartiradi')
    issue = wp_issue(issue_id, staff, db, write=True)
    if issue.status in CLOSED_STATUSES or issue.status == 'PENDING_REVIEW':
        raise HTTPException(409, 'Yakunlangan yoki tekshiruvdagi vazifani o‘zgartirib bo‘lmaydi')
    check_rate(request, f'wp_stage:{staff.id}', 40, 3600)
    meta = db.get(WorkerTaskMeta, issue.id)
    # v55: a worker cannot silently rewind a task that has already started.
    stages = {'ASSIGNED': 0, 'ON_ROUTE': 1, 'ON_SITE': 2}
    current_stage = meta.stage if meta else 'ASSIGNED'
    if stages[data.stage] < stages.get(current_stage, 0):
        raise HTTPException(409, 'Ish bosqichini orqaga qaytarib bo‘lmaydi')
    if meta is None:
        meta = WorkerTaskMeta(issue_id=issue.id)
        db.add(meta)
    meta.stage = data.stage
    # Reaching the location is the actual start of work; reuse the existing
    # issue workflow so residents and admins see the consistent IN_PROGRESS state.
    if data.stage == 'ON_SITE' and issue.status in {'NEW','REVIEWING','FORWARDED'}:
        issue.status = 'IN_PROGRESS'
        issue.updated_at = datetime.now(timezone.utc)
        db.add(IssueEvent(issue_id=issue.id,status='IN_PROGRESS',actor='worker',
                          message='Ijrochi manzilga yetib keldi, ish boshlandi'))
        queue_citizen_notification(db, issue, '🛠️ Xodim ishni boshladi', 'status')
    meta.changed_by = staff.id
    meta.changed_at = datetime.now(timezone.utc)
    db.add(StaffAction(staff_id=staff.id, issue_id=issue.id, action='STAGE', note=data.stage))
    db.commit()
    return wp_overview(issue, db)

class WorkerPlanUpdate(BaseModel):
    planned_on: date | None = None

@app.put('/api/staff/worker-pro/issues/{issue_id}/plan')
def wp_plan(issue_id: int, data: WorkerPlanUpdate, request: Request,
            staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    if staff.role != 'worker':
        raise HTTPException(403, 'Ish rejasini faqat ijrochi xodim belgilaydi')
    issue = wp_issue(issue_id, staff, db, write=True)
    if issue.status in CLOSED_STATUSES or issue.status == 'PENDING_REVIEW':
        raise HTTPException(409, 'Yakunlangan yoki tekshiruvdagi vazifaga reja belgilab bo‘lmaydi')
    local_today = tashkent_today()
    if data.planned_on and not (local_today-timedelta(days=1) <= data.planned_on <= local_today+timedelta(days=365)):
        raise HTTPException(422, 'Reja sanasi bugunga yaqin yoki keyingi bir yil ichida bo‘lishi kerak')
    check_rate(request, f'wp_plan:{staff.id}', 30, 3600)
    meta = db.get(WorkerTaskMeta, issue.id)
    if meta is None:
        meta = WorkerTaskMeta(issue_id=issue.id)
        db.add(meta)
    meta.planned_on = datetime.combine(data.planned_on, datetime.min.time()) if data.planned_on else None
    meta.changed_at = datetime.now(timezone.utc)
    meta.changed_by = staff.id
    db.add(StaffAction(staff_id=staff.id, issue_id=issue.id,
                       action='PLAN',note=data.planned_on.isoformat() if data.planned_on else 'cleared'))
    db.commit()
    return wp_overview(issue, db)

class WorkerHelpForm(BaseModel):
    kind: Literal['materials','people','technical','other']
    message: str = Field(min_length=10,max_length=600)

@app.post('/api/staff/worker-pro/issues/{issue_id}/help', status_code=201)
async def wp_request_help(issue_id: int, data: WorkerHelpForm, request: Request,
                          staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    if staff.role != 'worker':
        raise HTTPException(403, 'Yordam so‘rovini xodim yuboradi')
    issue = wp_issue(issue_id, staff, db, write=True)
    if issue.status in CLOSED_STATUSES or issue.status == 'PENDING_REVIEW':
        raise HTTPException(409, 'Yakunlangan yoki tekshiruvdagi vazifa')
    check_rate(request, f'wp_help:{staff.id}', 8, 3600)
    if db.scalar(select(WorkerHelp.id).where(WorkerHelp.issue_id == issue.id,
                WorkerHelp.staff_id == staff.id, WorkerHelp.status == 'OPEN')):
        raise HTTPException(409, 'Ochiq yordam so‘rovi allaqachon mavjud')
    db.add(WorkerHelp(issue_id=issue.id,staff_id=staff.id,kind=data.kind,message=data.message.strip()))
    db.add(StaffAction(staff_id=staff.id,issue_id=issue.id,action='HELP',note=data.message.strip()[:600]))
    queue_admin_alert(db, issue, f'🆘 Yordam so‘rovi: {issue.code}, {staff.username} — {data.message.strip()[:200]}')
    db.commit()
    return {'ok': True}


# v56 ADMIN ↔ WORKER sync: restricted operational feed and explicit review.
# BINO SIGNAL v110: completion evidence cycle guard.
# An admin return invalidates photos from the PREVIOUS review attempt.
def _v110_evidence_for_current_review(db: Session, issue_id: int) -> bool:
    """True if a private after-work photo exists since the last admin return.

    Supports both the legacy finish form (IssueProof) and Worker Pro photos.
    Timestamps can be naive on SQLite; normalize safely to UTC.
    """
    last_return = db.scalar(select(IssueEvent.created_at).where(
        IssueEvent.issue_id == issue_id,
        IssueEvent.actor == 'admin',
        IssueEvent.status == 'IN_PROGRESS',
    ).order_by(IssueEvent.id.desc()).limit(1))

    def utc(value):
        return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)

    def fresh(created_at):
        return created_at is not None and (last_return is None or utc(created_at) > utc(last_return))

    for p in db.scalars(select(IssueProof).where(IssueProof.issue_id == issue_id)):
        if fresh(p.created_at) and (PROOF_UPLOAD / Path(p.photo_name).name).is_file():
            return True
    for p in db.scalars(select(WorkerEvidence).where(
        WorkerEvidence.issue_id == issue_id, WorkerEvidence.phase == 'after')):
        if fresh(p.created_at) and (PROOF_UPLOAD / Path(p.filename).name).is_file():
            return True
    return False


@app.get('/api/staff/worker-pro/operations')
def wp_operations(staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    if staff.role != 'admin':
        raise HTTPException(403, 'Faqat administrator')
    pending = db.scalars(select(Issue).where(Issue.status == 'PENDING_REVIEW')
                         .order_by(Issue.updated_at.desc()).limit(60)).all()
    helps = db.scalars(select(WorkerHelp).where(WorkerHelp.status == 'OPEN')
                       .order_by(WorkerHelp.id.desc()).limit(60)).all()
    messages = db.scalars(select(WorkerChat).order_by(WorkerChat.id.desc()).limit(35)).all()
    issue_ids = {i.id for i in pending} | {h.issue_id for h in helps} | {m.issue_id for m in messages}
    lookup = {i.id:i for i in db.scalars(select(Issue).where(Issue.id.in_(issue_ids)))} if issue_ids else {}
    def worker_name(staff_id):
        person = db.get(Staff, staff_id)
        return (person.display_name or person.username) if person else 'Xodim'
    # v110: old photos must never enable approval of a newly resubmitted report.
    ready_for_approval = {item.id: _v110_evidence_for_current_review(db, item.id)
                          for item in pending}
    return {
        'generated_at': datetime.now(timezone.utc).isoformat(),
        'pending': [dict(issue_id=i.id, code=i.code, title=i.title, address=i.address,
                         has_proof=ready_for_approval[i.id],
                         assigned_to=i.assigned_to, updated_at=i.updated_at.isoformat()) for i in pending],
        'helps': [dict(id=h.id, issue_id=h.issue_id, code=lookup[h.issue_id].code if h.issue_id in lookup else '',
                       address=lookup[h.issue_id].address if h.issue_id in lookup else '',
                       worker=worker_name(h.staff_id), kind=h.kind, message=h.message,
                       created_at=h.created_at.isoformat()) for h in helps],
        'messages': [dict(id=m.id, issue_id=m.issue_id, code=lookup[m.issue_id].code if m.issue_id in lookup else '',
                          address=lookup[m.issue_id].address if m.issue_id in lookup else '',
                          sender=worker_name(m.sender_id), message=m.body,
                          created_at=m.created_at.isoformat()) for m in messages],
    }

class SelectedPhoto(BaseModel):
    photo_id: int = Field(gt=0)
    legacy: bool
    digest: str = Field(pattern=r'^[a-f0-9]{64}$')


def checked_proof_bytes(filename: str, digest: str) -> bytes:
    if not re.fullmatch(r'[0-9a-f]{32}\.jpg', filename):
        raise HTTPException(404, 'Rasm topilmadi')
    path = PROOF_UPLOAD / filename
    if path.is_symlink() or not path.is_file():
        raise HTTPException(404, 'Rasm topilmadi')
    with path.open('rb') as source:
        data = source.read(8_000_001)
    if len(data) > 8_000_000 or not hmac.compare_digest(hashlib.sha256(data).hexdigest(), digest):
        raise HTTPException(409, 'Rasm o‘zgargan')
    return data


def approve_owner_photo(db: Session, issue: Issue, admin: Staff, selected: SelectedPhoto) -> None:
    evidence = db.get(IssueProof if selected.legacy else WorkerEvidence, selected.photo_id)
    if not evidence or evidence.issue_id != issue.id or (not selected.legacy and evidence.phase != 'after'):
        raise HTTPException(422, 'Joriy ishning yakuniy rasmini tanlang')
    returned = db.scalar(select(func.max(IssueEvent.created_at)).where(
        IssueEvent.issue_id == issue.id, IssueEvent.actor == 'admin', IssueEvent.status == 'IN_PROGRESS'))
    if returned and as_utc(evidence.created_at) <= as_utc(returned):
        raise HTTPException(409, 'Oldingi hisobot rasmini ulashib bo‘lmaydi')
    filename = evidence.photo_name if selected.legacy else evidence.filename
    checked_proof_bytes(filename, selected.digest)
    db.add(OwnerPhotoApproval(issue_id=issue.id, admin_id=admin.id, filename=filename, digest=selected.digest))
    db.add(StaffAction(staff_id=admin.id, issue_id=issue.id, action='OWNER_PHOTO_APPROVE', note=selected.digest))


@app.get('/api/my/issues/{issue_id}/after-photo')
def owner_after_photo(issue_id: int, request: Request,
                      x_telegram_init_data: Annotated[str | None, Header()] = None,
                      db: Session = Depends(get_db)):
    identity = citizen_identity(request, x_telegram_init_data, db, required=False)
    if not identity:
        raise HTTPException(401, 'Kabinetga kiring')
    grant = db.scalar(select(OwnerPhotoApproval).join(Issue).where(
        Issue.id == issue_id, Issue.identity == identity, Issue.status == 'RESOLVED'))
    if not grant:
        raise HTTPException(404, 'Rasm topilmadi')
    return Response(checked_proof_bytes(grant.filename, grant.digest), media_type='image/jpeg',
                    headers={'Cache-Control': 'private, no-store'})


@app.delete('/api/staff/admin/issues/{issue_id}/after-photo')
def revoke_owner_photo(issue_id: int, staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    dispatch_admin(staff)
    grant = db.get(OwnerPhotoApproval, issue_id)
    if grant:
        db.add(StaffAction(staff_id=staff.id, issue_id=issue_id, action='OWNER_PHOTO_REVOKE', note=grant.digest))
        db.delete(grant)
        db.commit()
    return {'ok': True}


class WorkerReviewForm(BaseModel):
    owner_photo: SelectedPhoto | None = None
    decision: Literal['approve', 'return_to_work']
    note: str = Field(min_length=5, max_length=600)

@app.post('/api/staff/worker-pro/issues/{issue_id}/review')
def wp_review(issue_id: int, data: WorkerReviewForm, staff: Staff = Depends(current_staff),
              db: Session = Depends(get_db)):
    if staff.role != 'admin':
        raise HTTPException(403, 'Faqat administrator')
    issue = db.scalar(select(Issue).where(Issue.id == issue_id).with_for_update())
    if issue is None:
        raise HTTPException(404, 'Murojaat topilmadi')
    if issue.status != 'PENDING_REVIEW':
        raise HTTPException(409, 'Faqat tekshiruvdagi vazifani yakunlash mumkin')
    note = data.note.strip()
    if len(note) < 5:
        raise HTTPException(422, 'Izoh kamida 5 belgi')
    if data.decision == 'approve':
        # v110: proof must exist on disk and belong to the CURRENT review attempt.
        if not _v110_evidence_for_current_review(db, issue.id):
            raise HTTPException(409, 'Joriy hisobot uchun KEYIN fotosurati kerak')
        if data.owner_photo:
            approve_owner_photo(db, issue, staff, data.owner_photo)
        issue.status = 'RESOLVED'
    else:
        issue.status = 'IN_PROGRESS'
        meta = db.get(WorkerTaskMeta, issue.id)
        if meta:
            meta.stage = 'ON_SITE'
            meta.changed_at = datetime.now(timezone.utc)
    issue.resolution_note = note
    issue.updated_at = datetime.now(timezone.utc)
    db.add(IssueEvent(issue_id=issue.id, status=issue.status, actor='admin', message=note))
    db.add(StaffAction(staff_id=staff.id, issue_id=issue.id,
                       action='REVIEW', note=f'{data.decision}: {note}'[:1000]))
    recipients = set([issue.assigned_to]) if issue.assigned_to else set()
    recipients.update(db.scalars(select(BrigadeIssueMember.staff_id).where(
        BrigadeIssueMember.issue_id == issue.id)).all())
    for sid in recipients:
        member = db.get(Staff, sid)
        if member and member.is_active and member.role == 'worker':
            db.add(StaffNotification(staff_id=sid, issue_id=issue.id,
                text=f'📋 Admin tekshiruvi: {issue.code} — {issue.status}. {note[:160]}'))
    queue_citizen_notification(db, issue,
        '✅ Murojaatingiz hal qilindi' if issue.status == 'RESOLVED'
        else '🔄 Ish qo‘shimcha bajarish uchun qaytarildi', 'status')
    db.commit()
    return {'ok': True, 'issue_id': issue.id, 'status': issue.status}

@app.get('/api/staff/worker-pro/help-inbox')
def wp_help_inbox(staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    if staff.role != 'admin':
        raise HTTPException(403, 'Faqat administrator')
    rows = db.scalars(select(WorkerHelp).order_by(WorkerHelp.id.desc()).limit(80)).all()
    return [{'id':r.id,'issue_id':r.issue_id,'code':(db.get(Issue,r.issue_id).code if db.get(Issue,r.issue_id) else '—'),
             'worker':(db.get(Staff,r.staff_id).display_name or db.get(Staff,r.staff_id).username if db.get(Staff,r.staff_id) else 'Xodim'),
             'kind':r.kind,'message':r.message,'status':r.status,'created_at':r.created_at.isoformat()} for r in rows]

@app.post('/api/staff/worker-pro/help/{help_id}/ack')
def wp_ack_help(help_id: int, staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    if staff.role != 'admin':
        raise HTTPException(403, 'Faqat administrator')
    item = db.get(WorkerHelp, help_id)
    if not item:
        raise HTTPException(404)
    if item.status == 'ACKNOWLEDGED':
        return {'ok': True, 'already_acknowledged': True}
    item.status='ACKNOWLEDGED'
    item.acknowledged_by=staff.id
    issue = db.get(Issue, item.issue_id)
    if issue is not None:
        db.add(StaffNotification(staff_id=item.staff_id, issue_id=issue.id,
            text=f'✅ Yordam so‘rovingiz ko‘rib chiqildi: {issue.code}'))
        db.add(StaffAction(staff_id=staff.id, issue_id=issue.id,
            action='HELP_ACK', note=str(item.id)))
    db.commit()
    return {'ok':True}

class WorkerChatForm(BaseModel):
    message: str = Field(min_length=1,max_length=1200)

@app.post('/api/staff/worker-pro/issues/{issue_id}/chat', status_code=201)
def wp_chat(issue_id: int, data: WorkerChatForm, request: Request,
            staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    issue = wp_issue(issue_id, staff, db)
    if issue.status in CLOSED_STATUSES and staff.role != 'admin':
        raise HTTPException(409, 'Arxivdagi vazifada yozishma yopilgan')
    msg = data.message.strip()
    if not msg:
        raise HTTPException(422, 'Bo‘sh xabar yuborib bo‘lmaydi')
    check_rate(request, f'wp_chat:{staff.id}', 60, 3600)
    db.add(WorkerChat(issue_id=issue.id,sender_id=staff.id,body=msg))
    if staff.role == 'admin':
        participants = set()
        if issue.assigned_to:
            participants.add(issue.assigned_to)
        participants.update(db.scalars(select(BrigadeIssueMember.staff_id).where(
            BrigadeIssueMember.issue_id == issue.id)).all())
        for sid in participants:
            worker = db.get(Staff, sid)
            if worker and worker.role == 'worker' and worker.is_active:
                db.add(StaffNotification(staff_id=sid, issue_id=issue.id,
                    text=f'💬 Admin izohi: {issue.code} — {msg[:170]}'))
    db.commit()
    return {'ok':True}

@app.post('/api/staff/worker-pro/issues/{issue_id}/photo', status_code=201)
def wp_upload_photo(issue_id: int, request: Request, photo: UploadFile = File(...),
                    phase: Literal['before','after'] = Form(...),
                    staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    # Administrators can audit evidence; only assigned workers may create it.
    if staff.role != 'worker':
        raise HTTPException(403, 'Foto-hisobotni faqat ijrochi xodim yuklaydi')
    issue = wp_issue(issue_id, staff, db, write=True)
    if issue.status in CLOSED_STATUSES or issue.status == 'PENDING_REVIEW':
        raise HTTPException(409, 'Yakunlangan yoki tekshiruvdagi vazifaga rasm qo‘shib bo‘lmaydi')
    check_rate(request, f'wp_photo:{staff.id}', 20, 3600)
    count = db.scalar(select(func.count(WorkerEvidence.id)).where(
        WorkerEvidence.issue_id == issue.id, WorkerEvidence.phase == phase)) or 0
    if count >= 12:
        raise HTTPException(409, 'Bu bosqichda rasm chekloviga yetildi')
    filename = save_image(photo, PROOF_UPLOAD)
    if not filename:
        raise HTTPException(422, 'Rasm yuklanmadi')
    db.add(WorkerEvidence(issue_id=issue.id,staff_id=staff.id,phase=phase,filename=filename))
    db.add(StaffAction(staff_id=staff.id,issue_id=issue.id,action='PHOTO',note=phase))
    db.commit()
    return {'ok':True}

@app.get('/api/staff/worker-pro/photos/{photo_id}')
def wp_read_photo(photo_id: int, staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    record = db.get(WorkerEvidence, photo_id)
    if not record:
        raise HTTPException(404)
    wp_issue(record.issue_id, staff, db)
    filename = Path(record.filename).name
    path = PROOF_UPLOAD / filename
    if not path.is_file():
        raise HTTPException(404)
    return FileResponse(path, media_type='image/jpeg', headers={'Cache-Control':'no-store'})

@app.get('/api/staff/issues')
def staff_issues(
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=250, ge=1, le=250),
    issue_id: int | None = Query(None, ge=1),
    scope: Literal['all', 'current', 'history'] = Query(default='all'),
    staff: Staff = Depends(current_staff),
    db: Session = Depends(get_db),
):
    if staff.role not in ('admin', 'worker'):
        raise HTTPException(403, 'Ruxsat berilmagan xodim roli')
    query = select(Issue)
    if issue_id is not None:
        query = query.where(Issue.id == issue_id)

    if staff.role == 'worker':
        query = query.where(accessible_worker_issues(db, staff.id))

    if scope == 'current':
        query = query.where(Issue.status.not_in(CLOSED_STATUSES))
    elif scope == 'history':
        query = query.where(Issue.status.in_(CLOSED_STATUSES))

    query = query.order_by(
        Issue.created_at.desc(),
        Issue.id.desc()
    ).offset(offset).limit(limit)

    from .smart_features import SmartIssuePolicy
    rows = [staff_issue(i, db) for i in db.scalars(query)]
    approved = set(db.scalars(select(OwnerPhotoApproval.issue_id).where(
        OwnerPhotoApproval.issue_id.in_([row['id'] for row in rows])))) if staff.role == 'admin' else set()
    deadlines = dict(db.execute(select(SmartIssuePolicy.issue_id, SmartIssuePolicy.due_at).where(
        SmartIssuePolicy.issue_id.in_([row['id'] for row in rows]), SmartIssuePolicy.due_at.is_not(None))).all())
    for row in rows:
        if row['id'] in approved:
            row['has_after_photo'] = True
        if row['id'] in deadlines:
            row['due_at'] = as_utc(deadlines[row['id']]).isoformat()
    return rows

@app.get('/api/staff/members')
def staff_members(staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    if staff.role != 'admin':
        raise HTTPException(403, 'Faqat administrator uchun')
    return [{'id': s.id, 'name': s.display_name or s.username, 'username': s.username, 'role': s.role} for s in db.scalars(select(Staff).where(Staff.is_active.is_(True)))]




# BINO_PUBLIC_PHOTO_DRAFT_API_V3373

@app.get('/api/staff/issues/{issue_id}/public-photo-draft')
def get_public_photo_draft(
    issue_id: int,
    staff: Staff = Depends(current_staff),
    db: Session = Depends(get_db),
):
    """Admin-only preview of a proposed public photo."""

    if staff.role != 'admin':
        raise HTTPException(
            403,
            'Faqat administrator uchun',
        )

    issue = db.get(Issue, issue_id)

    if issue is None:
        raise HTTPException(
            404,
            'Murojaat topilmadi',
        )

    filename = issue.public_photo_draft_name

    if (
        not filename
        or not re.fullmatch(
            r'[0-9a-f]{32}\.jpg',
            filename,
        )
    ):
        raise HTTPException(
            404,
            'Surat loyihasi topilmadi',
        )

    draft_dir = DATA / 'public_photo_drafts'
    photo_path = draft_dir / filename

    if photo_path.is_symlink() or not photo_path.is_file():
        raise HTTPException(
            404,
            'Surat loyihasi topilmadi',
        )

    return FileResponse(
        photo_path,
        media_type='image/jpeg',
        headers={
            'Cache-Control': 'private, no-store',
            'X-Content-Type-Options': 'nosniff',
            'Referrer-Policy': 'no-referrer',
        },
    )


@app.post('/api/staff/issues/{issue_id}/public-photo-draft')
def upload_public_photo_draft(
    issue_id: int,
    photo: UploadFile = File(...),
    staff: Staff = Depends(current_staff),
    db: Session = Depends(get_db),
):
    """Store an admin-redacted photo as an unpublished draft."""

    if staff.role != 'admin':
        raise HTTPException(
            403,
            'Faqat administrator uchun',
        )

    issue = db.scalar(select(Issue).where(Issue.id == issue_id).with_for_update())

    if issue is None:
        raise HTTPException(
            404,
            'Murojaat topilmadi',
        )

    if issue.moderation_status == 'PUBLISHED':
        raise HTTPException(
            409,
            'Nashr qilingan suratni almashtirish '
            'uchun qayta tasdiqlash jarayoni kerak',
        )

    if issue.public_photo_name is not None:
        raise HTTPException(
            409,
            'Avvalgi tasdiqlangan suratni bekor qilish '
            'mexanizmi hali tayyor emas',
        )

    if not photo.filename:
        raise HTTPException(
            422,
            'Surat faylini tanlang',
        )

    draft_dir = DATA / 'public_photo_drafts'

    if not draft_dir.is_dir():
        raise HTTPException(
            503,
            'Surat loyihalari katalogi mavjud emas',
        )

    # Existing save_image() verifies the image, limits
    # upload size and pixels, and re-encodes it to JPEG.
    # It does NOT automatically hide visible personal data.
    filename = save_image(photo, draft_dir)

    if not filename:
        raise HTTPException(
            422,
            'Surat yuklanmadi',
        )

    new_path = draft_dir / filename

    try:
        os.chmod(new_path, 0o600)

        old_filename = issue.public_photo_draft_name

        issue.public_photo_draft_name = filename
        issue.updated_at = datetime.now(timezone.utc)

        db.add(
            StaffAction(
                staff_id=staff.id,
                issue_id=issue.id,
                action='PUBLIC_PHOTO_DRAFT_UPLOAD',
                note=(
                    'Administrator yangi ommaviy surat '
                    'loyihasini yukladi. Nashr qilinmagan.'
                ),
            )
        )

        db.commit()

    except Exception:
        db.rollback()
        new_path.unlink(missing_ok=True)
        raise

    # Delete the previous draft only after the new
    # database reference has been committed.
    if (
        old_filename
        and old_filename != filename
        and re.fullmatch(
            r'[0-9a-f]{32}\.jpg',
            old_filename,
        )
    ):
        old_path = draft_dir / old_filename

        try:
            old_path.unlink(missing_ok=True)
        except OSError:
            # A leftover private file is safer than
            # deleting the newly committed draft.
            pass

    return {
        'id': issue.id,
        'draft_uploaded': True,
        'draft_available': True,
        'approved': False,
        'published': False,
        'moderation_status': issue.moderation_status,
    }



# BINO_PUBLIC_PHOTO_APPROVAL_V3375

class PublicPhotoDecision(BaseModel):
    draft_sha256: str = Field(
        pattern=r'^[0-9a-f]{64}$'
    )
    privacy_reviewed: Literal[True]


class PublicPhotoReject(BaseModel):
    draft_sha256: str = Field(
        pattern=r'^[0-9a-f]{64}$'
    )


def _bino_checked_photo_draft(issue):
    """Return an existing private draft and its content hash."""

    filename = issue.public_photo_draft_name

    if (
        not filename
        or not re.fullmatch(
            r'[0-9a-f]{32}\.jpg',
            filename,
        )
    ):
        raise HTTPException(
            404,
            'Surat loyihasi topilmadi',
        )

    path = DATA / 'public_photo_drafts' / filename

    if (
        path.is_symlink()
        or not path.is_file()
        or path.stat().st_size <= 0
        or path.stat().st_size > 12 * 1024 * 1024
    ):
        raise HTTPException(
            404,
            'Surat loyihasi topilmadi',
        )

    content = path.read_bytes()
    digest = hashlib.sha256(content).hexdigest()

    return filename, path, content, digest


@app.get('/api/staff/issues/{issue_id}/public-photo-review')
def public_photo_review_status(
    issue_id: int,
    staff: Staff = Depends(current_staff),
    db: Session = Depends(get_db),
):
    if staff.role != 'admin':
        raise HTTPException(
            403,
            'Faqat administrator uchun',
        )

    issue = db.get(Issue, issue_id)

    if issue is None:
        raise HTTPException(
            404,
            'Murojaat topilmadi',
        )

    digest = None

    if issue.public_photo_draft_name:
        _, _, _, digest = _bino_checked_photo_draft(
            issue
        )

    return {
        'id': issue.id,
        'moderation_status': issue.moderation_status,
        'has_draft': digest is not None,
        'draft_sha256': digest,
        'has_approved_photo': bool(
            issue.public_photo_name
        ),
        'published': (
            issue.moderation_status == 'PUBLISHED'
        ),
    }


@app.post('/api/staff/issues/{issue_id}/public-photo/approve')
def approve_public_photo(
    issue_id: int,
    data: PublicPhotoDecision,
    staff: Staff = Depends(current_staff),
    db: Session = Depends(get_db),
):
    """Approve the exact draft reviewed by the administrator."""

    if staff.role != 'admin':
        raise HTTPException(
            403,
            'Faqat administrator uchun',
        )

    issue = db.scalar(
        select(Issue)
        .where(Issue.id == issue_id)
        .with_for_update()
    )

    if issue is None:
        raise HTTPException(
            404,
            'Murojaat topilmadi',
        )

    if issue.moderation_status not in (
        'PENDING',
        'HIDDEN',
    ):
        raise HTTPException(
            409,
            'Ushbu holatda suratni tasdiqlab bo‘lmaydi',
        )

    if issue.public_photo_name:
        raise HTTPException(
            409,
            'Avval mavjud surat tasdiqini bekor qiling',
        )

    # v134: mandatory human review of any citizen-uploaded original image.
    _bino_internal_ops_v134['require_approved_raw_photo'](db, issue)

    draft_name, draft_path, content, digest = (
        _bino_checked_photo_draft(issue)
    )

    if not hmac.compare_digest(
        digest,
        data.draft_sha256,
    ):
        raise HTTPException(
            409,
            'Surat loyihasi o‘zgargan. Qayta ko‘rib chiqing',
        )

    import tempfile as _bino_tempfile

    approved_dir = DATA / 'public_photos'

    if not approved_dir.is_dir():
        raise HTTPException(
            503,
            'Tasdiqlangan suratlar katalogi mavjud emas',
        )

    approved_name = secrets.token_hex(16) + '.jpg'
    approved_path = approved_dir / approved_name

    fd, temporary = _bino_tempfile.mkstemp(
        prefix='.approval_',
        suffix='.tmp',
        dir=str(approved_dir),
    )

    created_approved = False

    try:
        # Re-encode again without carrying image metadata.
        # This does not remove visible personal information.
        with Image.open(io.BytesIO(content), formats=('JPEG', 'PNG', 'WEBP', 'GIF', 'BMP')) as img:
            if (
                img.format != 'JPEG'
                or img.width * img.height > 25_000_000
            ):
                raise HTTPException(
                    400,
                    'Surat formati yoki o‘lchami noto‘g‘ri',
                )

            safe_image = img.convert('RGB')
            safe_image.thumbnail((1800, 1800))

            with os.fdopen(fd, 'wb') as output:
                fd = -1

                safe_image.save(
                    output,
                    format='JPEG',
                    quality=84,
                    optimize=True,
                )

                output.flush()
                os.fsync(output.fileno())

        os.chmod(temporary, 0o600)

        if approved_path.exists():
            raise HTTPException(
                409,
                'Fayl nomi to‘qnashuvi',
            )

        os.replace(temporary, approved_path)
        created_approved = True

        issue.public_photo_name = approved_name
        issue.public_photo_draft_name = None
        issue.updated_at = datetime.now(timezone.utc)

        db.add(
            StaffAction(
                staff_id=staff.id,
                issue_id=issue.id,
                action='PUBLIC_PHOTO_APPROVED',
                note=(
                    'Administrator surat nusxasini '
                    'maxfiylik tekshiruvidan keyin '
                    'tasdiqladi. Murojaat nashr qilinmagan.'
                ),
            )
        )

        db.commit()

    except Exception:
        db.rollback()

        if fd >= 0:
            os.close(fd)

        if os.path.exists(temporary):
            os.unlink(temporary)

        if created_approved:
            approved_path.unlink(missing_ok=True)

        raise

    # Remove the superseded private draft only after commit.
    try:
        draft_path.unlink(missing_ok=True)
    except OSError:
        pass

    return {
        'id': issue_id,
        'approved': True,
        'published': False,
        'public_photo_ready': True,
    }


@app.post('/api/staff/issues/{issue_id}/public-photo/reject')
def reject_public_photo(
    issue_id: int,
    data: PublicPhotoReject,
    staff: Staff = Depends(current_staff),
    db: Session = Depends(get_db),
):
    if staff.role != 'admin':
        raise HTTPException(
            403,
            'Faqat administrator uchun',
        )

    issue = db.scalar(
        select(Issue)
        .where(Issue.id == issue_id)
        .with_for_update()
    )

    if issue is None:
        raise HTTPException(
            404,
            'Murojaat topilmadi',
        )

    if issue.moderation_status == 'PUBLISHED':
        raise HTTPException(
            409,
            'Nashrdagi murojaatni avval yashirish kerak',
        )

    _, draft_path, _, digest = (
        _bino_checked_photo_draft(issue)
    )

    if not hmac.compare_digest(
        digest,
        data.draft_sha256,
    ):
        raise HTTPException(
            409,
            'Surat loyihasi o‘zgargan',
        )

    issue.public_photo_draft_name = None
    issue.updated_at = datetime.now(timezone.utc)

    db.add(
        StaffAction(
            staff_id=staff.id,
            issue_id=issue.id,
            action='PUBLIC_PHOTO_REJECTED',
            note='Administrator surat loyihasini rad etdi',
        )
    )

    db.commit()

    try:
        draft_path.unlink(missing_ok=True)
    except OSError:
        pass

    return {
        'id': issue_id,
        'draft_rejected': True,
        'published': False,
    }


@app.post('/api/staff/issues/{issue_id}/public-photo/revoke')
def revoke_public_photo(
    issue_id: int,
    staff: Staff = Depends(current_staff),
    db: Session = Depends(get_db),
):
    """Revoke an approved photo before its public release."""

    if staff.role != 'admin':
        raise HTTPException(
            403,
            'Faqat administrator uchun',
        )

    issue = db.scalar(
        select(Issue)
        .where(Issue.id == issue_id)
        .with_for_update()
    )

    if issue is None:
        raise HTTPException(
            404,
            'Murojaat topilmadi',
        )

    if issue.moderation_status == 'PUBLISHED':
        raise HTTPException(
            409,
            'Nashrdagi suratni bu endpoint orqali '
            'bekor qilib bo‘lmaydi',
        )

    filename = issue.public_photo_name

    if not filename:
        raise HTTPException(
            404,
            'Tasdiqlangan surat topilmadi',
        )

    if not re.fullmatch(
        r'[0-9a-f]{32}\.jpg',
        filename,
    ):
        raise HTTPException(
            409,
            'Saqlangan surat nomi noto‘g‘ri',
        )

    approved_path = DATA / 'public_photos' / filename

    issue.public_photo_name = None
    issue.updated_at = datetime.now(timezone.utc)

    db.add(
        StaffAction(
            staff_id=staff.id,
            issue_id=issue.id,
            action='PUBLIC_PHOTO_REVOKED',
            note='Administrator surat tasdiqini bekor qildi',
        )
    )

    db.commit()

    try:
        if not approved_path.is_symlink():
            approved_path.unlink(missing_ok=True)
    except OSError:
        pass

    return {
        'id': issue_id,
        'approval_revoked': True,
        'published': False,
    }


# BINO_PUBLIC_DRAFT_API_V3365

class PublicDraftRequest(BaseModel):
    title: str = Field(min_length=5, max_length=150)
    description: str = Field(min_length=10, max_length=1200)
    area: str = Field(min_length=3, max_length=160)

    @field_validator(
        'title',
        'description',
        'area',
        mode='before',
    )
    @classmethod
    def clean_public_text(cls, value):
        if isinstance(value, str):
            return value.strip()
        return value


# BINO_PUBLIC_TEXT_REVIEW_API_V3

def _bino_public_text_digest(issue) -> str | None:
    """Stable digest for the *exact* trio of admin-prepared text fields."""
    title = (issue.public_title or '').strip()
    description = (issue.public_description or '').strip()
    area = (issue.public_area or '').strip()
    if not (5 <= len(title) <= 150 and 10 <= len(description) <= 1200
            and 3 <= len(area) <= 160):
        return None
    payload = json.dumps([title, description, area], ensure_ascii=False,
                         separators=(',', ':'))
    return hashlib.sha256(payload.encode('utf-8')).hexdigest()


class PublicTextApprovalRequest(BaseModel):
    draft_sha256: str = Field(pattern=r'^[0-9a-f]{64}$')
    privacy_reviewed: Literal[True]


def public_draft_response(issue):
    return {
        'id': issue.id,
        'moderation_status': issue.moderation_status,
        'public_title': issue.public_title,
        'public_description': issue.public_description,
        'public_area': issue.public_area,
        'draft_sha256': _bino_public_text_digest(issue),
        'text_approved': bool(_bino_public_text_digest(issue) and
                              issue.public_text_approved_hash == _bino_public_text_digest(issue)),
    }


@app.get('/api/staff/issues/{issue_id}/public-draft')
def get_public_draft(
    issue_id: int,
    staff: Staff = Depends(current_staff),
    db: Session = Depends(get_db),
):
    if staff.role != 'admin':
        raise HTTPException(
            403,
            'Faqat administrator uchun',
        )

    issue = db.get(Issue, issue_id)

    if issue is None:
        raise HTTPException(
            404,
            'Murojaat topilmadi',
        )

    return public_draft_response(issue)


@app.patch('/api/staff/issues/{issue_id}/public-draft')
def update_public_draft(
    issue_id: int,
    data: PublicDraftRequest,
    staff: Staff = Depends(current_staff),
    db: Session = Depends(get_db),
):
    if staff.role != 'admin':
        raise HTTPException(
            403,
            'Faqat administrator uchun',
        )

    issue = db.scalar(
        select(Issue).where(Issue.id == issue_id).with_for_update()
    )

    if issue is None:
        raise HTTPException(
            404,
            'Murojaat topilmadi',
        )

    # Published content must not be changed without
    # a future re-approval workflow.
    if issue.moderation_status == 'PUBLISHED':
        raise HTTPException(
            409,
            'Nashr qilingan murojaatni '
            'qayta tasdiqlash mexanizmi hali tayyor emas',
        )

    unchanged = (
        issue.public_title == data.title
        and issue.public_description == data.description
        and issue.public_area == data.area
    )

    if unchanged:
        return public_draft_response(issue)

    issue.public_title = data.title
    issue.public_description = data.description
    issue.public_area = data.area
    # Any edit invalidates the previous content approval.
    issue.public_text_approved_hash = None

    issue.updated_at = datetime.now(timezone.utc)

    # Never put the citizen's text or address in audit notes.
    db.add(
        StaffAction(
            staff_id=staff.id,
            issue_id=issue.id,
            action='PUBLIC_DRAFT_UPDATE',
            note=(
                'Public title, description and area '
                'edited; content omitted from audit log'
            ),
        )
    )

    db.commit()
    db.refresh(issue)

    return public_draft_response(issue)


# BINO_PUBLIC_TEXT_APPROVAL_ENDPOINTS_V3
@app.post('/api/staff/issues/{issue_id}/public-draft/approve')
def approve_public_text(
    issue_id: int,
    data: PublicTextApprovalRequest,
    staff: Staff = Depends(current_staff),
    db: Session = Depends(get_db),
):
    if staff.role != 'admin':
        raise HTTPException(403, 'Faqat administrator uchun')
    issue = db.scalar(select(Issue).where(Issue.id == issue_id).with_for_update())
    if issue is None:
        raise HTTPException(404, 'Murojaat topilmadi')
    if issue.moderation_status == 'PUBLISHED':
        raise HTTPException(409, 'Nashrdagi matnni tasdiqlash bloklangan')

    digest = _bino_public_text_digest(issue)
    if digest is None:
        raise HTTPException(409, 'Ommaviy matnlar to‘liq to‘ldirilmagan')
    if not hmac.compare_digest(digest, data.draft_sha256):
        raise HTTPException(409, 'Ommaviy matn o‘zgargan. Qayta tekshiring')
    if issue.public_text_approved_hash == digest:
        return public_draft_response(issue)

    issue.public_text_approved_hash = digest
    issue.updated_at = datetime.now(timezone.utc)
    db.add(StaffAction(
        staff_id=staff.id,
        issue_id=issue.id,
        action='PUBLIC_TEXT_APPROVED',
        note='Ommaviy matnning aniq versiyasi admin tomonidan tekshirildi; matn auditga yozilmadi',
    ))
    db.commit()
    db.refresh(issue)
    return public_draft_response(issue)


@app.post('/api/staff/issues/{issue_id}/public-draft/revoke')
def revoke_public_text_approval(
    issue_id: int,
    staff: Staff = Depends(current_staff),
    db: Session = Depends(get_db),
):
    if staff.role != 'admin':
        raise HTTPException(403, 'Faqat administrator uchun')
    issue = db.scalar(select(Issue).where(Issue.id == issue_id).with_for_update())
    if issue is None:
        raise HTTPException(404, 'Murojaat topilmadi')
    if issue.moderation_status == 'PUBLISHED':
        raise HTTPException(409, 'Nashrdagi matnni bekor qilish bloklangan')
    if issue.public_text_approved_hash is None:
        return public_draft_response(issue)
    issue.public_text_approved_hash = None
    issue.updated_at = datetime.now(timezone.utc)
    db.add(StaffAction(
        staff_id=staff.id,
        issue_id=issue.id,
        action='PUBLIC_TEXT_APPROVAL_REVOKED',
        note='Ommaviy matn tasdiqi bekor qilindi; matn auditga yozilmadi',
    ))
    db.commit()
    db.refresh(issue)
    return public_draft_response(issue)


def _publication_safety_state(issue) -> dict:
    """Identical checks in preflight and write path; no hidden bypass."""
    digest = _bino_public_text_digest(issue)
    approved_text = bool(
        digest and issue.public_text_approved_hash
        and hmac.compare_digest(issue.public_text_approved_hash, digest)
    )
    approved_name = issue.public_photo_name or ''
    public_path = DATA / 'public_photos' / approved_name
    approved_photo = bool(
        re.fullmatch(r'[0-9a-f]{32}\.jpg', approved_name)
        and not public_path.is_symlink()
        and public_path.is_file()
    )
    original_photo = bool(issue.photo_name)
    blockers = []
    if not approved_text:
        blockers.append('Ommaviy matnning aynan shu versiyasi tasdiqlanmagan')
    if approved_name and not approved_photo:
        blockers.append('Tasdiqlangan surat fayli yaroqsiz yoki topilmadi')
    if original_photo and not approved_photo:
        blockers.append('Original surat mavjud: uning ommaviy xavfsiz nusxasi tasdiqlanmagan')
    if issue.moderation_status == 'HIDDEN':
        blockers.append('Yashirilgan murojaatni avval PENDING holatiga o‘tkazing')
    if not public_issue_publication_enabled():
        blockers.append('Ommaviy nashr server konfiguratsiyasida o‘chirilgan')
    return {
        'id': issue.id,
        'publication_locked': not public_issue_publication_enabled(),
        'moderation_status': issue.moderation_status,
        'text_fields_complete': digest is not None,
        'text_approved': approved_text,
        'original_photo_exists': original_photo,
        'approved_public_photo_exists': approved_photo,
        'photo_will_be_omitted': original_photo and not approved_photo,
        'requires_manual_privacy_review': True,
        'blockers': blockers,
        'ready_for_publication': not blockers,
    }


@app.get('/api/staff/issues/{issue_id}/publication-preflight')
def publication_preflight(
    issue_id: int,
    staff: Staff = Depends(current_staff),
    db: Session = Depends(get_db),
):
    """Read-only preflight. Final PATCH separately requires admin privacy confirmation."""
    if staff.role != 'admin':
        raise HTTPException(403, 'Faqat administrator uchun')
    issue = db.get(Issue, issue_id)
    if issue is None:
        raise HTTPException(404, 'Murojaat topilmadi')
    return _publication_safety_state(issue)


# BINO_MODERATION_API_V1
class ModerateIssueRequest(BaseModel):
    status: Literal['PENDING', 'PUBLISHED', 'HIDDEN']
    reason: str = Field(default='', max_length=300)
    privacy_reviewed: bool = False


@app.patch('/api/staff/issues/{issue_id}/moderation')
def moderate_issue(
    issue_id: int,
    data: ModerateIssueRequest,
    staff: Staff = Depends(current_staff),
    db: Session = Depends(get_db),
):
    if staff.role != 'admin':
        raise HTTPException(403, 'Faqat administrator uchun')

    issue = db.scalar(select(Issue).where(Issue.id == issue_id).with_for_update())
    if issue is None:
        raise HTTPException(404, 'Murojaat topilmadi')

    # Fail closed by default. Only explicit, manual, admin-approved staging
    # publications are possible, and only when the exact public draft is approved.
    if data.status == 'PUBLISHED':
        safety = _publication_safety_state(issue)
        if not safety['ready_for_publication']:
            raise HTTPException(409, '; '.join(safety['blockers']))
        if data.privacy_reviewed is not True:
            raise HTTPException(409, 'Administrator ommaviy matn va suratning maxfiyligini tasdiqlashi kerak')

    previous = issue.moderation_status

    if previous == data.status:
        return staff_issue(issue, db)

    issue.moderation_status = data.status
    issue.updated_at = datetime.now(timezone.utc)

    db.add(StaffAction(
        staff_id=staff.id,
        issue_id=issue.id,
        action='MODERATION',
        note=(
            previous + ' -> ' + data.status +
            ('; public privacy reviewed' if data.status == 'PUBLISHED'
             else (': ' + data.reason.strip() if data.reason.strip() else ''))
        )[:1000],
    ))

    db.commit()
    db.refresh(issue)

    return staff_issue(issue, db)



# BINO_PRIVATE_STAFF_PHOTO_V1
@app.get('/api/staff/issues/{issue_id}/photo')
def private_staff_issue_photo(
    issue_id: int,
    staff: Staff = Depends(current_staff),
    db: Session = Depends(get_db),
):
    """Private citizen photo for administrators and assigned workers."""

    if staff.role not in ('admin', 'worker'):
        raise HTTPException(403, 'Ruxsat yo‘q')

    issue = db.get(Issue, issue_id)

    if issue is None:
        raise HTTPException(404, 'Rasm topilmadi')

    if staff.role == 'worker':
        allowed = (
            issue.assigned_to == staff.id
            or brigade_member_access(issue.id, staff.id, db)
        )

        if not allowed:
            # Do not reveal whether another worker's issue exists.
            raise HTTPException(404, 'Rasm topilmadi')

    filename = issue.photo_name

    if not filename or not re.fullmatch(
        r'[0-9a-f]{32}\.jpg', filename
    ):
        raise HTTPException(404, 'Rasm topilmadi')

    path = UPLOAD / filename

    if not path.is_file():
        raise HTTPException(404, 'Rasm topilmadi')

    return FileResponse(
        path,
        media_type='image/jpeg',
        headers={
            'Cache-Control': 'private, no-store',
            'X-Content-Type-Options': 'nosniff',
        },
    )


class ChangeIssue(BaseModel):
    status: Literal['NEW', 'REVIEWING', 'FORWARDED', 'IN_PROGRESS', 'PENDING_REVIEW', 'RESOLVED', 'REJECTED'] | None = None
    assigned_to: int | None = None
    note: str = Field(default='', max_length=1000)

@app.patch('/api/staff/issues/{issue_id}')
async def update_issue(issue_id: int, patch: ChangeIssue, staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    issue = db.get(Issue, issue_id)
    if not issue:
        raise HTTPException(404, 'Murojaat topilmadi')
    if staff.role == 'worker':
        if not worker_can_manage(issue, staff.id, db):
            raise HTTPException(403, 'Bu vazifani faqat brigada rahbari boshqara oladi')
        if patch.assigned_to is not None or patch.status not in ('IN_PROGRESS', 'PENDING_REVIEW'):
            raise HTTPException(403, 'Xodim faqat ishni boshlashi va tekshiruvga yuborishi mumkin')
        if issue.status in CLOSED_STATUSES or issue.status == 'PENDING_REVIEW':
            raise HTTPException(409, 'Bu vazifa hozir o‘zgartirib bo‘lmaydigan holatda')
        if patch.status == 'PENDING_REVIEW' and (issue.status != 'IN_PROGRESS' or not patch.note.strip()):
            raise HTTPException(409, 'Avval ishni boshlang va bajarilgan ish haqida izoh yozing')
        if patch.status == 'PENDING_REVIEW' and not _v110_evidence_for_current_review(db, issue.id):
            raise HTTPException(409, 'Tekshiruvga yuborish uchun KEYIN fotosurati kerak')
    elif staff.role != 'admin':
        raise HTTPException(403)
    if staff.role == 'admin' and patch.status in {'RESOLVED', 'PENDING_REVIEW'}:
        raise HTTPException(
            409,
            'Ishni yakunlash faqat Ijro nazorati orqali amalga oshiriladi'
        )
    # v110: archived issues cannot be silently reopened by the legacy editor.
    if issue.status in CLOSED_STATUSES and (patch.status is not None or patch.assigned_to is not None):
        raise HTTPException(409, 'Yopilgan murojaat holatini bu oynadan o‘zgartirib bo‘lmaydi')
    previous_assignee = issue.assigned_to
    previous_status = issue.status
    if patch.assigned_to is not None:
        if db.get(BrigadeIssue, issue.id):
            raise HTTPException(409, 'Brigadaga biriktirilgan vazifaning ijrochisini alohida almashtirib bo‘lmaydi')
        if issue.status in CLOSED_STATUSES | {'PENDING_REVIEW'}:
            raise HTTPException(409, 'Yopilgan yoki tekshiruvdagi ishni yangi ijrochiga berib bo‘lmaydi')
        target = db.get(Staff, patch.assigned_to)
        if not target or target.role != 'worker' or not target.is_active:
            raise HTTPException(422, 'Ijrochi topilmadi')
        # Legacy Admin panel MUST respect the same specialty, zone, shift and
        # capacity rules as /dispatch/assign. There is no bypass in the UI/API.
        if patch.assigned_to != issue.assigned_to:
            profile = db.get(StaffDispatchProfile, target.id)
            if not dispatch_eligibility(dispatch_info(target, profile, dispatch_workloads(db)), issue):
                raise HTTPException(409, 'Mos mutaxassis emas yoki xodim band. Taqsimlash markazida yo‘nalish, hudud va navbatchilikni tekshiring')
        issue.assigned_to = target.id
        if patch.status is None and issue.status in {'NEW', 'REVIEWING'}:
            issue.status = 'FORWARDED'
    if patch.status in {'FORWARDED', 'IN_PROGRESS', 'PENDING_REVIEW'} and issue.assigned_to is None:
        raise HTTPException(409, 'Bu bosqich uchun mas’ul xodim kerak. Mos mutaxassis bo‘lmasa REVIEWING holatida qoldiring')
    if patch.status is not None:
        issue.status = patch.status
    if patch.note.strip():
        issue.resolution_note = patch.note.strip()
    issue.updated_at = datetime.now(timezone.utc)
    if patch.status is not None or patch.note.strip() or patch.assigned_to is not None:
        db.add(IssueEvent(issue_id=issue.id, status=issue.status,
                          actor=staff.role, message=patch.note.strip()))
    if staff.role == 'worker' and (patch.status is not None or patch.note.strip()):
        db.add(StaffAction(staff_id=staff.id, issue_id=issue.id,
                           action='STATUS', note=(patch.note.strip() or issue.status)[:1000]))
    if patch.assigned_to is not None and patch.assigned_to != previous_assignee:
        queue_staff_notification(db, issue, [patch.assigned_to])
        queue_citizen_notification(db, issue, '👷 Murojaatingiz mas’ul ijrochiga biriktirildi', 'assigned')
    elif patch.status is not None:
        caption = ('✅ Muammo hal qilindi! Sayt → Mening murojaatlarim bo‘limida ishni 1–5 ⭐ bilan baholang.'
                   if patch.status == 'RESOLVED' else '🔄 Murojaat holati yangilandi: '+patch.status)
        queue_citizen_notification(db, issue, caption)
    if issue.status == 'PENDING_REVIEW':
        queue_admin_alert(db, issue, f'🔄 {issue.code}: {issue.status} ({staff.username})')
    if staff.role == 'admin' and (previous_status != issue.status or
                                   previous_assignee != issue.assigned_to or patch.note.strip()):
        _audit_v135_admin(db, staff, 'ISSUE_ADMIN_EDIT', 'issue', issue.id,
                          {'previous_status': previous_status, 'status': issue.status,
                           'previous_assignee': previous_assignee,
                           'assigned_to': issue.assigned_to,
                           'note_changed': bool(patch.note.strip())})
    db.commit()
    return staff_issue(issue, db)

class WorkProgress(BaseModel):
    message: str = Field(min_length=10, max_length=600)

    @field_validator('message')
    @classmethod
    def clean_message(cls, value: str):
        value = value.strip()
        if len(value) < 10:
            raise ValueError('Yangilik matni kamida 10 belgi bo‘lishi kerak')
        return value


@app.post('/api/staff/issues/{issue_id}/progress', status_code=201)
def post_work_progress(issue_id: int, data: WorkProgress, request: Request,
                       staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    """Assigned worker or brigade LEADER publishes a factual work update.

    Must be in progress; does not change task status, does not submit a proof,
    and cannot impersonate another worker or access other issues.
    """
    if staff.role == 'worker':
        issue = db.get(Issue, issue_id)
        if not issue:
            raise HTTPException(404, 'Murojaat topilmadi')
        if not worker_can_manage(issue, staff.id, db):
            raise HTTPException(403, 'Boshqa xodimning vazifasiga yangilik yozib bo‘lmaydi')
    elif staff.role == 'admin':
        issue = db.get(Issue, issue_id)
        if not issue:
            raise HTTPException(404, 'Murojaat topilmadi')
    else:
        raise HTTPException(403, 'Ruxsat yo‘q')
    if issue.status != 'IN_PROGRESS':
        raise HTTPException(409, 'Yangilik faqat ish jarayonida e’lon qilinadi')
    check_rate(request, f'issue_progress_{staff.id}', 30, 3600)
    issue.updated_at = datetime.now(timezone.utc)
    db.add(IssueEvent(issue_id=issue.id, status=issue.status,
                      actor='worker_update' if staff.role == 'worker' else 'admin_update', message=data.message))
    if staff.role == 'worker':
        db.add(StaffAction(staff_id=staff.id, issue_id=issue.id, action='PROGRESS', note=data.message[:1000]))
    queue_citizen_notification(db, issue, '📣 Ish jarayonida yangilik joylandi — kabinetda ko‘ring', 'progress')
    db.commit()
    return staff_issue(issue, db)


@app.post('/api/staff/issues/{issue_id}/finish')
async def finish_work(issue_id: int,
                      note: Annotated[str, Form(min_length=10, max_length=1000)],
                      photo: UploadFile | None = File(default=None),
                      staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    """Worker submits completion evidence; ONLY an admin may mark it resolved."""
    if staff.role != 'worker':
        raise HTTPException(403, 'Faqat vazifa ijrochisi hisobot yubora oladi')
    issue = db.get(Issue, issue_id)
    if not issue:
        raise HTTPException(404, 'Murojaat topilmadi')
    if not worker_can_manage(issue, staff.id, db):
        raise HTTPException(403, 'Hisobotni faqat brigada rahbari yuboradi')
    if issue.status != 'IN_PROGRESS':
        raise HTTPException(409, 'Hisobot uchun avval ishni boshlang')
    clean_note = note.strip()
    if len(clean_note) < 10:
        raise HTTPException(422, 'Bajarilgan ish haqida kamida 10 belgi yozing')
    # v110: do not trap work in pending review without a usable current-cycle photo.
    if (photo is None or not photo.filename) and not _v110_evidence_for_current_review(db, issue.id):
        raise HTTPException(422, 'Tekshiruvga yuborish uchun KEYIN fotosurati kerak')
    filename = save_image(photo, PROOF_UPLOAD)
    if filename is None and not _v110_evidence_for_current_review(db, issue.id):
        raise HTTPException(422, 'Tekshiruvga yuborish uchun KEYIN fotosurati kerak')
    issue.status = 'PENDING_REVIEW'
    issue.resolution_note = clean_note
    issue.updated_at = datetime.now(timezone.utc)
    if filename:
        db.add(IssueProof(issue_id=issue.id, staff_id=staff.id, photo_name=filename))
    db.add(IssueEvent(issue_id=issue.id, status='PENDING_REVIEW', actor='worker', message=clean_note))
    db.add(StaffAction(staff_id=staff.id, issue_id=issue.id, action='FINISH', note=clean_note[:1000]))
    queue_citizen_notification(db, issue, '🔎 Ish yakunlandi, administrator tekshiruvi kutilmoqda', 'review')
    queue_admin_alert(db, issue, f'📷 {issue.code}: ijrochi hisobot topshirdi, tekshiruv kutilmoqda ({staff.username})')
    try:
        db.commit()
    except Exception:
        db.rollback()
        if filename:
            (PROOF_UPLOAD / filename).unlink(missing_ok=True)
        raise
    return staff_issue(issue, db)

@app.get('/api/staff/proofs/{proof_id}')
def staff_proof(proof_id: int, staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    """Photo proof is restricted to the assigned worker or an administrator."""
    proof = db.get(IssueProof, proof_id)
    if not proof:
        raise HTTPException(404, 'Rasm topilmadi')
    issue = db.get(Issue, proof.issue_id)
    if issue is None:
        raise HTTPException(404, 'Murojaat topilmadi')
    if staff.role != 'admin' and (staff.role != 'worker' or not brigade_member_access(issue.id, staff.id, db) and issue.assigned_to != staff.id):
        raise HTTPException(403, 'Rasmni ko‘rishga ruxsat yo‘q')
    path = PROOF_UPLOAD / Path(proof.photo_name).name
    if not path.is_file():
        raise HTTPException(404, 'Rasm topilmadi')
    return FileResponse(path, media_type='image/jpeg', headers={'Cache-Control': 'private, no-store',
                                                                 'X-Content-Type-Options': 'nosniff'})

class BuildingIn(BaseModel):
    name: str = Field(min_length=1, max_length=140)
    street: str = Field(default='', max_length=180)
    number: str = Field(default='', max_length=45)
    lat: float | None = Field(default=None, ge=-90, le=90)
    lng: float | None = Field(default=None, ge=-180, le=180)

@app.post('/api/staff/buildings', status_code=201)
def add_building(item: BuildingIn, staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    if staff.role != 'admin':
        raise HTTPException(403, 'Faqat administrator uchun')
    if (item.lat is None) != (item.lng is None) or (item.lat is not None and not in_pilot_bounds(item.lat, item.lng)):
        raise HTTPException(422, 'Bino koordinatasi Zarafshon pilot hududida bo‘lishi kerak')
    b = Building(**item.model_dump())
    db.add(b)
    db.commit()
    db.refresh(b)
    return building_public(b)

@app.get('/api/staff/stats')
def stats(staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    query = select(Issue)
    if staff.role == 'worker':
        query = query.where(accessible_worker_issues(db, staff.id))
    items = list(db.scalars(query))
    return {
        'total': len(items), 'new': sum(i.status in ({'NEW', 'REVIEWING', 'FORWARDED'} if staff.role == 'worker' else {'NEW'}) for i in items),
        'in_progress': sum(i.status == 'IN_PROGRESS' for i in items),
        'done': sum(i.status == 'RESOLVED' for i in items),
        'priority_high': sum(priority(db.scalar(select(func.count(Vote.id)).where(Vote.issue_id == i.id)) or 0, i.category) == 'HIGH' for i in items),
    }

def csv_safe(value):
    text = str(value or '')
    # Excel/LibreOffice formula injection, including leading whitespace.
    if text.lstrip().startswith(('=', '+', '-', '@', '\t', '\r', '\n')):
        return "'" + text
    return text

@app.get('/api/staff/admin/analytics')
def admin_analytics(request: Request, days: int = Query(default=30, ge=7, le=90),
                    staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    """Overview based on current issue states; not historical SLA or payment stats."""
    if staff.role != 'admin':
        raise HTTPException(403, 'Faqat administrator uchun')
    check_rate(request, 'admin_analytics', 30, 60)
    if days not in (7, 30, 90):
        raise HTTPException(422, 'Davr faqat 7, 30 yoki 90 kun bo‘lishi mumkin')
    now = datetime.now(timezone.utc)
    since = datetime.combine(now.date() - timedelta(days=days - 1), datetime.min.time(), tzinfo=timezone.utc)
    since_naive = since.replace(tzinfo=None)  # SQLite returns timezone-naive UTC timestamps.
    issues = db.scalars(select(Issue).where(Issue.created_at >= since)
                        .order_by(Issue.id.desc()).limit(25000)).all()
    state_counts = {status: 0 for status in sorted(STATUS_SET)}
    category_counts: dict[str, int] = {}
    created_daily: dict[str, int] = {}
    closed_daily: dict[str, int] = {}
    durations: list[float] = []
    for issue in issues:
        state_counts[issue.status] = state_counts.get(issue.status, 0) + 1
        category_counts[issue.category] = category_counts.get(issue.category, 0) + 1
        created_day = issue.created_at.date().isoformat()
        created_daily[created_day] = created_daily.get(created_day, 0) + 1
        if issue.status == 'RESOLVED' and issue.updated_at:
            durations.append(max(0, (issue.updated_at - issue.created_at).total_seconds() / 3600))
        if issue.status in CLOSED_STATUSES and issue.updated_at and issue.updated_at >= since_naive:
            done_day = issue.updated_at.date().isoformat()
            closed_daily[done_day] = closed_daily.get(done_day, 0) + 1
    days_axis = [(since + timedelta(days=day)).date().isoformat() for day in range(days)]
    worker_rows = db.execute(select(Staff.id, Staff.display_name, Staff.username, Staff.is_active).where(
        Staff.role == 'worker').order_by(Staff.id)).all()
    worker_totals = {w[0]: {'id': w[0], 'name': w[1] or w[2], 'active': bool(w[3]),
                            'assigned': 0, 'resolved': 0, 'in_progress': 0} for w in worker_rows}
    all_assigned = db.execute(select(Issue.id, Issue.assigned_to, Issue.status).where(
        Issue.created_at >= since, Issue.assigned_to.is_not(None))).all()
    seen: set[tuple[int,int]] = set()
    def count_worker(issue_id: int, worker_id: int, status: str):
        pair = (issue_id, worker_id)
        if worker_id not in worker_totals or pair in seen:
            return
        seen.add(pair)
        row = worker_totals[worker_id]
        row['assigned'] += 1
        row['resolved'] += int(status == 'RESOLVED')
        row['in_progress'] += int(status in ('IN_PROGRESS', 'PENDING_REVIEW'))
    for issue_id, worker_id, status in all_assigned:
        count_worker(issue_id, worker_id, status)
    brigade_rows = db.execute(select(BrigadeIssueMember.issue_id, BrigadeIssueMember.staff_id, Issue.status)
        .join(Issue, Issue.id == BrigadeIssueMember.issue_id).where(Issue.created_at >= since)).all()
    for issue_id, worker_id, status in brigade_rows:
        count_worker(issue_id, worker_id, status)
    return {
        'days': days, 'total': len(issues), 'status': state_counts,
        'resolved': state_counts['RESOLVED'], 'rejected': state_counts['REJECTED'],
        'open': sum(v for key, v in state_counts.items() if key not in CLOSED_STATUSES),
        'mean_resolution_hours': round(sum(durations) / len(durations), 1) if durations else None,
        'categories': [{'id': k, 'count': v} for k, v in sorted(category_counts.items(), key=lambda x: -x[1])],
        'series': [{'date': day, 'created': created_daily.get(day, 0),
                    'closed': closed_daily.get(day, 0)} for day in days_axis],
        'workers': sorted(worker_totals.values(), key=lambda x: (-x['resolved'], -x['assigned'], x['name']))[:100],
        'sample_limited': len(issues) >= 25000,
        'metric_note': 'Yakunlanganlar hozirgi holat va oxirgi yangilangan vaqt asosida hisoblangan.'
    }



# v41 — GOLD COMMAND CENTER. All new endpoints enforce server-side admin roles.
def _admin_command_access(staff: Staff):
    if staff.role != 'admin':
        raise HTTPException(403, 'Faqat administrator uchun')


def _command_issue_summary(issue: Issue, votes: int = 0) -> dict:
    """Only operational metadata: do not return reporters' phone, identity, or secrets."""
    return {'id': issue.id, 'code': issue.code, 'title': issue.title,
            'category': issue.category, 'address': issue.address,
            'status': issue.status, 'votes': votes, 'assigned_to': issue.assigned_to,
            'lat': issue.lat, 'lng': issue.lng,
            'created_at': issue.created_at.isoformat() if issue.created_at else None,
            'updated_at': issue.updated_at.isoformat() if issue.updated_at else None}


def dashboard_conditions(now: datetime, hours: int) -> dict:
    from .smart_features import SmartIssuePolicy
    local = timezone(timedelta(hours=5))
    start = now.astimezone(local).replace(hour=0, minute=0, second=0, microsecond=0)
    active = Issue.status.not_in(CLOSED_STATUSES)
    return {
        'total': (), 'open': (active,), 'today': (Issue.created_at >= start, Issue.created_at <= now),
        'unassigned': (active, Issue.assigned_to.is_(None)),
        'in_progress': (Issue.status == 'IN_PROGRESS',),
        'resolved': (Issue.status == 'RESOLVED',), 'rejected': (Issue.status == 'REJECTED',),
        'aging': (active, Issue.created_at < now - timedelta(hours=hours)),
        'overdue': (active, Issue.id.in_(select(SmartIssuePolicy.issue_id).where(SmartIssuePolicy.due_at <= now))),
        'rated': (Issue.id.in_(select(IssueFeedback.issue_id)),),
    }


@app.get('/api/staff/admin/queue')
def admin_queue(request: Request, kind: str = Query(max_length=20),
                page: int = Query(1, ge=1, le=10000), warning_hours: int = Query(48, ge=12, le=168),
                staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    _admin_command_access(staff)
    check_rate(request, 'admin_queue', 90, 60)
    filters = dashboard_conditions(datetime.now(timezone.utc), warning_hours)
    if kind not in filters:
        raise HTTPException(422, 'Noma’lum filtr')
    rows = db.execute(select(Issue.id, Issue.code, Issue.title, Issue.status, Issue.created_at)
                      .where(*filters[kind]).order_by(Issue.created_at.desc(), Issue.id.desc())
                      .offset((page-1)*25).limit(26)).mappings().all()
    return {'items': [dict(row) for row in rows[:25]], 'has_more': len(rows) > 25}


@app.get('/api/staff/admin/command-center')
def admin_command_center(request: Request, warning_hours: int = Query(default=48, ge=12, le=168),
                         staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    _admin_command_access(staff)
    check_rate(request, 'admin_command_center', 30, 60)
    now = datetime.now(timezone.utc)
    today_start = now.astimezone(timezone(timedelta(hours=5))).replace(hour=0, minute=0, second=0, microsecond=0)
    citizens, joined = db.execute(select(
        func.count(SmsCitizen.id),
        func.count(SmsCitizen.id).filter(SmsCitizen.created_at.between(today_start, now)),
    )).one()
    rating = db.scalar(select(func.avg(IssueFeedback.stars)))
    # Use the same predicates for cards and drill-down lists in one aggregate query.
    conditions = dashboard_conditions(now, warning_hours)
    counts = db.execute(select(*(
        func.count(Issue.id).filter(*predicate).label(key)
        for key, predicate in conditions.items() if key != 'rated'
    ))).mappings().one()
    active = Issue.status.not_in(CLOSED_STATUSES)
    vote_counts = (select(Vote.issue_id.label('issue_id'), func.count(Vote.id).label('n'))
                   .group_by(Vote.issue_id).subquery())
    high_priority = (db.scalar(select(func.count(Issue.id)).outerjoin(
        vote_counts, vote_counts.c.issue_id == Issue.id).where(active, vote_counts.c.n >= 10)) or 0)
    age_query = (select(Issue).where(*conditions['aging'])
                 .order_by(Issue.created_at.asc(), Issue.id.asc()).limit(12))
    recent = db.scalars(select(Issue).order_by(Issue.created_at.desc(), Issue.id.desc()).limit(10)).all()
    ageing = db.scalars(age_query).all()
    all_ids = [i.id for i in recent + ageing]
    vote_by_id = dict(db.execute(select(Vote.issue_id, func.count(Vote.id)).where(
        Vote.issue_id.in_(all_ids)).group_by(Vote.issue_id)).all()) if all_ids else {}
    staff_active = db.scalar(select(func.count(Staff.id)).where(
        Staff.role == 'worker', Staff.is_active.is_(True))) or 0
    review_count = db.scalar(select(func.count(StaffDirectoryProfile.staff_id)).where(
        StaffDirectoryProfile.status == 'PENDING')) or 0
    return {
        'generated_at': now.isoformat(), 'warning_hours': warning_hours,
        'metrics': {**counts,
                    'high_priority': high_priority,
                    'citizens': citizens, 'joined_today': joined,
                    'rating': round(float(rating), 2) if rating is not None else None,
                    'workers': staff_active, 'profile_reviews': review_count},
        'aging_items': [_command_issue_summary(i, vote_by_id.get(i.id, 0)) for i in ageing],
        'recent_items': [_command_issue_summary(i, vote_by_id.get(i.id, 0)) for i in recent],
        'age_notice': 'Ogohlantirish murojaat ochilgan vaqtdan hisoblanadi; rasmiy bajarish muddati emas.'
    }


@app.get('/api/staff/admin/city-map')
def admin_city_map(request: Request, status: str = Query(default='all', max_length=25),
                   category: str = Query(default='all', max_length=40),
                   search: str = Query(default='', max_length=80),
                   page: int = Query(default=1, ge=1, le=5000),
                   per_page: int = Query(default=250, ge=1, le=500),
                   staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    """All matching reports are in the list; only verified-in-pilot coordinates get pins.

    BBOX is an *approximate pilot rectangle*, NOT an administrative city boundary.
    Never invent a pin for a report with an address but no reliable coordinates.
    """
    _admin_command_access(staff)
    check_rate(request, 'admin_city_map', 40, 60)
    if status != 'all' and status not in STATUS_SET:
        raise HTTPException(422, 'Holat mavjud emas')
    if category != 'all' and category not in CATEGORY_IDS:
        raise HTTPException(422, 'Kategoriya mavjud emas')
    filters = []
    if status != 'all':
        filters.append(Issue.status == status)
    if category != 'all':
        filters.append(Issue.category == category)
    q = search.strip()
    if q:
        # Treat % and _ literally when users search addresses or report codes.
        escaped = q.replace('\\', '\\\\').replace('%', '\\%').replace('_', '\\_')
        pattern = f'%{escaped}%'
        filters.append(or_(Issue.address.ilike(pattern, escape='\\'),
                           Issue.title.ilike(pattern, escape='\\'),
                           Issue.code.ilike(pattern, escape='\\')))
    inside = (Issue.lat.between(ZARAFSHON_BBOX[1], ZARAFSHON_BBOX[3]) &
                  Issue.lng.between(ZARAFSHON_BBOX[0], ZARAFSHON_BBOX[2]))
    total = db.scalar(select(func.count(Issue.id)).where(*filters)) or 0
    located = db.scalar(select(func.count(Issue.id)).where(*filters, inside)) or 0
    vote_counts = (select(Vote.issue_id.label('issue_id'), func.count(Vote.id).label('n'))
                   .group_by(Vote.issue_id).subquery())
    rows = db.execute(select(Issue, func.coalesce(vote_counts.c.n, 0))
        .outerjoin(vote_counts, vote_counts.c.issue_id == Issue.id).where(*filters)
        .order_by(Issue.created_at.desc(), Issue.id.desc()).offset((page - 1) * per_page)
        .limit(per_page)).all()
    items = []
    for issue, votes in rows:
        record = _command_issue_summary(issue, votes)
        ok = issue.lat is not None and issue.lng is not None and in_pilot_bounds(issue.lat, issue.lng)
        record['has_location'] = bool(ok)
        # Out-of-bounds/stale coordinates MUST NOT be displayed as actual pin locations.
        if not ok:
            record['lat'] = None
            record['lng'] = None
        items.append(record)
    return {'items': items, 'page': page, 'per_page': per_page,
            'total': total, 'located': located,
            'has_next': page * per_page < total,
            'without_location': total - located,
            'boundary_note': 'Taxminiy Zarafshon pilot hududi, rasmiy chegara emas.'}


class AdminMapLocationCorrection(BaseModel):
    lat: float
    lng: float
    address: str = Field(min_length=3, max_length=260)
    reason: str = Field(min_length=10, max_length=300)


@app.post('/api/staff/admin/city-map/{issue_id}/location')
def admin_correct_issue_location(issue_id: int, data: AdminMapLocationCorrection,
                                 request: Request, staff: Staff = Depends(current_staff),
                                 db: Session = Depends(get_db)):
    """Explicit, admin-only correction of an existing report's point and address.

    Never geocode from report ID; only an administrator-confirmed map point is stored.
    """
    _admin_command_access(staff)
    check_rate(request, 'admin_location_correction', 15, 60)
    if not in_pilot_bounds(data.lat, data.lng):
        raise HTTPException(422, 'Nuqta Zarafshon pilot hududidan tashqarida')
    address = data.address.strip()
    reason = data.reason.strip()
    if len(address) < 3 or len(reason) < 10:
        raise HTTPException(422, 'Manzil va o‘zgartirish sababi to‘liq bo‘lishi kerak')
    issue = db.scalar(select(Issue).where(Issue.id == issue_id).with_for_update())
    if not issue:
        raise HTTPException(404, 'Murojaat topilmadi')
    old_address = issue.address
    old_lat, old_lng = issue.lat, issue.lng
    issue.lat, issue.lng, issue.address = data.lat, data.lng, address
    # Previous building link may refer to a different, now-incorrect building.
    issue.building_id = None
    issue.updated_at = datetime.now(timezone.utc)
    db.add(StaffAction(staff_id=staff.id, issue_id=issue.id,
                       action='LOCATION_FIX',
                       note=f'{old_address[:150]} ({old_lat},{old_lng}) -> {address[:150]} ({data.lat},{data.lng}) | {reason[:240]}'[:1000]))
    db.commit()
    return {'ok': True, 'id': issue.id, 'lat': issue.lat, 'lng': issue.lng,
            'address': issue.address}


@app.get('/api/staff/admin/city-map/{issue_id}/candidates')
def admin_map_candidates(issue_id: int, staff: Staff = Depends(current_staff),
                         db: Session = Depends(get_db)):
    _admin_command_access(staff)
    issue = db.get(Issue, issue_id)
    if issue is None:
        raise HTTPException(404, 'Murojaat topilmadi')
    eligible = issue.status not in CLOSED_STATUSES and issue.status not in ('IN_PROGRESS', 'PENDING_REVIEW') \
        and issue.assigned_to is None and db.get(BrigadeIssue, issue.id) is None
    if not eligible:
        return {'assignable': False, 'workers': []}
    matching = [w for w in dispatch_worker_list(db) if dispatch_eligibility(w, issue)]
    matching.sort(key=lambda w: (w['open_tasks'] / max(w['capacity'], 1), w['open_tasks'], w['id']))
    return {'assignable': True, 'workers': [{'id': w['id'], 'name': w['name'],
            'open_tasks': w['open_tasks'], 'capacity': w['capacity']} for w in matching[:15]]}


@app.get('/api/staff/export.csv')
def export_csv(staff: Staff = Depends(current_staff), db: Session = Depends(get_db)):
    if staff.role != 'admin':
        raise HTTPException(403)
    from fastapi.responses import StreamingResponse
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(['ID', 'Sarlavha', 'Kategoriya', 'Manzil', 'Telefon', 'Holat', 'Vaqt'])
    for i in db.scalars(select(Issue)):
        writer.writerow([csv_safe(x) for x in [i.code, i.title, i.category, i.address, i.phone, i.status, i.created_at.isoformat()]])
    output.seek(0)
    return StreamingResponse(iter([output.getvalue()]), media_type='text/csv; charset=utf-8', headers={'Content-Disposition': 'attachment; filename="bino_reports.csv"'})

# v61-v64 additive city features. Imported after core models/routes to preserve old schema.
from . import smart_features  # noqa: E402,F401
from . import analytics_v86  # noqa: E402,F401


# BINO_INTERNAL_OPS_V134: register additive models/routes BEFORE FastAPI startup.
from .internal_ops_v134 import install as _bino_ops_install
_bino_internal_ops_v134 = _bino_ops_install(
    app=app, Base=Base, Issue=Issue, Staff=Staff, BrigadeIssue=BrigadeIssue,
    get_db=get_db, current_staff=current_staff, web_root=WEB, data_root=DATA,
)


# BINO_INTERNAL_TEAMS_V135: additive staff/brigade coordination and approvals.
from .internal_teams_v135 import install as _bino_teams_install
_bino_internal_teams_v135 = _bino_teams_install(
    app=app, Base=Base, Staff=Staff, StaffDispatchProfile=StaffDispatchProfile,
    Brigade=Brigade, BrigadeMember=BrigadeMember,
    Audit=_bino_internal_ops_v134['Audit'], get_db=get_db, current_staff=current_staff,
    dispatch_worker_list=dispatch_worker_list, check_rate=check_rate, web_root=WEB,
)


def _audit_v135_admin(db: Session, staff: Staff, action: str, target_type: str,
                      target_id: int, changes: dict):
    """Write metadata-only admin audit event in the same DB transaction."""
    db.add(_bino_internal_ops_v134['Audit'](
        actor_id=staff.id, actor_name=staff.username[:100], action=action,
        target_type=target_type, target_id=target_id,
        details_json=json.dumps(changes, ensure_ascii=False, sort_keys=True),
    ))


# BINO_INTERNAL_DISPATCH_V136: dispatch visibility, private staff inbox and audit.
# This module reuses v134 audit and the existing transactional notification outbox.
from .internal_dispatch_v136 import install as _bino_dispatch_install
_bino_internal_dispatch_v136 = _bino_dispatch_install(
    app=app, Issue=Issue, StaffNotification=StaffNotification,
    Audit=_bino_internal_ops_v134['Audit'], get_db=get_db,
    current_staff=current_staff, accessible_worker_issues=accessible_worker_issues,
    check_rate=check_rate, closed_statuses=CLOSED_STATUSES, web_root=WEB,
)

# BINO_INTERNAL_MODERATION_V137: version-safe photos and PII-free 5xx monitoring.
from .internal_moderation_v137 import install as _bino_moderation_install
_bino_internal_moderation_v137 = _bino_moderation_install(
    app=app, Base=Base, Issue=Issue,
    PhotoReview=_bino_internal_ops_v134['PhotoReview'],
    Audit=_bino_internal_ops_v134['Audit'], get_db=get_db,
    SessionLocal=SessionLocal, current_staff=current_staff,
    check_rate=check_rate, web_root=WEB,
)

