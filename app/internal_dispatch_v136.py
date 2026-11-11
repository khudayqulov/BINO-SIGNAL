"""BINO SIGNAL v136 — private dispatch transparency & staff notification inbox.

The existing task notification outbox is authoritative. No duplicate delivery,
new background workers, raw IPs, phones, photos or geographic data are exposed.
Dispatch audit entries are written by existing business endpoints in app/main.py.
"""
from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import FileResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session


DISPATCH_ACTIONS = (
    'DISPATCH_WORKER_ASSIGNED', 'DISPATCH_BRIGADE_ASSIGNED',
    'ISSUE_ADMIN_EDIT', 'WORKER_DISPATCH_UPDATED',
    'BRIGADE_CREATED', 'BRIGADE_UPDATED',
    'AVAILABILITY_REQUESTED', 'AVAILABILITY_APPROVED',
    'AVAILABILITY_REJECTED', 'STAFF_TASK_ACK',
)


def install(*, app, Issue, StaffNotification, Audit, get_db, current_staff,
            accessible_worker_issues, check_rate, closed_statuses, web_root: Path):
    router = APIRouter()

    def admin_only(staff):
        if staff.role != 'admin':
            raise HTTPException(status_code=403, detail='Faqat administrator uchun')

    def worker_only(staff):
        if staff.role != 'worker':
            raise HTTPException(status_code=403, detail='Faqat ijrochi uchun')

    def serialize_audit(audit):
        try:
            details = json.loads(audit.details_json or '{}')
        except (ValueError, TypeError):
            details = {}
        # The audit writers added in v135–v136 use metadata-only details.
        # Do not forward unknown old free-form JSON fields to the UI.
        safe = {key: details[key] for key in (
            'worker_id', 'brigade_id', 'leader_id', 'worker_count',
            'previous_assignee', 'assigned_to', 'previous_status',
            'status', 'note_changed', 'available', 'capacity',
            'request_id', 'category_count', 'members', 'active',
        ) if key in details and isinstance(details[key], (str, int, float, bool, type(None)))}
        return {
            'id': audit.id,
            'at': audit.created_at.isoformat() if audit.created_at else None,
            'actor_id': audit.actor_id,
            'action': audit.action,
            'target_type': audit.target_type,
            'target_id': audit.target_id,
            'changes': safe,
        }

    @router.get('/api/staff/internal/v136/overview')
    def overview(staff=Depends(current_staff), db: Session = Depends(get_db)):
        admin_only(staff)
        now = datetime.now(timezone.utc)
        open_statuses = set(closed_statuses) | {'PENDING_REVIEW'}
        unassigned = db.scalar(select(func.count(Issue.id)).where(
            Issue.assigned_to.is_(None), Issue.status.not_in(open_statuses))) or 0
        old_unassigned = db.scalar(select(func.count(Issue.id)).where(
            Issue.assigned_to.is_(None), Issue.status.not_in(open_statuses),
            Issue.created_at < now - timedelta(hours=24))) or 0
        pending_delivery = db.scalar(select(func.count(StaffNotification.id)).where(
            StaffNotification.delivered_at.is_(None))) or 0
        high_attempts = db.scalar(select(func.count(StaffNotification.id)).where(
            StaffNotification.delivered_at.is_(None), StaffNotification.attempt_count >= 3)) or 0
        unread = db.scalar(select(func.count(StaffNotification.id)).where(
            StaffNotification.read_at.is_(None))) or 0
        oldest = db.scalar(select(func.min(StaffNotification.created_at)).where(
            StaffNotification.delivered_at.is_(None)))
        recent = db.scalars(select(Audit).where(Audit.action.in_(DISPATCH_ACTIONS))
                            .order_by(Audit.id.desc()).limit(35)).all()
        return {
            'role': 'admin',
            'summary': {
                'unassigned_open': unassigned,
                'unassigned_over_24h': old_unassigned,
                'staff_telegram_pending': pending_delivery,
                'staff_telegram_3plus_attempts': high_attempts,
                'staff_inbox_unread': unread,
                'oldest_telegram_pending_at': oldest.isoformat() if oldest else None,
            },
            'events': [serialize_audit(row) for row in recent],
        }

    @router.get('/api/staff/internal/v136/events')
    def events(before_id: int | None = Query(None, ge=1),
               limit: int = Query(50, ge=1, le=100),
               staff=Depends(current_staff), db: Session = Depends(get_db)):
        admin_only(staff)
        query = select(Audit).where(Audit.action.in_(DISPATCH_ACTIONS))
        if before_id is not None:
            query = query.where(Audit.id < before_id)
        rows = db.scalars(query.order_by(Audit.id.desc()).limit(limit)).all()
        return {'items': [serialize_audit(x) for x in rows],
                'next_before_id': rows[-1].id if len(rows) == limit else None}

    @router.get('/api/staff/internal/v136/inbox')
    def my_inbox(before_id: int | None = Query(None, ge=1),
                 limit: int = Query(30, ge=1, le=50),
                 staff=Depends(current_staff), db: Session = Depends(get_db)):
        worker_only(staff)
        predicate = accessible_worker_issues(db, staff.id)
        query = (select(StaffNotification, Issue)
                 .join(Issue, Issue.id == StaffNotification.issue_id)
                 .where(StaffNotification.staff_id == staff.id,
                        Issue.status.not_in(set(closed_statuses) | {'PENDING_REVIEW'}),
                        predicate))
        if before_id is not None:
            query = query.where(StaffNotification.id < before_id)
        rows = db.execute(query.order_by(StaffNotification.id.desc()).limit(limit)).all()
        return {
            'role': 'worker',
            'items': [{
                'id': notice.id,
                'issue_id': issue.id,
                'code': issue.code,
                'title': issue.title[:150],
                'status': issue.status,
                'created_at': notice.created_at.isoformat() if notice.created_at else None,
                'read': notice.read_at is not None,
                # Telegram delivery and site read receipt are independent.
                'telegram_delivered': notice.delivered_at is not None,
            } for notice, issue in rows],
            'next_before_id': rows[-1][0].id if len(rows) == limit else None,
        }

    @router.post('/api/staff/internal/v136/inbox/{notification_id}/ack')
    def acknowledge(notification_id: int, request: Request,
                    staff=Depends(current_staff), db: Session = Depends(get_db)):
        worker_only(staff)
        check_rate(request, 'v136_ack:' + str(staff.id), 120, 3600)
        notice = db.scalar(select(StaffNotification).where(
            StaffNotification.id == notification_id).with_for_update())
        if notice is None or notice.staff_id != staff.id:
            raise HTTPException(status_code=404, detail='Bildirishnoma topilmadi')
        issue = db.scalar(select(Issue.id).where(
            Issue.id == notice.issue_id,
            Issue.status.not_in(set(closed_statuses) | {'PENDING_REVIEW'}),
            accessible_worker_issues(db, staff.id)))
        if issue is None:
            raise HTTPException(status_code=404, detail='Vazifa endi sizga biriktirilmagan')
        if notice.read_at is not None:
            return {'ok': True, 'already_read': True}
        now = datetime.now(timezone.utc)
        # Keep consistent with /api/staff/new-tasks/{id}/read: older duplicate
        # messages for the same issue are also acknowledged, newer ones remain.
        db.query(StaffNotification).filter(
            StaffNotification.staff_id == staff.id,
            StaffNotification.issue_id == notice.issue_id,
            StaffNotification.id <= notice.id,
            StaffNotification.read_at.is_(None),
        ).update({'read_at': now}, synchronize_session=False)
        db.add(Audit(
            actor_id=staff.id, actor_name=staff.username[:100],
            action='STAFF_TASK_ACK', target_type='issue', target_id=notice.issue_id,
            details_json=json.dumps({'notification_id': notice.id}),
        ))
        db.commit()
        return {'ok': True, 'already_read': False}

    @router.get('/staff/dispatch-center', include_in_schema=False)
    def page():
        return FileResponse(web_root / 'internal-dispatch-v136.html',
                            headers={'Cache-Control': 'no-store'})

    app.include_router(router)
    return {'installed': True}
