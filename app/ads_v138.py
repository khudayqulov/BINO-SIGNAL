"""BINO SIGNAL v138: isolated local advertisements, accounting and reporting.

A dedicated ads_admin uses the existing Staff/StaffToken storage, but is deliberately
rejected by current_staff() in app.main. All ads-admin endpoints enforce this role
again server-side. No citizen/issue data is queried or exposed here.
"""
from __future__ import annotations

import csv
import hashlib
import hmac
import io
import ipaddress
import re
import secrets
from datetime import date, datetime, timezone, timedelta
from pathlib import Path
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import Depends, File, Header, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, RedirectResponse, Response, StreamingResponse
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy import BigInteger, Date, DateTime, ForeignKey, Integer, String, Text, func, select, update
from sqlalchemy.orm import Mapped, Session, mapped_column
from PIL import Image, ImageOps, UnidentifiedImageError


def _today() -> date:
    try:
        return datetime.now(ZoneInfo('Asia/Tashkent')).date()
    except ZoneInfoNotFoundError:
        return datetime.now(timezone(timedelta(hours=5))).date()


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _safe_link(value: str) -> str:
    value = value.strip()
    parsed = urlsplit(value)
    if len(value) > 500 or parsed.scheme != 'https' or not parsed.hostname or parsed.username or parsed.password:
        raise ValueError("Faqat haqiqiy HTTPS reklama havolasi qabul qilinadi")
    try:
        port = parsed.port
    except ValueError:
        raise ValueError('Noto‘g‘ri HTTPS port')
    if port not in (None, 443):
        raise ValueError("Noodatiy portdagi havolalar qabul qilinmaydi")
    try:
        ipaddress.ip_address(parsed.hostname)
    except ValueError:
        pass
    else:
        raise ValueError("IP manzilga olib boruvchi reklama havolasi qabul qilinmaydi")
    if '.' not in parsed.hostname or parsed.hostname.lower().endswith(('.local', '.internal', '.localhost')) or any(ch.isspace() for ch in value):
        raise ValueError("Noto‘g‘ri domen")
    return value


_IMAGE_PATH = re.compile(r'^/ads/media/[a-f0-9]{32}\.webp$')


class AdvertiserCreate(BaseModel):
    name: str = Field(min_length=2, max_length=150)
    contact_name: str = Field(default='', max_length=100)
    contact_phone: str = Field(default='', max_length=40)
    notes: str = Field(default='', max_length=500)


class CampaignCreate(BaseModel):
    advertiser_id: int = Field(gt=0)
    title: str = Field(min_length=2, max_length=110)
    description: str = Field(default='', max_length=280)
    target_url: str
    image_url: str = ''
    price_som: int = Field(ge=0, le=100_000_000_000)
    start_date: date
    end_date: date
    status: str = 'draft'

    @field_validator('target_url')
    @classmethod
    def validate_link(cls, value):
        return _safe_link(value)

    @field_validator('image_url')
    @classmethod
    def validate_image(cls, value):
        if value and not _IMAGE_PATH.fullmatch(value):
            raise ValueError('Rasm faqat ADS Center orqali yuklangan bo‘lishi kerak')
        return value

    @field_validator('status')
    @classmethod
    def validate_status(cls, value):
        if value not in ('draft', 'active', 'paused'):
            raise ValueError('Noto‘g‘ri holat')
        return value

    @model_validator(mode='after')
    def valid_dates(self):
        if self.end_date < self.start_date:
            raise ValueError('Tugash sanasi boshlanish sanasidan oldin bo‘lishi mumkin emas')
        return self


class CampaignState(BaseModel):
    status: str

    @field_validator('status')
    @classmethod
    def valid(cls, value):
        if value not in ('draft', 'active', 'paused'):
            raise ValueError('Noto‘g‘ri holat')
        return value


class PaymentCreate(BaseModel):
    campaign_id: int = Field(gt=0)
    amount_som: int = Field(gt=0, le=100_000_000_000)
    method: str = Field(default='bank', max_length=40)
    note: str = Field(default='', max_length=250)


class ExpenseCreate(BaseModel):
    amount_som: int = Field(gt=0, le=100_000_000_000)
    category: str = Field(default='other', max_length=60)
    note: str = Field(default='', max_length=250)


class LoginData(BaseModel):
    username: str = Field(min_length=1, max_length=100)
    password: str = Field(min_length=1, max_length=256)


def install(*, app, Base, Staff, StaffToken, get_db, hash_password, check_rate,
            web_root: Path, data_root: Path):
    class AdsAdvertiser(Base):
        __tablename__ = 'ads_advertisers_v138'
        id: Mapped[int] = mapped_column(primary_key=True)
        name: Mapped[str] = mapped_column(String(150))
        contact_name: Mapped[str] = mapped_column(String(100), default='')
        contact_phone: Mapped[str] = mapped_column(String(40), default='')
        notes: Mapped[str] = mapped_column(String(500), default='')
        created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)

    class AdsCampaign(Base):
        __tablename__ = 'ads_campaigns_v138'
        id: Mapped[int] = mapped_column(primary_key=True)
        advertiser_id: Mapped[int] = mapped_column(ForeignKey('ads_advertisers_v138.id'), index=True)
        title: Mapped[str] = mapped_column(String(110))
        description: Mapped[str] = mapped_column(String(280), default='')
        target_url: Mapped[str] = mapped_column(String(500))
        image_url: Mapped[str] = mapped_column(String(100), default='')
        price_som: Mapped[int] = mapped_column(BigInteger, default=0)
        start_date: Mapped[date] = mapped_column(Date)
        end_date: Mapped[date] = mapped_column(Date)
        status: Mapped[str] = mapped_column(String(15), default='draft', index=True)
        views: Mapped[int] = mapped_column(Integer, default=0)
        clicks: Mapped[int] = mapped_column(Integer, default=0)
        created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)

    class AdsPayment(Base):
        __tablename__ = 'ads_payments_v138'
        id: Mapped[int] = mapped_column(primary_key=True)
        campaign_id: Mapped[int] = mapped_column(ForeignKey('ads_campaigns_v138.id'), index=True)
        amount_som: Mapped[int] = mapped_column(BigInteger)
        method: Mapped[str] = mapped_column(String(40), default='bank')
        note: Mapped[str] = mapped_column(String(250), default='')
        created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
        created_by: Mapped[int] = mapped_column(ForeignKey('staff.id'))

    class AdsExpense(Base):
        __tablename__ = 'ads_expenses_v138'
        id: Mapped[int] = mapped_column(primary_key=True)
        amount_som: Mapped[int] = mapped_column(BigInteger)
        category: Mapped[str] = mapped_column(String(60), default='other')
        note: Mapped[str] = mapped_column(String(250), default='')
        created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
        created_by: Mapped[int] = mapped_column(ForeignKey('staff.id'))

    class AdsAudit(Base):
        __tablename__ = 'ads_audit_v138'
        id: Mapped[int] = mapped_column(primary_key=True)
        actor_id: Mapped[int] = mapped_column(ForeignKey('staff.id'))
        action: Mapped[str] = mapped_column(String(40))
        object_type: Mapped[str] = mapped_column(String(40))
        object_id: Mapped[int] = mapped_column(Integer)
        created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)

    def audit(db, actor, action, object_type, object_id):
        db.add(AdsAudit(actor_id=actor.id, action=action, object_type=object_type, object_id=object_id))

    def ads_admin(x_bino_ads_token: str | None = Header(default=None),
                  db: Session = Depends(get_db)):
        token = x_bino_ads_token or ''
        if len(token) < 20 or len(token) > 180:
            raise HTTPException(401, 'ADS Center ga kiring')
        session = db.get(StaffToken, hashlib.sha256(token.encode()).hexdigest())
        if not session:
            raise HTTPException(401, 'Sessiya mavjud emas')
        expiry = session.expires_at
        if expiry.tzinfo is None:
            expiry = expiry.replace(tzinfo=timezone.utc)
        if expiry <= _now():
            raise HTTPException(401, 'Sessiya muddati tugagan')
        staff = db.get(Staff, session.staff_id)
        if not staff or not staff.is_active or staff.role != 'ads_admin' or staff.must_change_password:
            raise HTTPException(403, 'Reklama administratoriga ruxsat talab qilinadi')
        return staff

    def campaign_json(c, db):
        advertiser = db.get(AdsAdvertiser, c.advertiser_id)
        paid = db.scalar(select(func.coalesce(func.sum(AdsPayment.amount_som), 0))
                         .where(AdsPayment.campaign_id == c.id)) or 0
        return {'id': c.id, 'advertiser_id': c.advertiser_id,
                'advertiser': advertiser.name if advertiser else '',
                'title': c.title, 'description': c.description, 'target_url': c.target_url,
                'image_url': c.image_url, 'price_som': c.price_som, 'paid_som': paid,
                'start_date': c.start_date.isoformat(), 'end_date': c.end_date.isoformat(),
                'status': c.status, 'views': c.views, 'clicks': c.clicks}

    def live_campaign(db, campaign_id=None):
        q = select(AdsCampaign).where(
            AdsCampaign.status == 'active',
            AdsCampaign.start_date <= _today(),
            AdsCampaign.end_date >= _today())
        if campaign_id is not None:
            q = q.where(AdsCampaign.id == campaign_id)
        else:
            q = q.order_by(func.random())
        return db.scalar(q.limit(1))

    @app.get('/ads-admin', include_in_schema=False)
    def ads_admin_page():
        return FileResponse(web_root / 'ads-admin-v138.html',
                            headers={'Cache-Control': 'no-store'})

    @app.post('/api/ads/admin/login')
    def ads_login(data: LoginData, request: Request, db: Session = Depends(get_db)):
        check_rate(request, 'ads_login_ip', 40, 300)
        check_rate(request, 'ads_login_user:' + hashlib.sha256(data.username.strip().casefold().encode()).hexdigest()[:16], 7, 300)
        staff = db.scalar(select(Staff).where(func.lower(Staff.username) == data.username.strip().casefold()))
        salt = staff.salt if staff else '0' * 32
        expected = staff.password_hash if staff else '0' * 64
        valid = hmac.compare_digest(hash_password(data.password, salt), expected)
        if not staff or not valid or not staff.is_active or staff.role != 'ads_admin':
            raise HTTPException(401, 'Login yoki parol noto‘g‘ri')
        if staff.must_change_password:
            raise HTTPException(403, 'Parolni ma’mur orqali yangilang')
        from datetime import timedelta
        token = secrets.token_urlsafe(32)
        db.add(StaffToken(token_hash=hashlib.sha256(token.encode()).hexdigest(),
                          staff_id=staff.id, expires_at=_now() + timedelta(hours=8)))
        db.commit()
        return {'token': token, 'username': staff.username, 'role': 'ads_admin'}

    @app.get('/api/ads/admin/me')
    def ads_me(staff=Depends(ads_admin)):
        return {'username': staff.username, 'role': staff.role}

    @app.post('/api/ads/admin/logout')
    def ads_logout(x_bino_ads_token: str | None = Header(default=None),
                   staff=Depends(ads_admin), db: Session = Depends(get_db)):
        session = db.get(StaffToken, hashlib.sha256(x_bino_ads_token.encode()).hexdigest())
        if session:
            db.delete(session)
            db.commit()
        return {'ok': True}

    @app.get('/api/ads/admin/dashboard')
    def ads_dashboard(staff=Depends(ads_admin), db: Session = Depends(get_db)):
        revenue = int(db.scalar(select(func.coalesce(func.sum(AdsPayment.amount_som), 0))) or 0)
        expenses = int(db.scalar(select(func.coalesce(func.sum(AdsExpense.amount_som), 0))) or 0)
        total = db.scalar(select(func.count(AdsCampaign.id))) or 0
        active = db.scalar(select(func.count(AdsCampaign.id)).where(
            AdsCampaign.status == 'active',
            AdsCampaign.start_date <= _today(), AdsCampaign.end_date >= _today())) or 0
        views, clicks = db.execute(select(
            func.coalesce(func.sum(AdsCampaign.views), 0),
            func.coalesce(func.sum(AdsCampaign.clicks), 0))).one()
        return {'revenue_som': revenue, 'expenses_som': expenses,
                'profit_som': revenue - expenses, 'campaigns_total': total,
                'campaigns_active': active, 'views': int(views), 'clicks': int(clicks)}

    @app.get('/api/ads/admin/advertisers')
    def advertisers(staff=Depends(ads_admin), db: Session = Depends(get_db)):
        return [{'id': x.id, 'name': x.name, 'contact_name': x.contact_name,
                 'contact_phone': x.contact_phone, 'notes': x.notes}
                for x in db.scalars(select(AdsAdvertiser).order_by(AdsAdvertiser.id.desc()).limit(300))]

    @app.post('/api/ads/admin/advertisers', status_code=201)
    def add_advertiser(data: AdvertiserCreate, staff=Depends(ads_admin),
                       db: Session = Depends(get_db)):
        ad = AdsAdvertiser(**data.model_dump())
        db.add(ad)
        db.flush()
        audit(db, staff, 'create', 'advertiser', ad.id)
        db.commit()
        return {'id': ad.id}

    @app.get('/api/ads/admin/campaigns')
    def campaigns(staff=Depends(ads_admin), db: Session = Depends(get_db)):
        rows = db.scalars(select(AdsCampaign).order_by(AdsCampaign.id.desc()).limit(300)).all()
        return [campaign_json(x, db) for x in rows]

    @app.post('/api/ads/admin/campaigns', status_code=201)
    def add_campaign(data: CampaignCreate, staff=Depends(ads_admin),
                     db: Session = Depends(get_db)):
        if not db.get(AdsAdvertiser, data.advertiser_id):
            raise HTTPException(404, 'Reklama beruvchi topilmadi')
        c = AdsCampaign(**data.model_dump())
        db.add(c)
        db.flush()
        audit(db, staff, 'create', 'campaign', c.id)
        db.commit()
        return {'id': c.id}

    @app.patch('/api/ads/admin/campaigns/{campaign_id}')
    def change_status(campaign_id: int, data: CampaignState, staff=Depends(ads_admin),
                      db: Session = Depends(get_db)):
        c = db.get(AdsCampaign, campaign_id)
        if not c:
            raise HTTPException(404, 'Kampaniya topilmadi')
        c.status = data.status
        audit(db, staff, 'status_' + data.status, 'campaign', c.id)
        db.commit()
        return {'ok': True}

    @app.post('/api/ads/admin/payments', status_code=201)
    def add_payment(data: PaymentCreate, staff=Depends(ads_admin),
                    db: Session = Depends(get_db)):
        if not db.get(AdsCampaign, data.campaign_id):
            raise HTTPException(404, 'Kampaniya topilmadi')
        p = AdsPayment(**data.model_dump(), created_by=staff.id)
        db.add(p)
        db.flush()
        audit(db, staff, 'payment', 'payment', p.id)
        db.commit()
        return {'id': p.id}

    @app.get('/api/ads/admin/payments')
    def payments(staff=Depends(ads_admin), db: Session = Depends(get_db)):
        rows = db.scalars(select(AdsPayment).order_by(AdsPayment.id.desc()).limit(300))
        return [{'id': x.id, 'campaign_id': x.campaign_id, 'amount_som': x.amount_som,
                 'method': x.method, 'note': x.note, 'created_at': x.created_at.isoformat()} for x in rows]

    @app.post('/api/ads/admin/expenses', status_code=201)
    def add_expense(data: ExpenseCreate, staff=Depends(ads_admin),
                    db: Session = Depends(get_db)):
        e = AdsExpense(**data.model_dump(), created_by=staff.id)
        db.add(e)
        db.flush()
        audit(db, staff, 'expense', 'expense', e.id)
        db.commit()
        return {'id': e.id}

    @app.get('/api/ads/admin/expenses')
    def expenses(staff=Depends(ads_admin), db: Session = Depends(get_db)):
        rows = db.scalars(select(AdsExpense).order_by(AdsExpense.id.desc()).limit(300))
        return [{'id': x.id, 'amount_som': x.amount_som,
                 'category': x.category, 'note': x.note, 'created_at': x.created_at.isoformat()}
                for x in rows]

    @app.get('/api/ads/admin/report.csv')
    def csv_report(staff=Depends(ads_admin), db: Session = Depends(get_db)):
        output = io.StringIO()
        writer = csv.writer(output)
        writer.writerow(['ID', 'Reklama', 'Biznes', 'Holat', 'Narx UZS',
                         'Tolangan UZS', 'Korinishi', 'Bosishlar'])
        def safe(value):
            s = str(value)
            return "'" + s if s.lstrip().startswith(('=', '+', '-', '@', '\t', '\r')) else s
        for c in db.scalars(select(AdsCampaign).order_by(AdsCampaign.id)):
            x = campaign_json(c, db)
            writer.writerow([safe(x[k]) for k in (
                'id', 'title', 'advertiser', 'status',
                'price_som', 'paid_som', 'views', 'clicks')])
        return StreamingResponse(iter([output.getvalue()]),
            media_type='text/csv; charset=utf-8',
            headers={'Content-Disposition': 'attachment; filename="bino_ads_v138.csv"',
                     'Cache-Control': 'no-store'})

    @app.post('/api/ads/admin/upload', status_code=201)
    async def upload_image(request: Request, media: UploadFile = File(...),
                           staff=Depends(ads_admin)):
        check_rate(request, 'ads_upload', 30, 300)
        if media.content_type not in ('image/jpeg', 'image/png', 'image/webp'):
            raise HTTPException(415, 'Faqat JPEG, PNG yoki WebP')
        raw = await media.read(3_000_001)
        if not raw or len(raw) > 3_000_000:
            raise HTTPException(413, 'Rasm 3 MB dan kichik bo‘lishi kerak')
        try:
            with Image.open(io.BytesIO(raw)) as img:
                if img.format not in ('JPEG', 'PNG', 'WEBP') or img.width * img.height > 12_000_000:
                    raise ValueError('Hajmi juda katta')
                img = ImageOps.exif_transpose(img)
                img.thumbnail((1200, 1200))
                image = img.convert('RGB')
                folder = data_root / 'ads-media'
                folder.mkdir(mode=0o700, parents=True, exist_ok=True)
                filename = secrets.token_hex(16) + '.webp'
                image.save(folder / filename, 'WEBP', quality=82)
        except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
            raise HTTPException(422, 'Rasmni qayta ishlashning iloji bo‘lmadi')
        return {'image_url': '/ads/media/' + filename}

    @app.get('/ads/media/{filename}', include_in_schema=False)
    def ad_media(filename: str):
        if not re.fullmatch(r'[a-f0-9]{32}\.webp', filename):
            raise HTTPException(404)
        path = data_root / 'ads-media' / filename
        if not path.is_file():
            raise HTTPException(404)
        return FileResponse(path, media_type='image/webp',
                            headers={'X-Content-Type-Options': 'nosniff'})

    @app.get('/api/ads/public', include_in_schema=False)
    def public_ad(request: Request, db: Session = Depends(get_db)):
        check_rate(request, 'ads_public', 360, 60)
        c = live_campaign(db)
        if not c:
            return Response(content='{}', media_type='application/json',
                            headers={'Cache-Control': 'no-store'})
        # Views count successful ad responses, not unique visitors. Atomic SQL
        # prevents overlapping requests from overwriting each other's counts.
        db.execute(update(AdsCampaign).where(AdsCampaign.id == c.id)
                   .values(views=AdsCampaign.views + 1))
        db.commit()
        from fastapi.responses import JSONResponse
        return JSONResponse({'id': c.id, 'title': c.title,
                             'description': c.description, 'image_url': c.image_url,
                             'click_url': '/ads/go/' + str(c.id)},
                            headers={'Cache-Control': 'no-store'})

    @app.get('/ads/go/{campaign_id}', include_in_schema=False)
    def ad_click(campaign_id: int, request: Request, db: Session = Depends(get_db)):
        check_rate(request, 'ads_click', 90, 60)
        c = live_campaign(db, campaign_id)
        if not c:
            raise HTTPException(404)
        # URL is validated on write; validate again against migrated/imported data.
        try:
            link = _safe_link(c.target_url)
        except ValueError:
            raise HTTPException(404)
        # Concurrent redirects must not lose clicks through ORM read/modify/write.
        db.execute(update(AdsCampaign).where(AdsCampaign.id == c.id)
                   .values(clicks=AdsCampaign.clicks + 1))
        db.commit()
        return RedirectResponse(link, status_code=302,
                                headers={'Cache-Control': 'no-store'})

    return {'Advertiser': AdsAdvertiser, 'Campaign': AdsCampaign,
            'Payment': AdsPayment, 'Expense': AdsExpense, 'Audit': AdsAudit,
            'require_ads_admin': ads_admin}
