"""task_template e solicitation_form.task_template_id: modelos de tarefa

Revision ID: 0041_modelo_de_tarefa
Revises: 0040_projeto_vivo_exige_status
Create Date: 2026-12-03

O modelo e do time raiz e guarda a tarefa e as subtarefas num JSON (`tree`).
O formulario de solicitacao pode apontar um modelo; apagar o modelo solta o
formulario (SET NULL).

Ordem do deploy: migration ANTES do codigo. Aditiva: o codigo antigo ignora.
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0041_modelo_de_tarefa"
down_revision: str | None = "0040_projeto_vivo_exige_status"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

STATEMENTS: tuple[str, ...] = (
    """
    CREATE TABLE public.task_template (
        id uuid DEFAULT gen_random_uuid() NOT NULL,
        workspace_id uuid NOT NULL,
        team_id uuid NOT NULL,
        name character varying(120) NOT NULL,
        tree jsonb NOT NULL,
        created_by uuid NOT NULL,
        created_at timestamp with time zone DEFAULT now() NOT NULL,
        updated_at timestamp with time zone DEFAULT now() NOT NULL
    );
    """,
    "ALTER TABLE ONLY public.task_template ADD CONSTRAINT task_template_pkey PRIMARY KEY (id);",
    """
    ALTER TABLE ONLY public.task_template
        ADD CONSTRAINT task_template_workspace_id_fkey FOREIGN KEY (workspace_id)
        REFERENCES public.workspace(id) ON DELETE RESTRICT;
    """,
    """
    ALTER TABLE ONLY public.task_template
        ADD CONSTRAINT task_template_team FOREIGN KEY (team_id, workspace_id)
        REFERENCES public.team(id, workspace_id) ON DELETE RESTRICT;
    """,
    """
    ALTER TABLE ONLY public.task_template
        ADD CONSTRAINT task_template_created_by FOREIGN KEY (created_by, workspace_id)
        REFERENCES public.users(id, workspace_id) ON DELETE RESTRICT;
    """,
    """
    ALTER TABLE ONLY public.task_template
        ADD CONSTRAINT uq_task_template_id_workspace UNIQUE (id, workspace_id);
    """,
    """
    ALTER TABLE ONLY public.task_template
        ADD CONSTRAINT uq_task_template_team_name UNIQUE (team_id, name);
    """,
    """
    COMMENT ON COLUMN public.task_template.updated_at IS
        'Nao atualiza sozinho. Setado pelo backend via SQLAlchemy onupdate.';
    """,
    "ALTER TABLE public.solicitation_form ADD COLUMN task_template_id uuid;",
    """
    ALTER TABLE ONLY public.solicitation_form
        ADD CONSTRAINT solicitation_form_task_template_id_fkey FOREIGN KEY (task_template_id)
        REFERENCES public.task_template(id) ON DELETE SET NULL;
    """,
)


def upgrade() -> None:
    for stmt in STATEMENTS:
        op.execute(stmt)


def downgrade() -> None:
    op.execute(
        "ALTER TABLE public.solicitation_form "
        "DROP CONSTRAINT IF EXISTS solicitation_form_task_template_id_fkey;"
    )
    op.execute("ALTER TABLE public.solicitation_form DROP COLUMN IF EXISTS task_template_id;")
    op.execute("DROP TABLE IF EXISTS public.task_template;")
