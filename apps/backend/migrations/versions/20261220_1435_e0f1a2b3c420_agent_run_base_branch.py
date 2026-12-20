"""Add nullable base_branch column to agent_runs for per-thread Chat branch overrides."""

import sqlalchemy as sa
from alembic import op

revision = "e0f1a2b3c420"
down_revision = "d9e0f1a2b319"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("agent_runs", sa.Column("base_branch", sa.String(length=200), nullable=True))


def downgrade() -> None:
    op.drop_column("agent_runs", "base_branch")
