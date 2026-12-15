"""BINO SIGNAL v134: additive, admin-only operations tools.

- Audit rows share the business DB transaction (rollback means no audit row).
- No PII, IP addresses, request bodies or access tokens in logs.
- Photo screening is human review, NOT an AI classifier.
"""
from __future__ import annotations

import json
import logging
import os
import shutil
import subprocess
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import DateTime, ForeignKey, Integer, String, Text, event, inspect, or_, select, func, text as sql_text
from sqlalchemy.orm import Mapped, Session, mapped_column

log = logging.getLogger('bino.ops')


def setup_sentry() -> bool:
    """Optional opt-in: no DSN = journal-only native errors, no remote transfer."""
    dsn = os.getenv('SENTRY_DSN', '').strip()
    if not dsn:
        return False
    try:
        import sentry_sdk
    except ImportError:
        log.error('SENTRY_DSN set but sentry-sdk is not installed; journal logging remains active')
        return False

    def scrub(event, hint):
        # Never ship raw requests, user identities, cookies or breadcrumbs.
        for k in ('request', 'user', 'breadcrumbs', 'contexts', 'extra'):
            event.pop(k, None)
        for value in event.get('exception', {}).get('values', []):
            value['value'] = 'Unhandled exception (details withheld to protect users)'
            for frame in value.get('stacktrace', {}).get('frames', []):
                frame.pop('vars', None)
        return event

    try:
        sentry_sdk.init(
            dsn=dsn, environment=os.getenv('APP_ENV', 'staging'),
            send_default_pii=False, max_request_body_size='never',
            traces_sample_rate=None, before_send=scrub, sample_rate=1.0,
            default_integrations=False, auto_enabling_integrations=False,
        )
    except Exception as e:
        log.error('Sentry setup failed (%s); journal logging remains active', type(e).__name__)
        return False
    return True


class PhotoDecision(BaseModel):
    decision: str
    reason_code: str = Field(default='', max_length=30)


def install(*, app, Base, Issue, Staff, BrigadeIssue, get_db, current_staff, web_root: Path, data_root: Path):
    """Install before startup (so Base.metadata.create_all sees the new tables)."""
    sentry_active = setup_sentry()

    class AdminAuditEvent(Base):
        __tablename__ = 'admin_audit_v134'
        id: Mapped[int] = mapped_column(Integer, primary_key=True)
        actor_id: Mapped[int] = mapped_column(ForeignKey('staff.id'), index=True)
        actor_name: Mapped[str] = mapped_column(String(100))
        action: Mapped[str] = mapped_column(String(50))
        target_type: Mapped[str] = mapped_column(String(40), index=True)
        target_id: Mapped[int] = mapped_column(Integer, index=True)
        details_json: Mapped[str] = mapped_column(Text, default='{}')
        created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), index=True)

    class CitizenPhotoReview(Base):
        __tablename__ = 'citizen_photo_reviews_v134'
        issue_id: Mapped[int] = mapped_column(ForeignKey('issues.id'), primary_key=True)
        photo_name: Mapped[str] = mapped_column(String(120))
        decision: Mapped[str] = mapped_column(String(12), default='PENDING')
        reviewer_id: Mapped[int | None] = mapped_column(ForeignKey('staff.id'), nullable=True)
        reason_code: Mapped[str] = mapped_column(String(30), default='')
        updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    def _audit(db, actor_id, actor_name, action, target_type, target_id, changes):
        db.add(AdminAuditEvent(actor_id=actor_id, actor_name=actor_name[:100],
                               action=action, target_type=target_type, target_id=target_id,
                               details_json=json.dumps(changes, ensure_ascii=False, sort_keys=True)))

    # SQLAlchemy events operate within the existing transaction; cannot silently
    # drop audit records if the business write commits.
    @event.listens_for(Session, 'before_flush')
    def capture_changes(db, flush_context, instances):
        actor = db.info.get('bino_actor')
        if not actor:
            return
        actor_id, actor_name, role = actor
        for obj in list(db.dirty):
            if isinstance(obj, Issue):
                changes = {}
                state = inspect(obj)
                for key in ('status', 'assigned_to', 'moderation_status'):
                    hist = state.attrs[key].history
                    if hist.has_changes():
                        changes[key] = {'before': hist.deleted[0] if hist.deleted else None,
                                        'after': hist.added[0] if hist.added else None}
                for key in ('public_title', 'public_description', 'public_area', 'public_photo_name',
                            'public_photo_draft_name', 'address', 'lat', 'lng', 'resolution_note'):
                    if state.attrs[key].history.has_changes():
                        changes[key] = 'CHANGED'  # not raw text, address, GPS or filenames
                if changes:
                    _audit(db, actor_id, actor_name, 'ISSUE_CHANGE', 'issue', obj.id, changes)
            elif isinstance(obj, Staff):
                changes = {}
                state = inspect(obj)
                for key in ('role', 'is_active', 'must_change_password'):
                    hist = state.attrs[key].history
                    if hist.has_changes():
                        changes[key] = {'before': hist.deleted[0] if hist.deleted else None,
                                        'after': hist.added[0] if hist.added else None}
                for key in ('display_name', 'password_hash'):
                    if state.attrs[key].history.has_changes():
                        changes['password' if key == 'password_hash' else key] = 'CHANGED'
                if changes:
                    _audit(db, actor_id, actor_name, 'STAFF_CHANGE', 'staff', obj.id, changes)
        for obj in list(db.new):
            if isinstance(obj, BrigadeIssue):
                _audit(db, actor_id, actor_name, 'BRIGADE_DISPATCH', 'issue', obj.issue_id,
                       {'brigade_id': obj.brigade_id})
        for obj in list(db.deleted):
            if isinstance(obj, BrigadeIssue):
                _audit(db, actor_id, actor_name, 'BRIGADE_UNASSIGN', 'issue', obj.issue_id,
                       {'brigade_id': obj.brigade_id})

    def guard_admin(staff):
        if staff.role != 'admin':
            raise HTTPException(403, 'Faqat administrator uchun')

    # Sanitize error telemetry: no request body, query string, IP or credentials.
    @app.middleware('http')
    async def ops_error_tracking(request: Request, call_next):
        try:
            return await call_next(request)
        except Exception as exc:
            log.error('BINO_UNHANDLED method=%s exception_type=%s',
                      request.method, type(exc).__name__)
            if sentry_active:
                try:
                    import sentry_sdk
                    sentry_sdk.capture_exception(exc)
                except Exception:
                    log.error('Error telemetry delivery failed')
            raise

    router = APIRouter()

    @router.get('/api/staff/admin/internal/audit')
    def get_audit(limit: int = Query(50, ge=1, le=100), before_id: int | None = Query(None, ge=1),
                  actor_id: int | None = Query(None, ge=1),
                  issue_id: int | None = Query(None, ge=1),
                  staff=Depends(current_staff), db: Session = Depends(get_db)):
        guard_admin(staff)
        q = select(AdminAuditEvent).order_by(AdminAuditEvent.id.desc()).limit(limit)
        if actor_id:
            q = q.where(AdminAuditEvent.actor_id == actor_id)
        if before_id:
            q = q.where(AdminAuditEvent.id < before_id)
        if issue_id:
            q = q.where(AdminAuditEvent.target_type == 'issue', AdminAuditEvent.target_id == issue_id)
        rows = db.scalars(q).all()
        return {'items': [{'id': x.id, 'actor_id': x.actor_id, 'actor': x.actor_name,
                           'action': x.action, 'target_type': x.target_type, 'target_id': x.target_id,
                           'details': json.loads(x.details_json), 'at': (x.created_at if x.created_at.tzinfo else x.created_at.replace(tzinfo=timezone.utc)).isoformat()}
                          for x in rows]}

    @router.get('/api/staff/admin/internal/photos')
    def photo_queue(limit: int = Query(60, ge=1, le=100),
                    staff=Depends(current_staff), db: Session = Depends(get_db)):
        guard_admin(staff)
        # Filter pending review state in SQL BEFORE LIMIT. Previously the
        # latest 200 photo issues were loaded first; if those were reviewed,
        # older still-pending photos disappeared from the moderation queue.
        pending = (
            select(Issue.id, Issue.code)
            .outerjoin(CitizenPhotoReview, CitizenPhotoReview.issue_id == Issue.id)
            .where(
                Issue.photo_name.is_not(None),
                or_(
                    CitizenPhotoReview.issue_id.is_(None),
                    CitizenPhotoReview.photo_name != Issue.photo_name,
                    CitizenPhotoReview.decision == 'PENDING',
                ),
            )
            .order_by(Issue.created_at.desc(), Issue.id.desc())
            .limit(limit)
        )
        return {'items': [
            {'issue_id': issue_id, 'code': code, 'status': 'PENDING'}
            for issue_id, code in db.execute(pending).all()
        ]}

    @router.post('/api/staff/admin/internal/photos/{issue_id}/decision')
    def review_photo(issue_id: int, data: PhotoDecision,
                     staff=Depends(current_staff), db: Session = Depends(get_db)):
        guard_admin(staff)
        if data.decision not in ('APPROVED', 'REJECTED'):
            raise HTTPException(422, 'APPROVED yoki REJECTED tanlang')
        allowed = {'', 'personal_data', 'inappropriate', 'unrelated', 'unclear', 'other'}
        if data.reason_code not in allowed:
            raise HTTPException(422, 'Noto‘g‘ri sabab')
        issue = db.scalar(select(Issue).where(Issue.id == issue_id).with_for_update())
        if not issue or not issue.photo_name:
            raise HTTPException(404, 'Rasm topilmadi')
        row = db.get(CitizenPhotoReview, issue_id)
        if row is None:
            row = CitizenPhotoReview(issue_id=issue_id, photo_name=issue.photo_name)
            db.add(row)
        row.photo_name = issue.photo_name
        row.decision = data.decision
        row.reason_code = data.reason_code
        row.reviewer_id = staff.id
        row.updated_at = datetime.now(timezone.utc)
        _audit(db, staff.id, staff.username, 'CITIZEN_PHOTO_' + data.decision,
               'issue', issue_id, {'reason_code': data.reason_code})
        db.commit()
        return {'ok': True, 'decision': row.decision, 'issue_id': issue_id}

    def require_approved_raw_photo(db: Session, issue):
        if not issue.photo_name:
            return
        row = db.get(CitizenPhotoReview, issue.id)
        if not row or row.photo_name != issue.photo_name or row.decision != 'APPROVED':
            raise HTTPException(409, 'Avval fuqaro suratini qo‘lda moderatsiya qiling')

    def _unit(name):
        try:
            result = subprocess.run(['/usr/bin/systemctl', 'is-active', name],
                                    capture_output=True, text=True, timeout=1.2, check=False)
            return result.stdout.strip() if result.returncode == 0 else 'unavailable'
        except (OSError, subprocess.TimeoutExpired):
            return 'unknown'

    def _backup_status():
        path = Path(os.getenv('BINO_BACKUP_DIR', '/var/backups/bino-signal'))
        try:
            files = [p for p in path.glob('bino_signal_*.dump') if p.is_file()]
            if not files:
                return {'status': 'unknown', 'reason': 'No accessible backup file'}
            newest = max(files, key=lambda p: p.stat().st_mtime)
            age = max(0, (datetime.now(timezone.utc).timestamp() - newest.stat().st_mtime) / 3600)
            return {'status': 'ok' if age <= 36 else 'stale', 'age_hours': round(age, 1)}
        except (PermissionError, OSError):
            return {'status': 'unknown', 'reason': 'Backup directory not readable'}

    @router.get('/api/staff/admin/internal/health')
    def health(staff=Depends(current_staff), db: Session = Depends(get_db)):
        guard_admin(staff)
        try:
            db.execute(sql_text('SELECT 1')).scalar_one()
            db_ok = True
        except Exception:
            db_ok = False
        try:
            disk = shutil.disk_usage(data_root)
            used_pct = round(100 * disk.used / disk.total, 1)
        except OSError:
            used_pct = None
        return {'checked_at': datetime.now(timezone.utc).isoformat(),
                'backend': 'ok', 'database': 'ok' if db_ok else 'error',
                'disk_used_pct': used_pct,
                'services': {n: _unit(n) for n in ('bino-signal.service', 'bino-signal-bot.service',
                                                   'nginx.service', 'postgresql.service',
                                                   'bino-signal-monitor.timer', 'bino-signal-backup.timer')},
                'backup': _backup_status(),
                'error_tracking': 'sentry+journald' if sentry_active else 'journald',
                'cloudwatch': 'external'}

    @router.get('/staff/ops', include_in_schema=False)
    def operations_page():
        return FileResponse(web_root / 'internal-ops-v134.html',
                            headers={'Cache-Control': 'no-store'})

    app.include_router(router)
    return {'Audit': AdminAuditEvent, 'PhotoReview': CitizenPhotoReview,
            'require_approved_raw_photo': require_approved_raw_photo}
