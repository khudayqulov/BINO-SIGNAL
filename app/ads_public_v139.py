"""BINO SIGNAL v139 — citizen advertising gallery and opt-in ad notifications.

Runs alongside v138 ADS Center. Ad push is separate from staff/task push.
Subscribers are anonymous browser endpoints, never citizen phone/profile records.
No push is sent without a subscriber's explicit browser opt-in AND an
authorized ADS admin's one-time announcement action.
"""
from __future__ import annotations

import json
import os
import re
from datetime import datetime, timezone
from pathlib import Path

from fastapi import Depends, HTTPException, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import DateTime, ForeignKey, Integer, String, UniqueConstraint, func, select
from sqlalchemy.orm import Mapped, Session, mapped_column


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class AdPushSubscriptionInput(BaseModel):
    endpoint: str = Field(min_length=20, max_length=1024)
    p256dh: str = Field(min_length=30, max_length=256)
    auth: str = Field(min_length=8, max_length=256)


class AdPushUnsubscribeInput(BaseModel):
    endpoint: str = Field(min_length=20, max_length=1024)


def install(*, app, Base, Campaign, Staff, get_db, require_ads_admin,
            check_rate, today, web_root: Path):
    # Only model the opt-in device endpoint. No citizen identity, browsing
    # activity, GPS or phone number is stored in the advertising system.
    class AdBrowserPushSubscriber(Base):
        __tablename__ = 'ads_push_subscribers_v139'
        id: Mapped[int] = mapped_column(primary_key=True)
        endpoint: Mapped[str] = mapped_column(String(1024), unique=True, index=True)
        p256dh: Mapped[str] = mapped_column(String(256))
        auth: Mapped[str] = mapped_column(String(256))
        created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
        revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    class AdPushAnnouncement(Base):
        __tablename__ = 'ads_push_announcements_v139'
        id: Mapped[int] = mapped_column(primary_key=True)
        campaign_id: Mapped[int] = mapped_column(ForeignKey('ads_campaigns_v138.id'), unique=True)
        actor_id: Mapped[int] = mapped_column(ForeignKey('staff.id'))
        created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)

    class AdPushDelivery(Base):
        __tablename__ = 'ads_push_deliveries_v139'
        __table_args__ = (
            UniqueConstraint('announcement_id', 'subscriber_id',
                             name='uq_ads_push_announcement_subscriber_v139'),
        )
        id: Mapped[int] = mapped_column(primary_key=True)
        announcement_id: Mapped[int] = mapped_column(
            ForeignKey('ads_push_announcements_v139.id'), index=True)
        subscriber_id: Mapped[int] = mapped_column(
            ForeignKey('ads_push_subscribers_v139.id'), index=True)
        attempts: Mapped[int] = mapped_column(Integer, default=0)
        sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
        failed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    def is_running(campaign) -> bool:
        return (campaign is not None and campaign.status == 'active'
                and campaign.start_date <= today() <= campaign.end_date)

    def is_push_configured() -> bool:
        return bool(os.getenv('WEBPUSH_VAPID_PUBLIC_KEY')
                    and os.getenv('WEBPUSH_VAPID_PRIVATE_KEY')
                    and os.getenv('WEBPUSH_VAPID_SUBJECT'))

    @app.get('/reklamalar', include_in_schema=False)
    def ads_public_page():
        return FileResponse(
            web_root / 'ads-public-v139.html',
            headers={'Cache-Control': 'no-store'},
        )

    @app.get('/api/ads/public/list', include_in_schema=False)
    def public_ad_list(request: Request, db: Session = Depends(get_db)):
        check_rate(request, 'ads_v139_list', 120, 60)
        rows = db.scalars(
            select(Campaign).where(
                Campaign.status == 'active',
                Campaign.start_date <= today(),
                Campaign.end_date >= today(),
            ).order_by(Campaign.id.desc()).limit(40)
        ).all()
        # Never return advertiser contact details, raw target URL or finance.
        return {
            'items': [
                {
                    'id': c.id, 'title': c.title, 'description': c.description,
                    'image_url': c.image_url if re.fullmatch(
                        r'/ads/media/[a-f0-9]{32}\.webp', c.image_url or '') else '',
                    'click_url': '/ads/go/' + str(c.id),
                    'end_date': c.end_date.isoformat(),
                }
                for c in rows
            ]
        }

    @app.get('/api/ads/push/config', include_in_schema=False)
    def ads_push_config():
        return {
            'available': is_push_configured(),
            'public_key': os.getenv('WEBPUSH_VAPID_PUBLIC_KEY', '')
                          if is_push_configured() else '',
        }

    @app.post('/api/ads/push/subscribe', include_in_schema=False)
    def ads_push_subscribe(data: AdPushSubscriptionInput,
                           request: Request, db: Session = Depends(get_db)):
        check_rate(request, 'ads_v139_subscribe', 12, 3600)
        if not is_push_configured():
            raise HTTPException(503, 'Reklama push xabarlari hali sozlanmagan')
        # Reuse the existing strict allowed push-service hosts used for staff.
        from .smart_features import valid_push_url
        if not valid_push_url(data.endpoint):
            raise HTTPException(422, 'Push xizmati manzili ruxsat etilmagan')
        if not re.fullmatch(r'[A-Za-z0-9_-]{30,256}', data.p256dh):
            raise HTTPException(422, 'Push kaliti noto‘g‘ri')
        if not re.fullmatch(r'[A-Za-z0-9_-]{8,256}', data.auth):
            raise HTTPException(422, 'Push auth qiymati noto‘g‘ri')
        row = db.scalar(select(AdBrowserPushSubscriber).where(
            AdBrowserPushSubscriber.endpoint == data.endpoint))
        if row is None:
            row = AdBrowserPushSubscriber(endpoint=data.endpoint)
            db.add(row)
        row.p256dh = data.p256dh
        row.auth = data.auth
        row.revoked_at = None
        db.commit()
        return {'ok': True, 'enabled': True}

    @app.post('/api/ads/push/unsubscribe', include_in_schema=False)
    def ads_push_unsubscribe(data: AdPushUnsubscribeInput,
                             request: Request, db: Session = Depends(get_db)):
        check_rate(request, 'ads_v139_unsubscribe', 15, 3600)
        row = db.scalar(select(AdBrowserPushSubscriber).where(
            AdBrowserPushSubscriber.endpoint == data.endpoint))
        if row:
            # Cancel all unsent deliveries before dropping the opt-in.
            for delivery in db.scalars(select(AdPushDelivery).where(
                    AdPushDelivery.subscriber_id == row.id)).all():
                db.delete(delivery)
            db.delete(row)
            db.commit()
        return {'ok': True, 'enabled': False}

    @app.post('/api/ads/admin/push/announce/{campaign_id}')
    def send_ad_announcement(campaign_id: int, request: Request,
                             staff: Staff = Depends(require_ads_admin),
                             db: Session = Depends(get_db)):
        check_rate(request, 'ads_v139_admin_announce', 6, 3600)
        if not is_push_configured():
            raise HTTPException(503, 'Serverda VAPID Web Push sozlanmagan')
        campaign = db.get(Campaign, campaign_id)
        if not is_running(campaign):
            raise HTTPException(409, 'Faqat hozir saytda faol reklamaga push yuborish mumkin')
        already = db.scalar(select(AdPushAnnouncement).where(
            AdPushAnnouncement.campaign_id == campaign_id))
        if already:
            raise HTTPException(409, 'Bu reklama uchun push avval yuborishga tayyorlangan')
        subscribed = db.scalars(select(AdBrowserPushSubscriber.id)
                                .where(AdBrowserPushSubscriber.revoked_at.is_(None))
                                .order_by(AdBrowserPushSubscriber.id)
                                .limit(10001)).all()
        if not subscribed:
            raise HTTPException(409, 'Hozircha pushga rozilik bergan foydalanuvchilar yo‘q')
        if len(subscribed) > 10000:
            raise HTTPException(503, 'Push auditoriyasi juda katta; navbatni qismlarga ajratish kerak')
        ann = AdPushAnnouncement(campaign_id=campaign.id, actor_id=staff.id)
        db.add(ann)
        db.flush()
        db.add_all([
            AdPushDelivery(announcement_id=ann.id, subscriber_id=sid)
            for sid in subscribed
        ])
        db.commit()
        return {'ok': True, 'queued': len(subscribed),
                'detail': 'Reklama xabari rozilik bergan qurilmalarga navbatga qo‘yildi'}

    @app.get('/api/ads/admin/push/status')
    def ad_push_status(staff: Staff = Depends(require_ads_admin),
                       db: Session = Depends(get_db)):
        waiting = db.scalar(select(func.count(AdPushDelivery.id)).where(
            AdPushDelivery.sent_at.is_(None),
            AdPushDelivery.failed_at.is_(None),
        )) or 0
        success = db.scalar(select(func.count(AdPushDelivery.id)).where(
            AdPushDelivery.sent_at.is_not(None),
        )) or 0
        return {
            'configured': is_push_configured(),
            'subscribers': db.scalar(select(func.count(AdBrowserPushSubscriber.id)).where(
                AdBrowserPushSubscriber.revoked_at.is_(None))) or 0,
            'queued': waiting,
            'sent': success,
        }

    def process_pending(db: Session, batch: int = 30) -> int:
        """Called explicitly from a single, scheduled worker after deployment.

        A successful push service response means accepted for delivery, not that
        the person saw the notification. No private data is sent to the browser.
        """
        if not is_push_configured():
            return 0
        try:
            from pywebpush import webpush, WebPushException
        except ImportError:
            return 0
        deliveries = db.scalars(select(AdPushDelivery).where(
            AdPushDelivery.sent_at.is_(None),
            AdPushDelivery.failed_at.is_(None),
            AdPushDelivery.attempts < 3,
        ).order_by(AdPushDelivery.id).limit(max(1, min(batch, 50)))).all()
        count = 0
        for entry in deliveries:
            subscription = db.get(AdBrowserPushSubscriber, entry.subscriber_id)
            announcement = db.get(AdPushAnnouncement, entry.announcement_id)
            campaign = db.get(Campaign, announcement.campaign_id) if announcement else None
            if not subscription or subscription.revoked_at is not None or not is_running(campaign):
                entry.failed_at = utc_now()
                continue
            entry.attempts += 1
            try:
                webpush(
                    subscription_info={
                        'endpoint': subscription.endpoint,
                        'keys': {'p256dh': subscription.p256dh, 'auth': subscription.auth},
                    },
                    data=json.dumps({
                        'kind': 'ads',
                        'title': 'BINO SIGNAL · Reklama',
                        'body': ('Zarafshondagi yangi reklama: ' + campaign.title)[:180],
                        'url': '/reklamalar',
                    }, ensure_ascii=False),
                    vapid_private_key=os.environ['WEBPUSH_VAPID_PRIVATE_KEY'],
                    vapid_claims={'sub': os.environ['WEBPUSH_VAPID_SUBJECT']},
                    ttl=3600,
                )
                entry.sent_at = utc_now()
                count += 1
            except WebPushException as exc:
                if getattr(getattr(exc, 'response', None), 'status_code', None) in (404, 410):
                    # Dead browser endpoint, never retry.
                    subscription.revoked_at = utc_now()
                    entry.failed_at = utc_now()
                elif entry.attempts >= 3:
                    entry.failed_at = utc_now()
            except (ValueError, KeyError):
                entry.failed_at = utc_now()
        db.commit()
        return count

    return {'Subscription': AdBrowserPushSubscriber,
            'Announcement': AdPushAnnouncement,
            'Delivery': AdPushDelivery,
            'process_pending': process_pending}
