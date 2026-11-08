"""v61-v64 additive Smart City features.
All mutation APIs are staff-authenticated; production push needs VAPID and HTTPS.
Existing issue/staff records are never replaced or altered during installation.
"""
from __future__ import annotations
import hashlib
import json
import math
import os
import re
import secrets
from datetime import datetime, timedelta, timezone
from uuid import UUID
from urllib.parse import urlparse
from typing import Literal

from fastapi import Depends, HTTPException, Request, Query
from pydantic import BaseModel, Field
from sqlalchemy import DateTime, ForeignKey, Integer, String, Text, UniqueConstraint, Float, Boolean, func, case, select
from sqlalchemy.orm import Mapped, mapped_column, Session

from .main import (Base, app, get_db, current_staff, Staff, Issue, IssueEvent, StaffAction,
    Vote, Building, StaffNotification, WorkerChat, dispatch_worker_list,
    dispatch_eligibility, wp_issue, CLOSED_STATUSES, CATEGORY_IDS, check_rate, in_pilot_bounds)


def now_utc(): return datetime.now(timezone.utc)

from .utc_utils import as_utc as aware


class SmartIssuePolicy(Base):
    __tablename__ = 'smart_issue_policies'
    issue_id: Mapped[int] = mapped_column(ForeignKey('issues.id'), primary_key=True)
    priority: Mapped[str] = mapped_column(String(16), default='AUTO')
    due_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    updated_by: Mapped[int | None] = mapped_column(ForeignKey('staff.id'), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)


class SmartSlaAlert(Base):
    __tablename__ = 'smart_sla_alerts'
    __table_args__ = (UniqueConstraint('issue_id', 'stage', name='uq_smart_sla_issue_stage'),)
    id: Mapped[int] = mapped_column(primary_key=True)
    issue_id: Mapped[int] = mapped_column(ForeignKey('issues.id'), index=True)
    stage: Mapped[str] = mapped_column(String(12))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)


class SmartOfflineReceipt(Base):
    __tablename__ = 'smart_offline_receipts'
    __table_args__ = (UniqueConstraint('staff_id', 'client_id', name='uq_smart_offline_idempotency'),)
    id: Mapped[int] = mapped_column(primary_key=True)
    staff_id: Mapped[int] = mapped_column(ForeignKey('staff.id'), index=True)
    issue_id: Mapped[int] = mapped_column(ForeignKey('issues.id'))
    client_id: Mapped[str] = mapped_column(String(36))
    body_hash: Mapped[str] = mapped_column(String(64))
    chat_id: Mapped[int] = mapped_column(ForeignKey('worker_chat_messages.id'))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)


class SmartPushSubscription(Base):
    __tablename__ = 'smart_push_subscriptions'
    id: Mapped[int] = mapped_column(primary_key=True)
    staff_id: Mapped[int] = mapped_column(ForeignKey('staff.id'), index=True)
    endpoint: Mapped[str] = mapped_column(String(1024), unique=True)
    p256dh: Mapped[str] = mapped_column(String(256))
    auth: Mapped[str] = mapped_column(String(256))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)


class SmartPushOutbox(Base):
    __tablename__ = 'smart_push_outbox'
    id: Mapped[int] = mapped_column(primary_key=True)
    staff_id: Mapped[int] = mapped_column(ForeignKey('staff.id'), index=True)
    issue_id: Mapped[int | None] = mapped_column(ForeignKey('issues.id'), nullable=True)
    title: Mapped[str] = mapped_column(String(90))
    message: Mapped[str] = mapped_column(String(250))
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)


def ensure_admin(staff):
    if staff.role != 'admin': raise HTTPException(403, 'Faqat administrator uchun')


def vote_count(db, issue_id):
    return db.scalar(select(func.count(Vote.id)).where(Vote.issue_id == issue_id)) or 0

CRITICAL_CATEGORIES = {'electricity', 'pipes', 'heating', 'lift', 'cold_water', 'hot_water'}

def suggested_priority(issue: Issue, n: int) -> str:
    if n >= 10: return 'HIGH'
    if n >= 5 or issue.category in CRITICAL_CATEGORIES: return 'HIGH'
    return 'NORMAL'


def issue_sla(issue, db, votes=None):
    policy = db.get(SmartIssuePolicy, issue.id)
    count = vote_count(db, issue.id) if votes is None else votes
    level = policy.priority if policy and policy.priority != 'AUTO' else suggested_priority(issue, count)
    deadline = aware(policy.due_at) if policy else None
    delta = int((deadline - now_utc()).total_seconds()) if deadline else None
    stage = ('closed' if issue.status in CLOSED_STATUSES else
        'overdue' if delta is not None and delta <= 0 else
        'warning' if delta is not None and delta < 3600 * 2 else 'normal')
    return {'priority':level, 'policy':policy.priority if policy else 'AUTO',
        'votes':count, 'due_at':deadline.isoformat() if deadline else None,
        'remaining_seconds':delta, 'sla_state':stage}


def score_worker(worker:dict, issue:Issue):
    if not dispatch_eligibility(worker,issue): return None
    load = worker['open_tasks'] / max(worker['capacity'],1)
    zone = worker['zone'].strip().casefold()
    score = round(100 - 45*load + (10 if zone else 0), 1)
    return {'id':worker['id'],'name':worker['name'],'score':score,
            'open_tasks':worker['open_tasks'],'capacity':worker['capacity'],
            'reasons':['yo‘nalishi mos','navbatchilik faol',
              'hudud mos' if zone else 'hudud cheklovi yo‘q',f"bandlik {worker['open_tasks']}/{worker['capacity']}"]}


@app.get('/api/staff/smart/dispatch/{issue_id}')
def smart_dispatch(issue_id:int, staff:Staff=Depends(current_staff), db:Session=Depends(get_db)):
    ensure_admin(staff)
    issue=db.get(Issue,issue_id)
    if issue is None: raise HTTPException(404,'Murojaat topilmadi')
    allowed=(issue.assigned_to is None and issue.status not in CLOSED_STATUSES and
        issue.status not in ('IN_PROGRESS','PENDING_REVIEW'))
    people=[score_worker(w,issue) for w in dispatch_worker_list(db)] if allowed else []
    people=sorted((p for p in people if p),key=lambda x:(-x['score'],x['id']))
    return {'issue_id':issue.id,'assignable':allowed,'candidates':people[:10],
        'sla':issue_sla(issue,db),'confirmation_required':True}


class SmartPolicyUpdate(BaseModel):
    priority: Literal['AUTO','CRITICAL','HIGH','NORMAL','LOW'] = 'AUTO'
    due_hours: int | None = Field(default=None,ge=1,le=720)
    clear_deadline: bool = False


@app.put('/api/staff/smart/issues/{issue_id}/policy')
def set_policy(issue_id:int, data:SmartPolicyUpdate, staff:Staff=Depends(current_staff), db:Session=Depends(get_db)):
    ensure_admin(staff)
    issue=db.get(Issue,issue_id)
    if not issue: raise HTTPException(404, 'Murojaat topilmadi')
    if data.clear_deadline and data.due_hours is not None:
        raise HTTPException(422,'Muddatni bir vaqtning o‘zida tozalash va belgilash mumkin emas')
    row=db.get(SmartIssuePolicy,issue_id)
    if row is None:
        row=SmartIssuePolicy(issue_id=issue_id);db.add(row)
    row.priority=data.priority
    if data.clear_deadline: row.due_at=None
    elif data.due_hours: row.due_at=now_utc()+timedelta(hours=data.due_hours)
    row.updated_by=staff.id;row.updated_at=now_utc()
    # A changed deadline should permit a new warning, not endlessly repeat the old one.
    if data.clear_deadline or data.due_hours:
        for alert in db.query(SmartSlaAlert).filter(SmartSlaAlert.issue_id==issue_id).all(): db.delete(alert)
    db.add(IssueEvent(issue_id=issue.id,status=issue.status,actor='admin',
         message='Ustuvorlik/SLA sozlamasi yangilandi'))
    db.commit()
    return issue_sla(issue,db)


def queue_push(db:Session, issue:Issue,staff_ids:list[int],message:str):
    for sid in set(staff_ids):
        db.add(SmartPushOutbox(staff_id=sid,issue_id=issue.id,title='BINO SIGNAL',message=message[:250]))


def generate_sla_alerts(db:Session):
    """Idempotent SLA warnings; safe to call repeatedly. Real periodic execution is optional."""
    policies=db.scalars(select(SmartIssuePolicy).where(SmartIssuePolicy.due_at.is_not(None))).all()
    generated=0
    for pol in policies:
        issue=db.get(Issue,pol.issue_id)
        if issue is None or issue.status in CLOSED_STATUSES:continue
        remaining=(aware(pol.due_at)-now_utc()).total_seconds()
        stage='overdue' if remaining <= 0 else 'warning' if remaining<=7200 else None
        if not stage or db.scalar(select(SmartSlaAlert.id).where(
                SmartSlaAlert.issue_id==issue.id,SmartSlaAlert.stage==stage)):continue
        # The unique DB constraint prevents duplicate notifications when concurrent schedulers race.
        db.add(SmartSlaAlert(issue_id=issue.id,stage=stage))
        recipients={i for (i,) in db.execute(select(Staff.id).where(
          Staff.role=='admin',Staff.is_active.is_(True))).all()}
        if issue.assigned_to: recipients.add(issue.assigned_to)
        for sid in recipients:
            db.add(StaffNotification(staff_id=sid,issue_id=issue.id,
                text=f"⏱️ {issue.code}: {'muddati o‘tdi' if stage=='overdue' else 'muddati yaqinlashdi'}"))
            queue_push(db,issue,[sid],f"{issue.code}: SLA {stage}")
        generated+=1
    if generated:db.commit()
    return generated


@app.get('/api/staff/smart/overview')
def smart_overview(staff:Staff=Depends(current_staff),db:Session=Depends(get_db)):
    ensure_admin(staff)
    generate_sla_alerts(db)
    issues=db.scalars(select(Issue).order_by(Issue.created_at.desc()).limit(250)).all()
    result=[]
    for issue in issues:
        if issue.status in CLOSED_STATUSES:continue
        result.append({'id':issue.id,'code':issue.code,'title':issue.title[:120],
          'category':issue.category,'status':issue.status,'address':issue.address[:180],
          'assigned_to':issue.assigned_to,**issue_sla(issue,db)})
    priority_order={'CRITICAL':0,'HIGH':1,'NORMAL':2,'LOW':3}
    result.sort(key=lambda x:(0 if x['sla_state']=='overdue' else 1,
             priority_order.get(x['priority'],4),x['due_at'] or '9999'))
    return {'issues':result[:100], 'total_open_displayed':len(result),
        'overdue':sum(i['sla_state']=='overdue' for i in result),
        'warnings':sum(i['sla_state']=='warning' for i in result)}


@app.get('/api/staff/smart/city/heatmap')
def city_heatmap(staff:Staff=Depends(current_staff),db:Session=Depends(get_db),
      category:str='',status:str='',cell_m:float=Query(default=300,ge=100,le=1000)):
    ensure_admin(staff)
    if category and category not in CATEGORY_IDS:raise HTTPException(422,'Kategoriya noto‘g‘ri')
    if status and status not in {'NEW','REVIEWING','FORWARDED','IN_PROGRESS','PENDING_REVIEW','RESOLVED','REJECTED'}:
        raise HTTPException(422,'Holat noto‘g‘ri')
    query=select(Issue.lat,Issue.lng).where(Issue.lat.is_not(None),Issue.lng.is_not(None))
    if category:query=query.where(Issue.category==category)
    if status:query=query.where(Issue.status==status)
    # Aggregate locations into cells, never send reporter phone or exact address.
    cells={};total=0
    for lat,lon in db.execute(query.limit(10000)):
        if lat is None or lon is None or not in_pilot_bounds(lat, lon):continue
        lat_step=cell_m/111_200
        lon_step=cell_m/(111_200*max(0.1,math.cos(math.radians(lat))))
        a=round((math.floor(lat/lat_step)+.5)*lat_step,5)
        b=round((math.floor(lon/lon_step)+.5)*lon_step,5)
        cells[(a,b)]=cells.get((a,b),0)+1;total+=1
    return {'cells':[{'lat':a,'lng':b,'count':n} for (a,b),n in sorted(cells.items())],
       'total':total,'cell_m':cell_m,'coordinates_approximate':True}


@app.get('/api/staff/smart/city/buildings')
def building_history(staff:Staff=Depends(current_staff),db:Session=Depends(get_db),
         limit:int=Query(default=60,ge=1,le=150)):
    ensure_admin(staff)
    rows=db.execute(select(Building.id,Building.name,Building.street,Building.number,
       func.count(Issue.id),func.sum(case((Issue.status=='RESOLVED',1),else_=0))
       ).outerjoin(Issue,Issue.building_id==Building.id)
        .group_by(Building.id).order_by(func.count(Issue.id).desc()).limit(limit)).all()
    return {'buildings':[{'id':bid,'name':name,'street':street,'number':number,
        'total':total,'resolved':resolved or 0} for bid,name,street,number,total,resolved in rows]}


@app.get('/api/staff/smart/city/buildings/{building_id}')
def building_details(building_id:int,staff:Staff=Depends(current_staff),db:Session=Depends(get_db)):
    ensure_admin(staff)
    building=db.get(Building,building_id)
    if not building:raise HTTPException(404,'Bino topilmadi')
    issues=db.scalars(select(Issue).where(Issue.building_id==building_id).order_by(
              Issue.created_at.desc()).limit(100)).all()
    return {'building':{'id':building.id,'name':building.name,'street':building.street,
                        'number':building.number},
            'issues':[{'code':i.code,'category':i.category,'status':i.status,
                       'created_at':i.created_at.isoformat()} for i in issues]}



@app.get('/api/staff/smart/offline/tasks')
def offline_task_codes(staff:Staff=Depends(current_staff),db:Session=Depends(get_db)):
    if staff.role!='worker': raise HTTPException(403,'Faqat ijrochi uchun')
    from .main import accessible_worker_issues
    tasks=db.scalars(select(Issue).where(accessible_worker_issues(db,staff.id),
             Issue.status.not_in(CLOSED_STATUSES)).order_by(Issue.created_at.desc()).limit(150)).all()
    return {'staff_id':staff.id, 'tasks':[{'id':i.id,'code':i.code} for i in tasks]}

class OfflineNote(BaseModel):
    issue_id:int=Field(ge=1)
    client_id:str=Field(min_length=36,max_length=36)
    message:str=Field(min_length=10,max_length=600)


@app.post('/api/staff/smart/offline/notes',status_code=201)
def submit_offline_note(data:OfflineNote,staff:Staff=Depends(current_staff),db:Session=Depends(get_db)):
    if staff.role != 'worker':
        raise HTTPException(403, 'Oflayn qaydni faqat ijrochi xodim yuboradi')
    try: normalized_id=str(UUID(data.client_id))
    except ValueError:raise HTTPException(422,'Qayd ID xato')
    text=' '.join(data.message.split())
    if len(text)<10:raise HTTPException(422,'Qayd kamida 10 belgi bo‘lsin')
    issue=wp_issue(data.issue_id,staff,db,write=True)
    if issue.status in CLOSED_STATUSES or issue.status == 'PENDING_REVIEW':
        raise HTTPException(409,'Yakunlangan yoki tekshiruvdagi vazifaga qayd qo‘shib bo‘lmaydi')
    signature=hashlib.sha256(f'{data.issue_id}:{text}'.encode()).hexdigest()
    old=db.scalar(select(SmartOfflineReceipt).where(
      SmartOfflineReceipt.staff_id==staff.id,SmartOfflineReceipt.client_id==normalized_id))
    if old:
        if old.issue_id != data.issue_id or old.body_hash != signature:
            raise HTTPException(409,'Qayd ID boshqa matnga ishlatilgan')
        return {'ok':True,'duplicate':True,'message_id':old.chat_id}
    chat=WorkerChat(issue_id=data.issue_id,sender_id=staff.id,body='[Oflayn qayd] '+text)
    db.add(chat);db.flush()
    db.add(SmartOfflineReceipt(staff_id=staff.id,issue_id=data.issue_id,
             client_id=normalized_id,body_hash=signature,chat_id=chat.id))
    db.add(StaffAction(staff_id=staff.id,issue_id=data.issue_id,
             action='OFFLINE_NOTE',note=text[:500]))
    try:
        db.commit()
    except Exception as exc:
        from sqlalchemy.exc import IntegrityError
        db.rollback()
        if not isinstance(exc, IntegrityError): raise
        previous=db.scalar(select(SmartOfflineReceipt).where(
          SmartOfflineReceipt.staff_id==staff.id,SmartOfflineReceipt.client_id==normalized_id))
        if previous and previous.body_hash==signature and previous.issue_id==data.issue_id:
            return {'ok':True,'duplicate':True,'message_id':previous.chat_id}
        raise HTTPException(409,'Qayd takrorlandi yoki ID band')
    return {'ok':True,'duplicate':False,'message_id':chat.id}


def norm_address(value:str)->str:
    return re.sub(r'\s+',' ',re.sub(r'[^\w\s]', ' ',value.casefold())).strip()[:120]

def distance_m(a,b,c,d):
    dx=math.radians(d-b)*math.cos(math.radians((a+c)/2))
    dy=math.radians(c-a)
    return 6371000*math.hypot(dx,dy)


def find_similar(db,category:str,address:str,building_id:int|None,lat:float|None,lng:float|None,title:str,limit=5):
    if category not in CATEGORY_IDS:return []
    recent=now_utc()-timedelta(days=30)
    q=select(Issue).where(Issue.category==category,Issue.status.not_in(CLOSED_STATUSES),
                   Issue.created_at>=recent).order_by(Issue.created_at.desc()).limit(350)
    candidates=[]
    title_words=set(w for w in norm_address(title).split() if len(w)>3)
    for i in db.scalars(q):
        strong=bool(building_id and i.building_id==building_id)
        dist=distance_m(lat,lng,i.lat,i.lng) if None not in (lat,lng,i.lat,i.lng) else None
        same=norm_address(address)==norm_address(i.address) and len(norm_address(address))>=7
        close=dist is not None and dist<=250
        if not (strong or close or same):continue
        common=title_words & set(norm_address(i.title).split())
        if not (strong or len(common)>=1 or (same and not title_words)):
            continue
        candidates.append({'id':i.id,'code':i.code,'address':i.address,'title':i.title[:150],
            'status':i.status,'votes':vote_count(db,i.id),
            'approx_distance_m':round(dist) if dist is not None else None})
        if len(candidates)>=limit:break
    return candidates


@app.get('/api/similar-issues')
def similar_issues(request:Request,category:str=Query(max_length=40),
        address:str=Query(default='',max_length=260),
        title:str=Query(default='',max_length=150),
        building_id:int|None=Query(default=None,ge=1),
        lat:float|None=None,lng:float|None=None,
        db:Session=Depends(get_db)):
    check_rate(request,'duplicate_suggestions',50,60)
    if (lat is None)!=(lng is None) or (lat is not None and not in_pilot_bounds(lat, lng)):
        raise HTTPException(422,'Koordinata xato')
    if building_id and not db.get(Building,building_id):raise HTTPException(422,'Bino mavjud emas')
    return {'similar':find_similar(db,category,address,building_id,lat,lng,title),
            'note':'Mavjud murojaatni tasdiqlashingiz mumkin; yangi muammo yuborish ham mumkin.'}


# Web Push: opt-in HTTPS, no secret returned from server, endpoint host allowlist
# prevents the server being tricked into contacting internal/private URLs.
ALLOWED_PUSH_HOSTS=('fcm.googleapis.com','updates.push.services.mozilla.com','notify.windows.com',
 'push.services.mozilla.com','web.push.apple.com','push.apple.com')

def valid_push_url(raw):
    if not isinstance(raw,str) or len(raw)>1024:return False
    try:
        parsed=urlparse(raw)
        hostname=(parsed.hostname or '').lower()
        return parsed.scheme=='https' and parsed.port in (None,443) and not parsed.username and not parsed.password and hostname in ALLOWED_PUSH_HOSTS
    except ValueError:
        return False

class PushSubscriptionIn(BaseModel):
    endpoint: str=Field(min_length=20,max_length=1024)
    p256dh: str=Field(min_length=30,max_length=256)
    auth: str=Field(min_length=8,max_length=256)

@app.get('/api/staff/smart/push/config')
def push_config(staff:Staff=Depends(current_staff)):
    key=os.getenv('WEBPUSH_VAPID_PUBLIC_KEY','')
    return {'available':bool(key and os.getenv('WEBPUSH_VAPID_PRIVATE_KEY')),'public_key':key}

@app.post('/api/staff/smart/push/subscribe')
def push_subscribe(body:PushSubscriptionIn,request:Request,
   staff:Staff=Depends(current_staff),db:Session=Depends(get_db)):
    check_rate(request,'push_subscribe',20,3600)
    if not valid_push_url(body.endpoint):raise HTTPException(422,'Push server manzili ruxsat etilmagan')
    if not os.getenv('WEBPUSH_VAPID_PUBLIC_KEY') or not os.getenv('WEBPUSH_VAPID_PRIVATE_KEY'):
        raise HTTPException(503,'Web Push serverda sozlanmagan')
    stored=db.scalar(select(SmartPushSubscription).where(SmartPushSubscription.endpoint==body.endpoint))
    if stored and stored.staff_id!=staff.id:db.delete(stored);db.flush();stored=None
    if not stored:stored=SmartPushSubscription(staff_id=staff.id,endpoint=body.endpoint);db.add(stored)
    stored.p256dh=body.p256dh;stored.auth=body.auth
    db.commit();return {'ok':True}

@app.post('/api/staff/smart/push/unsubscribe')
def push_unsubscribe(body:PushSubscriptionIn,staff:Staff=Depends(current_staff),db:Session=Depends(get_db)):
    row=db.scalar(select(SmartPushSubscription).where(SmartPushSubscription.staff_id==staff.id,
                     SmartPushSubscription.endpoint==body.endpoint))
    if row:db.delete(row);db.commit()
    return {'ok':True}


def send_pending_push(db:Session):
    """Best-effort sender: retry failures, avoid sending if VAPID is absent."""
    private=os.getenv('WEBPUSH_VAPID_PRIVATE_KEY','')
    if not private or not os.getenv('WEBPUSH_VAPID_SUBJECT'):return 0
    try:from pywebpush import webpush,WebPushException
    except ImportError:return 0
    count=0
    for event in db.scalars(select(SmartPushOutbox).where(SmartPushOutbox.sent_at.is_(None))
                            .order_by(SmartPushOutbox.id).limit(30)):
        subscriptions=db.scalars(select(SmartPushSubscription).where(SmartPushSubscription.staff_id==event.staff_id)).all()
        sent=not subscriptions
        for sub in subscriptions:
            try:
                webpush(subscription_info={'endpoint':sub.endpoint,'keys':{'p256dh':sub.p256dh,'auth':sub.auth}},
                  data=json.dumps({'title':event.title,'body':event.message,'url':'/xodim'}),
                  vapid_private_key=private,vapid_claims={'sub':os.getenv('WEBPUSH_VAPID_SUBJECT')},ttl=3600)
                sent=True
            except WebPushException as exc:
                if getattr(getattr(exc,'response',None),'status_code',None) in (404,410):
                    db.delete(sub)
                # Keep event pending if temporary send failed.
        if sent:
            event.sent_at=now_utc();count+=1
    db.commit()
    return count


def periodic_jobs():
    """Single-process local pilot helper. Disable in multi-worker deployment (use external cron)."""
    import time
    from .main import SessionLocal
    while True:
        time.sleep(60)
        try:
            with SessionLocal() as db:
                generate_sla_alerts(db)
                send_pending_push(db)
        except Exception:
            import logging
            logging.getLogger('bino.smart').exception('smart periodic job failed')

if os.getenv('SMART_POLLING_WORKER','0')=='1' and not os.getenv('PYTEST_CURRENT_TEST'):
    # Only enable on one site process, not automatically in a multi-worker deployment.
    import threading
    @app.on_event('startup')
    def start_smart_worker():
        t=threading.Thread(target=periodic_jobs,name='bino-smart-worker',daemon=True)
        t.start()
