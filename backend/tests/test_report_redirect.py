"""Перенаправлення заявки іншій службі: POST /reports/{id}/redirect (KAN-120, UC-02 A1, БП-3)."""

from httpx import AsyncClient, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.admin.models import Service
from app.modules.audit.models import AuditLog
from app.modules.reports.models import Request
from app.modules.users.models import User
from tests.factories import auth, make_contractor, make_staff
from tests.test_notifications import notifications_of
from tests.test_reports_status import EAST, POLICE, URL, WEST, history, new_report, patch


async def service_id(db: AsyncSession, name: str) -> int:
    return await db.scalar(select(Service.id).where(Service.name == name))


async def redirect(client: AsyncClient, user: User, report_id: int, **body) -> Response:
    return await client.post(f"{URL}/{report_id}/redirect", json=body, headers=auth(user))


async def test_redirect_moves_report_to_other_service(
    client: AsyncClient, db: AsyncSession
) -> None:
    report = await new_report(client, db)
    west = await make_staff(db, "dispatcher", service_name=WEST)
    east = await make_staff(db, "dispatcher", service_name=EAST)
    east_id = await service_id(db, EAST)

    response = await redirect(
        client, west, report["id"], service_id=east_id, comment="Зона іншої служби"
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["status"] == "new"
    assert body["previous_service"] == WEST
    assert body["service"] == EAST

    request = await db.get(Request, report["id"])
    await db.refresh(request)
    assert request.service_id == east_id
    assert request.status.value == "new"

    # Таймлайн: статус той самий, коментар пояснює передачу
    last = (await history(db, report["id"]))[-1]
    assert last.from_status == last.to_status
    assert last.comment == f"Заявку передано службі «{EAST}». Зона іншої служби"

    audit = await db.scalar(select(AuditLog).where(AuditLog.action == "REPORT_REDIRECTED"))
    assert audit.entity_id == report["id"]
    assert audit.new_value["service"] == EAST

    # Сповіщення автору й працівнику нової служби
    [driver_note] = await notifications_of(db, report["author"].id)
    assert driver_note.type == "REPORT_REDIRECTED"
    assert EAST in driver_note.message
    [staff_note] = await notifications_of(db, east.id)
    assert f"№{report['number']}" in staff_note.message
    assert WEST in staff_note.message

    # Заявка з'явилася в черзі нової служби і зникла з черги старої
    east_queue = (await client.get("/api/v1/queue", headers=auth(east))).json()
    west_queue = (await client.get("/api/v1/queue", headers=auth(west))).json()
    assert report["id"] in [item["id"] for item in east_queue["items"]]
    assert report["id"] not in [item["id"] for item in west_queue["items"]]


async def test_accepted_report_can_be_redirected(client: AsyncClient, db: AsyncSession) -> None:
    report = await new_report(client, db)
    west = await make_staff(db, "dispatcher", service_name=WEST)
    assert (await patch(client, west, report["id"], status="accepted")).status_code == 200

    response = await redirect(
        client, west, report["id"], service_id=await service_id(db, EAST), comment="Не наша зона"
    )

    assert response.status_code == 200
    assert response.json()["status"] == "accepted"


async def test_redirect_without_comment_is_rejected(client: AsyncClient, db: AsyncSession) -> None:
    report = await new_report(client, db)
    west = await make_staff(db, "dispatcher", service_name=WEST)
    east_id = await service_id(db, EAST)

    for body in ({"service_id": east_id}, {"service_id": east_id, "comment": "   "}):
        response = await redirect(client, west, report["id"], **body)
        assert response.status_code == 422
        assert response.json()["detail"][0]["loc"][-1] == "comment"

    request = await db.get(Request, report["id"])
    await db.refresh(request)
    assert request.service_id == await service_id(db, WEST)


async def test_redirect_to_unknown_or_same_service(client: AsyncClient, db: AsyncSession) -> None:
    report = await new_report(client, db)
    west = await make_staff(db, "dispatcher", service_name=WEST)

    for target in (999_999, await service_id(db, WEST)):
        response = await redirect(client, west, report["id"], service_id=target, comment="Тест")
        assert response.status_code == 422
        assert response.json()["detail"][0]["loc"][-1] == "service_id"


async def test_other_service_cannot_redirect(client: AsyncClient, db: AsyncSession) -> None:
    report = await new_report(client, db)  # заявка Залізничної служби
    east = await make_staff(db, "dispatcher", service_name=EAST)

    response = await redirect(
        client, east, report["id"], service_id=await service_id(db, EAST), comment="Забираю"
    )

    assert response.status_code == 403


async def test_copy_service_cannot_redirect(client: AsyncClient, db: AsyncSession) -> None:
    """ДТП: основна служба - поліція, копія - Залізнична; копія не перенаправляє."""
    report = await new_report(client, db, problem_type="accident")
    west = await make_staff(db, "dispatcher", service_name=WEST)

    response = await redirect(
        client, west, report["id"], service_id=await service_id(db, EAST), comment="Тест"
    )

    assert response.status_code == 403


async def test_redirect_to_copy_service_drops_copy(client: AsyncClient, db: AsyncSession) -> None:
    report = await new_report(client, db, problem_type="accident")
    police = await make_staff(db, "dispatcher", service_name=POLICE)
    west_id = await service_id(db, WEST)

    response = await redirect(
        client, police, report["id"], service_id=west_id, comment="ДТП без постраждалих"
    )

    assert response.status_code == 200
    request = await db.get(Request, report["id"])
    await db.refresh(request)
    assert request.service_id == west_id
    assert request.copy_service_id is None


async def test_contractor_and_driver_cannot_redirect(client: AsyncClient, db: AsyncSession) -> None:
    report = await new_report(client, db)
    contractor = await make_contractor(db)
    east_id = await service_id(db, EAST)

    for user in (contractor, report["author"]):
        response = await redirect(client, user, report["id"], service_id=east_id, comment="Тест")
        assert response.status_code == 403


async def test_only_new_or_accepted_can_be_redirected(
    client: AsyncClient, db: AsyncSession
) -> None:
    report = await new_report(client, db)
    west = await make_staff(db, "dispatcher", service_name=WEST)
    for target in ("accepted", "in_progress"):
        assert (await patch(client, west, report["id"], status=target)).status_code == 200

    response = await redirect(
        client, west, report["id"], service_id=await service_id(db, EAST), comment="Тест"
    )

    assert response.status_code == 409


async def test_unknown_report_404(client: AsyncClient, db: AsyncSession) -> None:
    west = await make_staff(db, "dispatcher", service_name=WEST)

    response = await redirect(client, west, 999_999, service_id=1, comment="Тест")

    assert response.status_code == 404


async def test_services_list_is_public(client: AsyncClient) -> None:
    response = await client.get("/api/v1/services")

    assert response.status_code == 200
    names = [item["name"] for item in response.json()]
    assert {WEST, EAST, POLICE} <= set(names)
    assert set(response.json()[0]) == {"id", "name", "kind"}
