"""project_status_option e project.status_id: status de projeto por time raiz

Revision ID: 0039_status_de_projeto_por_time
Revises: 0038_chave_de_api
Create Date: 2026-12-03

Cada time raiz ganha os 5 status de hoje, cada um com o significado (`semantic`)
e a ponte para o ENUM antigo (`legacy_status`). `project.status_id` nasce NULO e
e preenchido pela ponte. `project.status` continua: passa a ser derivado.

Ordem do deploy: migration ANTES do codigo. Aditiva: o codigo antigo ignora a
tabela e a coluna. A 0040, depois do codigo, preenche o que nasceu no meio e
torna `status_id` obrigatorio no projeto vivo.
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0039_status_de_projeto_por_time"
down_revision: str | None = "0038_chave_de_api"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Copia dos padroes do codigo (`project_status_defaults.py`): migration nao importa o app.
# (legacy_status, nome, cor, semantica, posicao, alvo)
PADROES: tuple[tuple[str, str, str, str, int, bool], ...] = (
    ("PLANNING", "Planejamento", "gray", "OPEN", 0, True),
    ("ACTIVE", "Ativo", "blue", "IN_PROGRESS", 1, True),
    ("BLOCKED", "Bloqueado", "orange", "IN_PROGRESS", 2, False),
    ("COMPLETED", "Concluído", "green", "DONE", 3, True),
    ("CANCELLED", "Cancelado", "red", "CANCELLED", 4, True),
)

_RAIZ_DE_CADA_TIME = """
    WITH RECURSIVE arvore AS (
        SELECT id, id AS raiz FROM public.team WHERE parent_team_id IS NULL
        UNION ALL
        SELECT t.id, a.raiz FROM public.team t JOIN arvore a ON t.parent_team_id = a.id
    )
"""

PREENCHE_STATUS_ID = (
    _RAIZ_DE_CADA_TIME
    + """
    UPDATE public.project p
       SET status_id = o.id
      FROM arvore a
      JOIN public.project_status_option o ON o.team_id = a.raiz
     WHERE p.team_id = a.id
       AND o.legacy_status = p.status
       AND p.status_id IS NULL;
    """
)

STATEMENTS: tuple[str, ...] = (
    """
    CREATE TABLE public.project_status_option (
        id uuid DEFAULT gen_random_uuid() NOT NULL,
        workspace_id uuid NOT NULL,
        team_id uuid NOT NULL,
        name character varying(60) NOT NULL,
        color character varying(16) NOT NULL,
        semantic public.column_semantic NOT NULL,
        "position" integer NOT NULL,
        is_default_target boolean DEFAULT false NOT NULL,
        legacy_status public.project_status,
        created_at timestamp with time zone DEFAULT now() NOT NULL,
        updated_at timestamp with time zone DEFAULT now() NOT NULL,
        CONSTRAINT project_status_option_position_non_negative CHECK ("position" >= 0)
    );
    """,
    """
    ALTER TABLE ONLY public.project_status_option
        ADD CONSTRAINT project_status_option_pkey PRIMARY KEY (id);
    """,
    """
    ALTER TABLE ONLY public.project_status_option
        ADD CONSTRAINT project_status_option_workspace_id_fkey FOREIGN KEY (workspace_id)
        REFERENCES public.workspace(id) ON DELETE RESTRICT;
    """,
    """
    ALTER TABLE ONLY public.project_status_option
        ADD CONSTRAINT project_status_option_team FOREIGN KEY (team_id, workspace_id)
        REFERENCES public.team(id, workspace_id) ON DELETE RESTRICT;
    """,
    """
    ALTER TABLE ONLY public.project_status_option
        ADD CONSTRAINT uq_project_status_option_id_workspace UNIQUE (id, workspace_id);
    """,
    """
    ALTER TABLE ONLY public.project_status_option
        ADD CONSTRAINT uq_project_status_option_team_name UNIQUE (team_id, name);
    """,
    """
    CREATE UNIQUE INDEX project_status_option_um_alvo_por_semantica
        ON public.project_status_option (team_id, semantic) WHERE is_default_target;
    """,
    """
    CREATE UNIQUE INDEX project_status_option_uma_ponte_por_time
        ON public.project_status_option (team_id, legacy_status)
        WHERE legacy_status IS NOT NULL;
    """,
    """
    COMMENT ON COLUMN public.project_status_option.updated_at IS
        'Nao atualiza sozinho. Setado pelo backend via SQLAlchemy onupdate.';
    """,
    *(
        f"""
        INSERT INTO public.project_status_option
            (workspace_id, team_id, name, color, semantic, "position",
             is_default_target, legacy_status)
        SELECT workspace_id, id, '{nome}', '{cor}', '{sem}', {pos}, {str(alvo).lower()},
               '{legado}'
          FROM public.team
         WHERE parent_team_id IS NULL;
        """
        for legado, nome, cor, sem, pos, alvo in PADROES
    ),
    "ALTER TABLE public.project ADD COLUMN status_id uuid;",
    """
    ALTER TABLE ONLY public.project
        ADD CONSTRAINT project_status_option_fk FOREIGN KEY (status_id, workspace_id)
        REFERENCES public.project_status_option(id, workspace_id) ON DELETE RESTRICT;
    """,
    PREENCHE_STATUS_ID,
)


def upgrade() -> None:
    for stmt in STATEMENTS:
        op.execute(stmt)


def downgrade() -> None:
    op.execute("ALTER TABLE public.project DROP CONSTRAINT IF EXISTS project_status_option_fk;")
    op.execute("ALTER TABLE public.project DROP COLUMN IF EXISTS status_id;")
    op.execute("DROP TABLE IF EXISTS public.project_status_option;")
