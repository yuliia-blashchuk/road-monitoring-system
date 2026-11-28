"""Бізнес-логіка автентифікації: реєстрація водія, вхід, профіль (F-16, UC-01 «вхід»)."""

from fastapi import HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.enums import REQUIRED_CONSENTS, ConsentType, RoleCode
from app.core.security import create_access_token, hash_password, verify_password
from app.modules.admin.models import Contractor
from app.modules.audit import service as audit
from app.modules.users import repository as repo
from app.modules.users.models import User
from app.modules.users.schemas import (
    ConsentOut,
    ConsentStatsOut,
    ConsentStatusOut,
    RegisterRequest,
    TokenOut,
    UserOut,
)

INVALID_CREDENTIALS = "Невірний email або пароль"


async def register_driver(session: AsyncSession, data: RegisterRequest) -> User:
    """Створює акаунт водія і записи згоди. DQ-07: email унікальний."""
    if await repo.get_by_email(session, data.email):
        raise HTTPException(status.HTTP_409_CONFLICT, "Користувач з таким email уже існує")

    role = await repo.get_role(session, RoleCode.DRIVER)
    user = User(
        email=data.email,
        password_hash=hash_password(data.password),
        full_name=data.full_name,
        phone=data.phone,
        role_id=role.id,
    )
    try:
        await repo.add_user(session, user)
    except IntegrityError as exc:  # одночасна реєстрація з тим самим email
        await session.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "Користувач з таким email уже існує") from exc

    version = get_settings().consent_version
    for consent in await repo.add_consents(session, user, data.consents, version):
        audit.record(
            session,
            "CONSENT_GRANTED",
            actor_id=user.id,
            actor_role=role.code,
            entity_type="consent",
            entity_id=consent.id,
            new_value={"type": consent.type.value, "version": version},
        )
    await session.commit()
    await session.refresh(user)
    return user


async def login(session: AsyncSession, email: str, password: str) -> TokenOut:
    """Перевіряє пароль і видає JWT. Кожна спроба пишеться в AuditLog."""
    user = await repo.get_by_email(session, email)
    if not verify_password(password, user.password_hash if user else None):
        audit.record(
            session,
            "LOGIN_FAILED",
            actor_id=user.id if user else None,
            result="denied",
            new_value={"email": audit.mask_email(email.lower()), "reason": "bad_credentials"},
        )
        await session.commit()
        raise HTTPException(
            status.HTTP_401_UNAUTHORIZED,
            INVALID_CREDENTIALS,
            headers={"WWW-Authenticate": "Bearer"},
        )

    if not user.is_active:
        audit.record(
            session,
            "LOGIN_FAILED",
            actor_id=user.id,
            actor_role=user.role.code,
            result="denied",
            new_value={"reason": "inactive"},
        )
        await session.commit()
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Акаунт деактивовано")

    repo.touch_last_login(user)
    audit.record(session, "LOGIN_SUCCESS", actor_id=user.id, actor_role=user.role.code)
    await session.commit()

    token, expires_in = create_access_token(user.id, user.role.code)
    return TokenOut(access_token=token, expires_in=expires_in, role=user.role.code)


async def profile(session: AsyncSession, user: User) -> UserOut:
    consents = await repo.active_consents(session, user.id)
    # Назви служби й підрядника - щоб профіль показував їх, а не номери
    contractor = await session.get(Contractor, user.contractor_id) if user.contractor_id else None
    return UserOut(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        phone=user.phone,
        role=user.role.code,
        service_id=user.service_id,
        contractor_id=user.contractor_id,
        service_name=user.service.name if user.service else None,
        contractor_name=contractor.name if contractor else None,
        consents=[ConsentOut.model_validate(c) for c in consents],
    )


async def has_consent(session: AsyncSession, user: User, consent_type: ConsentType) -> bool:
    """Чинна згода: актуальна версія тексту і не відкликана (п. 3.5, is_active)."""
    version = get_settings().consent_version
    return any(
        c.type == consent_type and c.is_active(version)
        for c in await repo.active_consents(session, user.id)
    )


async def grant_consent(session: AsyncSession, user: User, consent_type: ConsentType) -> None:
    """Зберігає нову згоду і подію CONSENT_GRANTED (без commit)."""
    version = get_settings().consent_version
    (consent,) = await repo.add_consents(session, user, [consent_type], version)
    audit.record(
        session,
        "CONSENT_GRANTED",
        actor_id=user.id,
        actor_role=user.role.code,
        entity_type="consent",
        entity_id=consent.id,
        new_value={"type": consent_type.value, "version": version},
    )


# ---------- «Мої згоди» (KAN-65, п. 3.5) ----------

REQUIRED_CONSENT_REVOKE = (
    "Обов'язкову згоду не можна відкликати окремо: це запит на видалення акаунта (п. 3.7)"
)


async def my_consents(session: AsyncSession, user: User) -> list[ConsentStatusOut]:
    """Стан усіх п'яти типів згоди: і наданих, і ще не наданих."""
    version = get_settings().consent_version
    latest = await repo.latest_consents(session, user.id)
    result = []
    for consent_type in ConsentType:
        c = latest.get(consent_type)
        not_revoked = c is not None and c.revoked_at is None
        result.append(
            ConsentStatusOut(
                type=consent_type,
                required=consent_type in REQUIRED_CONSENTS,
                active=not_revoked and c.version == version,
                outdated=not_revoked and c.version != version,
                version=c.version if c else None,
                accepted_at=c.accepted_at if c else None,
                revoked_at=c.revoked_at if c else None,
            )
        )
    return result


async def grant_my_consent(
    session: AsyncSession, user: User, consent_type: ConsentType
) -> list[ConsentStatusOut]:
    """Надає згоду актуальної версії. Повторний виклик нічого не змінює."""
    version = get_settings().consent_version
    current = (await repo.latest_consents(session, user.id)).get(consent_type)
    if current is None or current.revoked_at is not None or current.version != version:
        await grant_consent(session, user, consent_type)
        await session.commit()
    return await my_consents(session, user)


async def revoke_my_consent(
    session: AsyncSession, user: User, consent_type: ConsentType
) -> list[ConsentStatusOut]:
    """Відкликає необов'язкову згоду; діє на наступні передачі даних одразу."""
    if consent_type in REQUIRED_CONSENTS:
        raise HTTPException(status.HTTP_409_CONFLICT, REQUIRED_CONSENT_REVOKE)
    current = (await repo.latest_consents(session, user.id)).get(consent_type)
    if await repo.revoke_consent(session, user.id, consent_type):
        audit.record(
            session,
            "CONSENT_REVOKED",
            actor_id=user.id,
            actor_role=user.role.code,
            entity_type="consent",
            entity_id=current.id if current else None,
            old_value={"type": consent_type.value, "version": current.version if current else None},
        )
        await session.commit()
    return await my_consents(session, user)


async def consent_stats(session: AsyncSession) -> list[ConsentStatsOut]:
    counts = await repo.consent_stats(session, get_settings().consent_version)
    empty = {"active": 0, "revoked": 0, "outdated": 0}
    return [
        ConsentStatsOut(type=t, required=t in REQUIRED_CONSENTS, **counts.get(t, empty))
        for t in ConsentType
    ]
