"""BINO SIGNAL v135: private team operations, availability approvals and roster diagnostics.

Additive schema only. Never exposes citizens, issue addresses or tracking keys.
All mutations are role-gated and use a single DB transaction with audit rows.
"""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, String, select
from sqlalchemy.orm import Mapped, Session, mapped_column


REASONS = {'shift_start', 'shift_end', 'break', 'other'}


class AvailabilitySubmit(BaseModel):
    desired_available: bool
    reason_code: str = Field(min_length=3, max_length=24)


class AvailabilityDecision(BaseModel):
    decision: str


def install(*, app, Base, Staff, StaffDispatchProfile, Brigade, BrigadeMember,
            Audit, get_db, current_staff, dispatch_worker_list,
            check_rate, web_root):
    """Register new tables and API routes before startup creates metadata."""

    class AvailabilityRequest(Base):
        __tablename__ = 'staff_availability_requests_v135'
        id: Mapped[int] = mapped_column(Integer, primary_key=True)
        staff_id: Mapped[int] = mapped_column(ForeignKey('staff.id'), index=True)
        desired_available: Mapped[bool] = mapped_column(Boolean, nullable=False)
        previous_available: Mapped[bool] = mapped_column(Boolean, nullable=False)
        reason_code: Mapped[str] = mapped_column(String(24))
        status: Mapped[str] = mapped_column(String(12), default='PENDING', index=True)
        reviewed_by: Mapped[int | None] = mapped_column(ForeignKey('staff.id'), nullable=True)
        created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
        reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    router = APIRouter()

    def require_admin(staff):
        if staff.role != 'admin':
            raise HTTPException(403, 'Faqat administrator uchun')

    def require_worker(staff):
        if staff.role != 'worker':
            raise HTTPException(403, 'Faqat ijrochi uchun')

    def request_info(item, name=None):
        out = {
            'id': item.id,
            'staff_id': item.staff_id,
            'desired_available': bool(item.desired_available),
            'reason_code': item.reason_code,
            'status': item.status,
            'created_at': item.created_at.isoformat() if item.created_at else None,
        }
        if name is not None:
            out['worker_name'] = name
        if item.reviewed_at:
            out['reviewed_at'] = item.reviewed_at.isoformat()
        return out

    def brigade_diagnostics(db):
        """Read-only checks of persisted roster, without changing assignments."""
        teams = db.scalars(select(Brigade).order_by(Brigade.id.desc()).limit(250)).all()
        all_ids = [t.id for t in teams]
        members = db.scalars(select(BrigadeMember).where(BrigadeMember.brigade_id.in_(all_ids))).all() if all_ids else []
        member_ids = {row.staff_id for row in members}
        member_ids.update(t.leader_id for t in teams)
        staff_map = {s.id: s for s in db.scalars(select(Staff).where(Staff.id.in_(member_ids)))} if member_ids else {}
        roster = {}
        for row in members:
            roster.setdefault(row.brigade_id, []).append(row.staff_id)
        rows = []
        for team in teams:
            ids = roster.get(team.id, [])
            warnings = []
            if len(ids) < 2 or len(ids) > 12:
                warnings.append('MEMBER_COUNT')
            if team.leader_id not in ids:
                warnings.append('LEADER_NOT_MEMBER')
            if len(set(ids)) != len(ids):
                warnings.append('DUPLICATE_MEMBER')
            for staff_id in ids:
                worker = staff_map.get(staff_id)
                if not worker or worker.role != 'worker' or not worker.is_active:
                    warnings.append('INACTIVE_OR_MISSING_MEMBER')
                    break
            lead = staff_map.get(team.leader_id)
            if not lead or not lead.is_active or lead.role != 'worker':
                warnings.append('INACTIVE_LEADER')
            rows.append({'id': team.id, 'name': team.name, 'active': bool(team.active),
                         'leader_id': team.leader_id,
                         'leader_name': (lead.display_name or lead.username) if lead else '—',
                         'members': [{'id': sid, 'name': (staff_map[sid].display_name or staff_map[sid].username)
                                     if sid in staff_map else '—', 'is_leader': sid == team.leader_id}
                                    for sid in ids],
                         'warnings': sorted(set(warnings))})
        return rows

    def my_brigades(db, staff_id):
        member_of = select(BrigadeMember.brigade_id).where(BrigadeMember.staff_id == staff_id)
        items = db.scalars(select(Brigade).where(Brigade.id.in_(member_of)).order_by(Brigade.id.desc())).all()
        return [{'id': b.id, 'name': b.name, 'active': bool(b.active),
                 'is_leader': b.leader_id == staff_id}
                for b in items]

    @router.get('/api/staff/internal/v135/overview')
    def overview(staff=Depends(current_staff), db: Session = Depends(get_db)):
        if staff.role == 'admin':
            workers = dispatch_worker_list(db)
            brigades = brigade_diagnostics(db)
            pending = db.scalars(select(AvailabilityRequest).where(AvailabilityRequest.status == 'PENDING')
                                 .order_by(AvailabilityRequest.id.asc()).limit(100)).all()
            names = {w['id']: w['name'] for w in workers}
            return {
                'role': 'admin',
                'summary': {
                    'workers': len(workers),
                    'available': sum(bool(w['available']) for w in workers),
                    'over_capacity': sum(w['open_tasks'] >= w['capacity'] for w in workers),
                    'brigades': len(brigades),
                    'brigades_with_warnings': sum(bool(t['warnings']) for t in brigades if t['active']),
                    'pending_requests': len(pending),
                },
                'workers': workers[:250],
                'brigades': brigades,
                'requests': [request_info(p, names.get(p.staff_id, 'Xodim')) for p in pending],
            }
        require_worker(staff)
        # No coworkers' private dispatch settings or other citizens' issues in worker view.
        profile = db.get(StaffDispatchProfile, staff.id)
        workers = dispatch_worker_list(db)
        self_info = next((w for w in workers if w['id'] == staff.id), None)
        if self_info is None:
            self_info = {'id': staff.id, 'name': staff.display_name or staff.username,
                         'available': bool(profile.available) if profile else True,
                         'open_tasks': 0, 'capacity': profile.capacity if profile else 5,
                         'categories': [], 'zone': ''}
        pending = db.scalar(select(AvailabilityRequest).where(
            AvailabilityRequest.staff_id == staff.id,
            AvailabilityRequest.status == 'PENDING').order_by(AvailabilityRequest.id.desc()).limit(1))
        return {'role': 'worker', 'me': self_info,
                'brigades': my_brigades(db, staff.id),
                'pending_request': request_info(pending) if pending else None}

    @router.post('/api/staff/internal/v135/availability', status_code=201)
    def create_request(payload: AvailabilitySubmit, request: Request,
                       staff=Depends(current_staff), db: Session = Depends(get_db)):
        require_worker(staff)
        check_rate(request, 'v135_availability:' + str(staff.id), 12, 3600)
        if payload.reason_code not in REASONS:
            raise HTTPException(422, 'Noto‘g‘ri sabab kodi')
        # Serialize creation on PostgreSQL by locking the single staff row.
        worker = db.scalar(select(Staff).where(Staff.id == staff.id).with_for_update())
        if not worker or not worker.is_active:
            raise HTTPException(403, 'Xodim faol emas')
        duplicate = db.scalar(select(AvailabilityRequest.id).where(
            AvailabilityRequest.staff_id == staff.id,
            AvailabilityRequest.status == 'PENDING').limit(1))
        if duplicate:
            raise HTTPException(409, 'Avvalgi so‘rov hali ko‘rib chiqilmagan')
        profile = db.get(StaffDispatchProfile, staff.id)
        currently = bool(profile.available) if profile else True
        if currently == payload.desired_available:
            raise HTTPException(409, 'Bu holat allaqachon o‘rnatilgan')
        item = AvailabilityRequest(staff_id=staff.id, desired_available=payload.desired_available,
                                   previous_available=currently, reason_code=payload.reason_code)
        db.add(item)
        db.flush()
        db.add(Audit(actor_id=staff.id, actor_name=staff.username,
                     action='AVAILABILITY_REQUESTED', target_type='staff', target_id=staff.id,
                     details_json='{"request_id":' + str(item.id) + '}'))
        db.commit()
        return {'id': item.id, 'status': 'PENDING'}

    @router.post('/api/staff/internal/v135/availability/{request_id}/decision')
    def decide_request(request_id: int, payload: AvailabilityDecision, request: Request,
                       staff=Depends(current_staff), db: Session = Depends(get_db)):
        require_admin(staff)
        check_rate(request, 'v135_approve:' + str(staff.id), 60, 3600)
        if payload.decision not in ('APPROVED', 'REJECTED'):
            raise HTTPException(422, 'APPROVED yoki REJECTED tanlang')
        item = db.scalar(select(AvailabilityRequest).where(
            AvailabilityRequest.id == request_id).with_for_update())
        if not item:
            raise HTTPException(404, 'So‘rov topilmadi')
        if item.status != 'PENDING':
            raise HTTPException(409, 'So‘rov allaqachon yakunlangan')
        worker = db.get(Staff, item.staff_id)
        if not worker or worker.role != 'worker' or not worker.is_active:
            raise HTTPException(409, 'Ijrochi faol emas')
        if payload.decision == 'APPROVED':
            profile = db.get(StaffDispatchProfile, item.staff_id)
            # Never overwrite a newer manual admin change with an old request.
            current = bool(profile.available) if profile else True
            if current != bool(item.previous_available):
                raise HTTPException(409, 'Navbatchilik holati o‘zgargan. Eski so‘rovni rad eting.')
            if not profile:
                profile = StaffDispatchProfile(staff_id=item.staff_id)
                db.add(profile)
            profile.available = bool(item.desired_available)
        item.status = payload.decision
        item.reviewed_by = staff.id
        item.reviewed_at = datetime.now(timezone.utc)
        db.add(Audit(actor_id=staff.id, actor_name=staff.username,
                     action='AVAILABILITY_' + payload.decision,
                     target_type='staff', target_id=item.staff_id,
                     details_json='{"request_id":' + str(item.id) +
                                  ',"available":' + ('true' if item.desired_available else 'false') + '}'))
        db.commit()
        return {'ok': True, 'id': item.id, 'status': item.status}

    @router.get('/staff/teams', include_in_schema=False)
    def page():
        return FileResponse(web_root / 'internal-teams-v135.html',
                            headers={'Cache-Control': 'no-store'})

    app.include_router(router)
    return {'AvailabilityRequest': AvailabilityRequest}
