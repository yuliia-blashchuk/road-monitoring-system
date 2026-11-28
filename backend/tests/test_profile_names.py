"""Профіль показує назви служби й підрядника (сторінка «Профіль», KAN-109)."""

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.enums import ServiceKind
from tests.factories import auth, make_contractor, make_driver, make_staff

URL = "/api/v1/auth/me"


async def test_dispatcher_profile_has_service_name(client: AsyncClient, db: AsyncSession) -> None:
    dispatcher = await make_staff(db, "dispatcher", ServiceKind.COMMUNAL)

    body = (await client.get(URL, headers=auth(dispatcher))).json()

    assert body["service_id"] == dispatcher.service_id
    assert body["service_name"]
    assert body["contractor_name"] is None


async def test_contractor_profile_has_company_name(client: AsyncClient, db: AsyncSession) -> None:
    contractor = await make_contractor(db, "ТОВ «Профіль Буд»")

    body = (await client.get(URL, headers=auth(contractor))).json()

    assert body["contractor_name"] == "ТОВ «Профіль Буд»"
    assert body["service_name"] is None


async def test_driver_profile_has_no_service(client: AsyncClient, db: AsyncSession) -> None:
    driver = await make_driver(db)

    body = (await client.get(URL, headers=auth(driver))).json()

    assert body["service_name"] is None
    assert body["contractor_name"] is None
