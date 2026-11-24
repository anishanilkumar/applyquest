"""Add batches: a batch label and connector on applications, and a batch table

Revision ID: e3f4a5b6c7d8
Revises: d2e3f4a5b6c7
Create Date: 2026-11-24 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision: str = 'e3f4a5b6c7d8'
down_revision: Union[str, Sequence[str], None] = 'd2e3f4a5b6c7'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('application', sa.Column('batch', sa.String(), nullable=True))
    op.add_column('application', sa.Column('connector', sa.String(), nullable=True))
    op.create_index(op.f('ix_application_batch'), 'application', ['batch'], unique=False)
    op.create_table(
        'batch',
        sa.Column('id', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column('user_id', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column('label', sa.String(), nullable=False),
        sa.Column('scraped', sa.Integer(), nullable=True),
        sa.Column('ranked', sa.Integer(), nullable=True),
        sa.Column('shortlisted', sa.Integer(), nullable=True),
        sa.Column('excluded', sa.Integer(), nullable=True),
        sa.Column('unreachable', sa.Integer(), nullable=True),
        sa.Column('notes', sa.Text(), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(['user_id'], ['user.id']),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('user_id', 'label', name='uq_batch_user_label'),
    )


def downgrade() -> None:
    op.drop_table('batch')
    op.drop_index(op.f('ix_application_batch'), table_name='application')
    op.drop_column('application', 'connector')
    op.drop_column('application', 'batch')
