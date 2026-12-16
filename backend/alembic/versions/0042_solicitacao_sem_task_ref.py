"""solicitation.task_ref sai: a marcacao de tarefa em texto livre acabou

Revision ID: 0042_solicitacao_sem_task_ref
Revises: 0041_modelo_de_tarefa
Create Date: 2026-12-16

Marcar uma solicitacao como "tarefa criada" passa a exigir a tarefa ligada
(`task_id`). O texto livre das marcacoes antigas e apagado (decisao de 16/12); a
marca delas fica em `task_created_at`.

Ordem do deploy: DEPOIS do codigo. O codigo antigo le a coluna.
O downgrade devolve a coluna vazia: o texto apagado nao volta.
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0042_solicitacao_sem_task_ref"
down_revision: str | None = "0041_modelo_de_tarefa"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute("ALTER TABLE public.solicitation DROP COLUMN task_ref;")


def downgrade() -> None:
    op.execute("ALTER TABLE public.solicitation ADD COLUMN task_ref character varying(500);")
