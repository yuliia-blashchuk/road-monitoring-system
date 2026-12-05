"""Граничні випадки модулів (KAN-80): те, чого не було в попередніх наборах тестів.

Більшість перевірок не потребують БД: це таблиця переходів статусів, псевдонім автора,
класифікація полів і очищення фото. Дві перевірки (БП-3) ходять через API.
"""

from io import BytesIO

import pytest
from httpx import AsyncClient
from PIL import Image
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.classification import REQUEST_FIELDS, author_pseudonym, filter_request
from app.core.enums import AccessRole, DataLevel, RequestStatus
from app.modules.reports.lifecycle import STATUS_LABELS, TRANSITIONS, check_transition
from app.modules.reports.models import Request
from app.modules.reports.photos import (
    MAX_PHOTO_BYTES,
    PhotoError,
    clean_photo,
)
from app.modules.reports.schemas import StatusChangeIn
from tests.factories import make_staff
from tests.test_reports_status import WEST, new_report, patch

S = RequestStatus
R = AccessRole
SERVICE_STAFF = {R.DISPATCHER, R.POLICE}

# ---------- матриця переходів: усі пари «з → на» × усі ролі ----------

# Еталон береться зі специфікації (UC-02, UC-04, БП-3, БП-6), а не з TRANSITIONS,
# інакше тест повторював би код, який перевіряє.
EXPECTED_ROLES: dict[tuple[S, S], set[R]] = {
    (S.NEW, S.ACCEPTED): SERVICE_STAFF,
    (S.NEW, S.REJECTED): SERVICE_STAFF,
    (S.ACCEPTED, S.REJECTED): SERVICE_STAFF,
    (S.ACCEPTED, S.IN_PROGRESS): SERVICE_STAFF | {R.CONTRACTOR},
    (S.IN_PROGRESS, S.RESOLVED): SERVICE_STAFF,
    (S.IN_PROGRESS, S.DONE): {R.CONTRACTOR},
    (S.DONE, S.RESOLVED): SERVICE_STAFF,
}

ALL_CASES = [
    (current, target, role, role in EXPECTED_ROLES.get((current, target), set()))
    for current in S
    for target in S
    for role in R
]


@pytest.mark.parametrize(("current", "target", "role", "expected"), ALL_CASES)
def test_transition_matrix(current: S, target: S, role: R, expected: bool) -> None:
    """6 статусів × 6 статусів × 6 ролей = 216 комбінацій; дозволені лише ті, що в еталоні."""
    assert check_transition(current, target, role).ok is expected


def test_matrix_covers_every_status_and_role() -> None:
    assert len(ALL_CASES) == len(S) * len(S) * len(R)
    assert set(TRANSITIONS) == set(EXPECTED_ROLES)
    assert set(STATUS_LABELS) == set(S)


@pytest.mark.parametrize("role", list(R))
@pytest.mark.parametrize("status", list(S))
def test_staying_in_same_status_is_never_allowed(status: S, role: R) -> None:
    result = check_transition(status, status, role)
    assert not result.ok and not result.allowed_status


@pytest.mark.parametrize("final", [S.RESOLVED, S.REJECTED])
@pytest.mark.parametrize("role", list(R))
def test_closed_report_cannot_be_reopened_by_anyone(final: S, role: R) -> None:
    for target in S:
        assert not check_transition(final, target, role).ok


# ---------- БП-3: причина відхилення ----------


@pytest.mark.parametrize("reason", ["", " ", "\t", "\n  \t", "   "])
def test_blank_reject_reason_becomes_none(reason: str) -> None:
    """Порожній рядок і рядок з пробілів - це «причини немає» (БП-3)."""
    body = StatusChangeIn(status=S.REJECTED, reject_reason=reason)
    assert body.reject_reason is None


def test_reject_reason_is_trimmed() -> None:
    body = StatusChangeIn(status=S.REJECTED, reject_reason="  Не підтверджено  ")
    assert body.reject_reason == "Не підтверджено"


@pytest.mark.parametrize("reason", ["", "\t\n  ", "          "])
async def test_reject_with_blank_reason_422_and_status_unchanged(
    client: AsyncClient, db: AsyncSession, reason: str
) -> None:
    report = await new_report(client, db)
    dispatcher = await make_staff(db, "dispatcher", service_name=WEST)

    response = await patch(
        client, dispatcher, report["id"], status="rejected", reject_reason=reason
    )

    assert response.status_code == 422
    assert response.json()["detail"][0]["loc"] == ["body", "reject_reason"]
    assert (await db.get(Request, report["id"])).status == "new"


async def test_reject_without_reason_field_422(client: AsyncClient, db: AsyncSession) -> None:
    report = await new_report(client, db)
    dispatcher = await make_staff(db, "dispatcher", service_name=WEST)

    response = await patch(client, dispatcher, report["id"], status="rejected")

    assert response.status_code == 422
    assert (await db.get(Request, report["id"])).status == "new"


# ---------- псевдонім автора ----------


def test_pseudonym_is_stable_for_same_author() -> None:
    """Той самий author_id завжди дає той самий «Заявник #NNNN»."""
    assert author_pseudonym(42) == author_pseudonym(42)


def test_pseudonym_format_is_four_digits() -> None:
    for author_id in range(1, 200):
        number = author_pseudonym(author_id).removeprefix("Заявник #")
        assert number.isdigit() and 1000 <= int(number) <= 9999


def test_pseudonym_differs_between_authors() -> None:
    """Різні автори майже завжди мають різні псевдоніми (діапазон 9000 значень)."""
    names = {author_pseudonym(author_id) for author_id in range(1, 101)}
    assert len(names) > 90


def test_pseudonym_is_not_the_raw_author_id() -> None:
    assert author_pseudonym(7) != "Заявник #7"
    assert author_pseudonym(1234) != "Заявник #1234"


def test_dispatcher_and_police_get_same_pseudonym() -> None:
    row = {"id": 1, "author_id": 15, "status": "new"}
    assert filter_request(row, R.DISPATCHER)["author"] == filter_request(row, R.POLICE)["author"]


# ---------- класифікація полів ----------


@pytest.mark.parametrize("role", [None, R.CONTRACTOR, R.DATA_GOVERNANCE])
def test_unknown_field_is_treated_as_personal(role: R | None) -> None:
    """Нове поле без рівня в REQUEST_FIELDS не повинно «витекти» ролям без персонального рівня."""
    assert "phone_of_author" not in REQUEST_FIELDS
    view = filter_request({"id": 1, "phone_of_author": "+380501234567"}, role)
    assert "phone_of_author" not in view
    assert view["id"] == 1


def test_every_known_field_has_a_level() -> None:
    assert set(REQUEST_FIELDS.values()) <= set(DataLevel)


def test_public_map_never_gets_personal_fields() -> None:
    row = {name: 1 for name in REQUEST_FIELDS}
    view = filter_request(row, None)
    assert all(REQUEST_FIELDS[name] == DataLevel.PUBLIC for name in view)
    assert "author_id" not in view and "comment" not in view


def test_contractor_gets_no_author_and_no_comment() -> None:
    """БП-5: підрядник не бачить персональні дані."""
    view = filter_request({name: 1 for name in REQUEST_FIELDS}, R.CONTRACTOR)
    assert "author_id" not in view and "author" not in view and "comment" not in view


# ---------- фото: пошкоджені файли й EXIF ----------


def _jpeg(**save_kwargs) -> bytes:
    out = BytesIO()
    Image.new("RGB", (40, 20), (10, 120, 200)).save(out, "JPEG", **save_kwargs)
    return out.getvalue()


def test_truncated_jpeg_is_rejected() -> None:
    """Файл зі зламаним кінцем не повинен ламати сервер: відповідь 422 з назвою файлу."""
    broken = _jpeg()[:60]
    with pytest.raises(PhotoError, match="broken.jpg"):
        clean_photo("broken.jpg", broken)


def test_valid_header_with_garbage_body_is_rejected() -> None:
    raw = _jpeg()[:20] + b"\x00" * 200
    with pytest.raises(PhotoError):
        clean_photo("garbage.jpg", raw)


def test_random_bytes_with_image_name_are_rejected() -> None:
    with pytest.raises(PhotoError, match="не є зображенням"):
        clean_photo("fake.jpg", b"this is not an image" * 10)


def test_empty_file_is_rejected() -> None:
    with pytest.raises(PhotoError, match="порожній"):
        clean_photo("empty.jpg", b"")


def test_file_over_limit_is_rejected_before_decoding() -> None:
    with pytest.raises(PhotoError, match="понад 5 МБ"):
        clean_photo("big.jpg", b"\xff\xd8" + b"0" * MAX_PHOTO_BYTES)


def test_file_exactly_at_limit_is_not_rejected_for_size() -> None:
    """Рівно 5 МБ проходить перевірку розміру (далі відхиляється вже за вмістом)."""
    with pytest.raises(PhotoError, match="не є зображенням"):
        clean_photo("edge.jpg", b"0" * MAX_PHOTO_BYTES)


def test_gps_and_device_are_removed_from_saved_photo() -> None:
    image = Image.new("RGB", (40, 20), (200, 30, 30))
    exif = Image.Exif()
    exif[0x0110] = "Phone X"  # модель пристрою
    exif[0x8825] = {1: "N", 2: (49.0, 50.0, 23.0), 3: "E", 4: (24.0, 1.0, 46.0)}  # GPS
    out = BytesIO()
    image.save(out, "JPEG", exif=exif.tobytes())
    assert Image.open(BytesIO(out.getvalue())).getexif().get(0x8825)  # у вихідному файлі GPS є

    cleaned = Image.open(BytesIO(clean_photo("gps.jpg", out.getvalue()).data))

    assert not cleaned.getexif().get(0x8825)
    assert 0x0110 not in cleaned.getexif()


@pytest.mark.parametrize("fmt", ["PNG", "WEBP", "JPEG"])
def test_real_formats_are_accepted_whatever_the_name(fmt: str) -> None:
    out = BytesIO()
    Image.new("RGB", (10, 10)).save(out, fmt)
    assert clean_photo("photo.bin", out.getvalue()).data


def test_gif_is_rejected_by_content() -> None:
    out = BytesIO()
    Image.new("P", (10, 10)).save(out, "GIF")
    with pytest.raises(PhotoError, match="JPEG, PNG або WebP"):
        clean_photo("anim.jpg", out.getvalue())
