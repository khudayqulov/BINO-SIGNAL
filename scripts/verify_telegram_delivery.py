"""Send a single labelled security test using the installed bot outbox."""
import time

from sqlalchemy import select

from app.main import SecurityAlert, SessionLocal, Staff, StaffTelegramLink


def main() -> None:
    with SessionLocal() as db:
        if db.get_bind().dialect.name != 'postgresql':
            raise SystemExit('PostgreSQL required')
        recipients = db.scalars(select(Staff.id).join(StaffTelegramLink).where(
            Staff.is_active.is_(True), Staff.role == 'admin', StaffTelegramLink.chat_id > 0)).all()
        if len(recipients) != 1:
            raise SystemExit(f'Linked admins — {len(recipients)}. No test sent.')
        alert = SecurityAlert(staff_id=recipients[0],
                              text='✅ BINO SIGNAL · Xavfsizlik bildirishnomasi sinovi. Bu sinov xabari.')
        db.add(alert)
        db.flush()
        key = alert.id
        db.commit()
    for _ in range(30):
        time.sleep(3)
        with SessionLocal() as db:
            row = db.get(SecurityAlert, key)
            if row and row.delivered_at:
                print('TELEGRAM API OK')
                return
    raise SystemExit('TELEGRAM PENDING — check bot service, do not repeat immediately')


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        raise SystemExit('TELEGRAM CHECK FAILED — ' + type(error).__name__) from None
