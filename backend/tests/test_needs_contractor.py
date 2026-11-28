"""Спосіб усунення «Власними силами» / «Потребує підрядника» і список
«Очікує підрядника» (KAN-122, UC-02 крок 3, UC-04)."""

from datetime import date, timedelta

from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.audit.models import AuditLog
from app.modules.reports.models import Request
from tests.factories import auth, make_contractor, make_staff
from tests.test_reports_status import WEST, new_report, patch

PENDING = "/api/v1/work-orders/pending"


async def queue_item(client: AsyncClient, user, report_id: int) -> dict:
    items = (await client.get("/api/v1/queue", headers=auth(user))).json()["items"]
    return next(item for item in items if item["id"] == report_id)


async def pending_ids(client: AsyncClient, admin) -> list[int]:
    response = await client.get(PENDING, headers=auth(admin))
    assert response.status_code == 200, response.text
    return [item["id"] for item in response.json()]


async def test_accept_with_contractor_goes_to_pending(
    client: AsyncClient, db: AsyncSession
) -> None:
    report = await new_report(client, db)
    dispatcher = await make_staff(db, "dispatcher", service_name=WEST)
    admin = await make_staff(db, "admin")

    response = await patch(
        client, dispatcher, report["id"], status="accepted", needs_contractor=True
    )

    assert response.status_code == 200, response.text
    assert (await queue_item(client, dispatcher, report["id"]))["needs_contractor"] is True
    assert report["id"] in await pending_ids(client, admin)

    item = (await client.get(PENDING, headers=auth(admin))).json()[0]
    assert set(item) == {
        "id",
        "number",
        "status",
        "priority",
        "problem_type",
        "address",
        "service",
        "deadline",
        "created_at",
    }
    assert item["service"] == WEST

    audit = await db.scalar(
        select(AuditLog)
        .where(AuditLog.action == "STATUS_CHANGED", AuditLog.entity_id == report["id"])
        .order_by(AuditLog.id.desc())
    )
    assert audit.new_value["needs_contractor"] is True


async def test_accept_without_contractor_means_own_forces(
    client: AsyncClient, db: AsyncSession
) -> None:
    report = await new_report(client, db)
    dispatcher = await make_staff(db, "dispatcher", service_name=WEST)
    admin = await make_staff(db, "admin")

    for body in ({}, {"needs_contractor": False}):
        other = await new_report(client, db)
        response = await patch(client, dispatcher, other["id"], status="accepted", **body)
        assert response.status_code == 200
        assert (await queue_item(client, dispatcher, other["id"]))["needs_contractor"] is False
        assert other["id"] not in await pending_ids(client, admin)

    # Власними силами служба сама веде заявку до «Усунена» (UC-02, крок 6)
    for target in ("accepted", "in_progress", "resolved"):
        assert (await patch(client, dispatcher, report["id"], status=target)).status_code == 200


async def test_needs_contractor_only_when_accepting(client: AsyncClient, db: AsyncSession) -> None:
    report = await new_report(client, db)
    dispatcher = await make_staff(db, "dispatcher", service_name=WEST)
    assert (await patch(client, dispatcher, report["id"], status="accepted")).status_code == 200

    response = await patch(
        client, dispatcher, report["id"], status="in_progress", needs_contractor=True
    )

    assert response.status_code == 422
    assert response.json()["detail"][0]["loc"][-1] == "needs_contractor"
    request = await db.get(Request, report["id"])
    await db.refresh(request)
    assert request.status.value == "accepted"
    assert request.needs_contractor is False


async def test_assigned_report_leaves_pending(client: AsyncClient, db: AsyncSession) -> None:
    report = await new_report(client, db)
    dispatcher = await make_staff(db, "dispatcher", service_name=WEST)
    admin = await make_staff(db, "admin")
    contractor = await make_contractor(db)
    await patch(client, dispatcher, report["id"], status="accepted", needs_contractor=True)

    response = await client.post(
        "/api/v1/work-orders",
        json={
            "request_id": report["id"],
            "contractor_id": contractor.contractor_id,
            "deadline": (date.today() + timedelta(days=7)).isoformat(),
        },
        headers=auth(admin),
    )

    assert response.status_code == 201, response.text
    assert report["id"] not in await pending_ids(client, admin)


async def test_assigning_contractor_marks_needs_contractor(
    client: AsyncClient, db: AsyncSession
) -> None:
    """Адміністратор призначив підрядника на заявку «власними силами» - позначка оновлюється."""
    report = await new_report(client, db)
    dispatcher = await make_staff(db, "dispatcher", service_name=WEST)
    admin = await make_staff(db, "admin")
    contractor = await make_contractor(db)
    await patch(client, dispatcher, report["id"], status="accepted")

    await client.post(
        "/api/v1/work-orders",
        json={
            "request_id": report["id"],
            "contractor_id": contractor.contractor_id,
            "deadline": (date.today() + timedelta(days=7)).isoformat(),
        },
        headers=auth(admin),
    )

    request = await db.get(Request, report["id"])
    await db.refresh(request)
    assert request.needs_contractor is True


async def test_pending_sorted_by_priority(client: AsyncClient, db: AsyncSession) -> None:
    dispatcher = await make_staff(db, "dispatcher", service_name=WEST)
    admin = await make_staff(db, "admin")
    low = await new_report(client, db, problem_type="damaged_surface")  # низький
    high = await new_report(client, db, problem_type="traffic_light")  # високий
    for report in (low, high):
        await patch(client, dispatcher, report["id"], status="accepted", needs_contractor=True)

    ids = await pending_ids(client, admin)

    assert ids.index(high["id"]) < ids.index(low["id"])


async def test_pending_only_for_admin(client: AsyncClient, db: AsyncSession) -> None:
    dispatcher = await make_staff(db, "dispatcher", service_name=WEST)
    contractor = await make_contractor(db)
    governance = await make_staff(db, "data_governance")

    assert (await client.get(PENDING)).status_code == 401
    for user in (dispatcher, contractor, governance):
        assert (await client.get(PENDING, headers=auth(user))).status_code == 403
