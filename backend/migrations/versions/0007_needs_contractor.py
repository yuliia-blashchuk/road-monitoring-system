"""Спосіб усунення заявки: «Власними силами» або «Потребує підрядника» (KAN-122)

UC-02, крок 3: приймаючи заявку, служба обирає спосіб усунення. Поле
request.needs_contractor = true означає «Потребує підрядника»: заявка потрапляє
до списку адміністратора «Очікує підрядника» (UC-04, передумова).

Заявки, яким підрядника вже призначено, отримують needs_contractor = true.

Revision ID: 0007
Revises: 0006
Create Date: 2026-11-29
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0007"
down_revision: str | None = "0006"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "request",
        sa.Column("needs_contractor", sa.Boolean(), server_default="false", nullable=False),
    )
    op.execute("UPDATE request SET needs_contractor = true WHERE contractor_id IS NOT NULL")


def downgrade() -> None:
    op.drop_column("request", "needs_contractor")
