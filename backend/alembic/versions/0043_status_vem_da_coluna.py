"""task.status e project.status saem: o status vem da coluna e do status do projeto

Revision ID: 0043_status_vem_da_coluna
Revises: 0042_solicitacao_sem_task_ref
Create Date: 2026-12-16

O codigo passa a derivar os dois em SQL (`column_property` nos models): a ponte
`legacy_status` da coluna (ou do status do projeto), senao o padrao do
significado. Os indices que tinham `status` voltam sem ele.

Ordem do deploy: DEPOIS do codigo. O codigo antigo le e grava as colunas.
O downgrade recria as colunas preenchidas pela mesma regra.
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0043_status_vem_da_coluna"
down_revision: str | None = "0042_solicitacao_sem_task_ref"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # DROP COLUMN leva junto os indices idx_task_due_date e idx_project_active.
    op.execute("ALTER TABLE public.task DROP COLUMN status;")
    op.execute("ALTER TABLE public.project DROP COLUMN status;")
    op.execute(
        "CREATE INDEX idx_task_due_date ON public.task USING btree "
        "(workspace_id, due_date) WHERE (deleted_at IS NULL);"
    )
    op.execute(
        "CREATE INDEX idx_project_active ON public.project USING btree "
        "(workspace_id, status_id) WHERE (deleted_at IS NULL);"
    )


def downgrade() -> None:
    op.execute("DROP INDEX public.idx_task_due_date;")
    op.execute("DROP INDEX public.idx_project_active;")
    op.execute(
        "ALTER TABLE public.task ADD COLUMN status public.task_status "
        "DEFAULT 'BACKLOG'::public.task_status NOT NULL;"
    )
    op.execute(
        """
        UPDATE public.task t
        SET status = COALESCE(c.legacy_status, CASE c.semantic
            WHEN 'OPEN' THEN 'BACKLOG'
            WHEN 'IN_PROGRESS' THEN 'IN_PROGRESS'
            WHEN 'DONE' THEN 'COMPLETED'
            WHEN 'CANCELLED' THEN 'CANCELLED'
        END::public.task_status)
        FROM public.board_column c
        WHERE c.id = t.column_id;
        """
    )
    op.execute(
        "ALTER TABLE public.project ADD COLUMN status public.project_status "
        "DEFAULT 'PLANNING'::public.project_status NOT NULL;"
    )
    op.execute(
        """
        UPDATE public.project p
        SET status = COALESCE(o.legacy_status, CASE o.semantic
            WHEN 'OPEN' THEN 'PLANNING'
            WHEN 'IN_PROGRESS' THEN 'ACTIVE'
            WHEN 'DONE' THEN 'COMPLETED'
            WHEN 'CANCELLED' THEN 'CANCELLED'
        END::public.project_status)
        FROM public.project_status_option o
        WHERE o.id = p.status_id;
        """
    )
    op.execute(
        "CREATE INDEX idx_task_due_date ON public.task USING btree "
        "(workspace_id, status, due_date) WHERE (deleted_at IS NULL);"
    )
    op.execute(
        "CREATE INDEX idx_project_active ON public.project USING btree "
        "(workspace_id, status) WHERE (deleted_at IS NULL);"
    )
