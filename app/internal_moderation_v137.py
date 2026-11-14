"""BINO SIGNAL v137: private photo moderation queue and PII-free error telemetry.

Additive to v134: review gate still relies on v134's CitizenPhotoReview.
Only admins can see queues, diagnostics and error metadata. No bodies, URL paths,
query params, file names, secrets, IPs or stack traces are persisted here.
"""
from __future__ import annotations

import hashlib
import json
import logging
import re
import threading
import time
from collections import deque
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import DateTime, ForeignKey, Integer, String, and_, case, func, select
from sqlalchemy.orm import Mapped, Session, mapped_column

log = logging.getLogger('bino.ops.v137')
REASON_CODES = ('personal_data', 'inappropriate', 'unrelated', 'unclear', 'other')


class PhotoDecisionV137(BaseModel):
    decision: Literal['APPROVED', 'REJECTED']
    reason_code: Literal['', 'personal_data', 'inappropriate', 'unrelated', 'unclear', 'other'] = ''
    revision: str = Field(min_length=24, max_length=24, pattern=r'^[0-9a-f]{24}$')


def _revision(filename: str) -> str:
    """Opaque revision for optimistic locking; filename never leaves backend."""
    return hashlib.sha256(filename.encode('utf-8')).hexdigest()[:24]


def install(*, app, Base, Issue, PhotoReview, Audit, get_db, SessionLocal,
            current_staff, check_rate, web_root: Path):
    """Call before application startup, when metadata tables are created."""

    class InternalErrorEvent(Base):
        __tablename__ = 'internal_error_events_v137'
        id: Mapped[int] = mapped_column(Integer, primary_key=True)
        kind: Mapped[str] = mapped_column(String(16), nullable=False)
        exception_type: Mapped[str] = mapped_column(String(60), nullable=False)
        method: Mapped[str] = mapped_column(String(12), nullable=False)
        status_code: Mapped[int] = mapped_column(Integer, nullable=False)
        occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), index=True)
        acknowledged_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
        acknowledged_by: Mapped[int | None] = mapped_column(ForeignKey('staff.id'), nullable=True)

    router = APIRouter()
    error_window: deque[float] = deque()
    error_lock = threading.Lock()

    def admin_only(staff):
        if staff.role != 'admin':
            raise HTTPException(403, 'Faqat administrator uchun')

    def record_error(method: str, status: int, kind: str, exception_type: str):
        """Best-effort error marker; never cause a second failure in live request."""
        moment = time.monotonic()
        with error_lock:
            while error_window and error_window[0] < moment - 60:
                error_window.popleft()
            if len(error_window) >= 60:
                return  # cap DB writes from repeated failing requests
            error_window.append(moment)
        safe_type = re.sub(r'[^A-Za-z0-9_]', '', exception_type)[:60] or 'Unknown'
        safe_method = method if method in ('GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'HEAD', 'OPTIONS') else 'OTHER'
        try:
            with SessionLocal() as db:
                db.add(InternalErrorEvent(kind=kind, exception_type=safe_type,
                                          method=safe_method, status_code=status))
                db.commit()
        except Exception as storage_error:
            log.warning('V137_ERROR_EVENT_STORAGE_FAILURE exception_type=%s', type(storage_error).__name__)

    @app.middleware('http')
    async def internal_error_journal(request: Request, call_next):
        try:
            response = await call_next(request)
        except Exception as exc:
            record_error(request.method, 500, 'UNHANDLED', type(exc).__name__)
            raise
        if response.status_code >= 500:
            record_error(request.method, response.status_code, 'HTTP_5XX', 'ServerError')
        return response

    # A stored decision is only current while it references the exact photo.
    current_decision = case(
        (and_(PhotoReview.issue_id.is_not(None),
              PhotoReview.photo_name == Issue.photo_name,
              PhotoReview.decision.in_(['APPROVED', 'REJECTED'])), PhotoReview.decision),
        else_='PENDING',
    )

    @router.get('/api/staff/internal/v137/overview')
    def overview(staff=Depends(current_staff), db: Session = Depends(get_db)):
        admin_only(staff)
        statuses = db.execute(select(current_decision, func.count(Issue.id))
                              .outerjoin(PhotoReview, PhotoReview.issue_id == Issue.id)
                              .where(Issue.photo_name.is_not(None))
                              .group_by(current_decision)).all()
        status_count = {name: count for name, count in statuses}
        since = datetime.now(timezone.utc) - timedelta(hours=24)
        error_24h = db.scalar(select(func.count(InternalErrorEvent.id))
                              .where(InternalErrorEvent.occurred_at >= since)) or 0
        unresolved = db.scalar(select(func.count(InternalErrorEvent.id))
                               .where(InternalErrorEvent.acknowledged_at.is_(None))) or 0
        return {'photo': {'pending': status_count.get('PENDING', 0),
                          'approved': status_count.get('APPROVED', 0),
                          'rejected': status_count.get('REJECTED', 0)},
                'errors': {'last_24h': error_24h, 'unacknowledged': unresolved},
                'telemetry': 'private metadata + journal (Sentry opt-in via v134)'}

    @router.get('/api/staff/internal/v137/photos')
    def photo_items(status: Literal['PENDING', 'APPROVED', 'REJECTED', 'ALL'] = 'PENDING',
                    limit: int = Query(40, ge=1, le=100),
                    before_id: int | None = Query(None, ge=1),
                    staff=Depends(current_staff), db: Session = Depends(get_db)):
        admin_only(staff)
        query = select(Issue, PhotoReview, current_decision.label('review_state')).outerjoin(
            PhotoReview, PhotoReview.issue_id == Issue.id,
        ).where(Issue.photo_name.is_not(None))
        if status != 'ALL':
            query = query.where(current_decision == status)
        if before_id:
            query = query.where(Issue.id < before_id)
        entries = db.execute(query.order_by(Issue.id.desc()).limit(limit + 1)).all()
        more = len(entries) > limit
        items = []
        for issue, review, state in entries[:limit]:
            current_review = bool(review and review.photo_name == issue.photo_name)
            items.append({'issue_id': issue.id, 'code': issue.code, 'decision': state,
                          'revision': _revision(issue.photo_name),
                          'reason_code': review.reason_code if current_review and state != 'PENDING' else '',
                          'reviewed_at': (review.updated_at.isoformat() if current_review and
                                          state != 'PENDING' and review.updated_at else None)})
        return {'items': items, 'next_before_id': items[-1]['issue_id'] if more and items else None}

    @router.post('/api/staff/internal/v137/photos/{issue_id}/decision')
    def photo_decision(issue_id: int, payload: PhotoDecisionV137, request: Request,
                       staff=Depends(current_staff), db: Session = Depends(get_db)):
        admin_only(staff)
        check_rate(request, 'v137_photo_decision', 40, 60)
        if payload.decision == 'REJECTED' and not payload.reason_code:
            raise HTTPException(422, 'Rad etish sababini tanlang')
        # Lock the issue on PostgreSQL; protect both the current photo and review status.
        issue = db.scalar(select(Issue).where(Issue.id == issue_id).with_for_update())
        if not issue or not issue.photo_name:
            raise HTTPException(404, 'Rasm topilmadi')
        if _revision(issue.photo_name) != payload.revision:
            raise HTTPException(409, 'Rasm o‘zgargan, navbatni yangilang')
        row = db.get(PhotoReview, issue_id)
        if row and row.photo_name == issue.photo_name and row.decision in ('APPROVED', 'REJECTED'):
            raise HTTPException(409, 'Surat allaqachon ko‘rib chiqilgan, navbatni yangilang')
        if row is None:
            row = PhotoReview(issue_id=issue_id, photo_name=issue.photo_name)
            db.add(row)
        row.photo_name = issue.photo_name
        row.decision = payload.decision
        row.reason_code = payload.reason_code
        row.reviewer_id = staff.id
        row.updated_at = datetime.now(timezone.utc)
        db.add(Audit(actor_id=staff.id, actor_name=staff.username[:100],
                     action='CITIZEN_PHOTO_' + payload.decision,
                     target_type='issue', target_id=issue_id,
                     details_json=json.dumps({'reason_code': payload.reason_code})))
        db.commit()
        return {'ok': True, 'issue_id': issue_id, 'decision': payload.decision}

    @router.get('/api/staff/internal/v137/errors')
    def errors(limit: int = Query(50, ge=1, le=100),
               before_id: int | None = Query(None, ge=1),
               only_open: bool = False,
               staff=Depends(current_staff), db: Session = Depends(get_db)):
        admin_only(staff)
        query = select(InternalErrorEvent)
        if only_open:
            query = query.where(InternalErrorEvent.acknowledged_at.is_(None))
        if before_id:
            query = query.where(InternalErrorEvent.id < before_id)
        found = db.scalars(query.order_by(InternalErrorEvent.id.desc()).limit(limit+1)).all()
        more = len(found) > limit
        items = [{'id': x.id, 'kind': x.kind, 'exception_type': x.exception_type,
                  'method': x.method, 'status_code': x.status_code,
                  'occurred_at': x.occurred_at.isoformat() if x.occurred_at else None,
                  'acknowledged': x.acknowledged_at is not None} for x in found[:limit]]
        return {'items': items, 'next_before_id': items[-1]['id'] if more and items else None}

    @router.post('/api/staff/internal/v137/errors/{error_id}/ack')
    def acknowledge(error_id: int, request: Request, staff=Depends(current_staff),
                    db: Session = Depends(get_db)):
        admin_only(staff)
        check_rate(request, 'v137_error_ack', 60, 60)
        error = db.scalar(select(InternalErrorEvent)
                          .where(InternalErrorEvent.id == error_id).with_for_update())
        if not error:
            raise HTTPException(404, 'Xato topilmadi')
        if error.acknowledged_at:
            return {'ok': True, 'already_acknowledged': True}
        error.acknowledged_at = datetime.now(timezone.utc)
        error.acknowledged_by = staff.id
        db.add(Audit(actor_id=staff.id, actor_name=staff.username[:100],
                     action='ERROR_ACKNOWLEDGED', target_type='error', target_id=error_id,
                     details_json='{}'))
        db.commit()
        return {'ok': True, 'already_acknowledged': False}

    @router.get('/staff/moderation-center', include_in_schema=False)
    def moderation_page():
        return FileResponse(web_root / 'internal-moderation-v137.html',
                            headers={'Cache-Control': 'no-store'})

    app.include_router(router)
    return {'Error': InternalErrorEvent}
