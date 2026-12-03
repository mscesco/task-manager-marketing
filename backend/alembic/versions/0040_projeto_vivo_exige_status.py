"""project.status_id obrigatorio no projeto vivo

Revision ID: 0040_projeto_vivo_exige_status
Revises: 0039_status_de_projeto_por_time
Create Date: 2026-12-03

Preenche, pela ponte, o `status_id` de projeto criado entre a 0039 e o codigo
novo, e acrescenta o CHECK (projeto apagado sem time fica sem status, como fica
sem time).

Ordem do deploy: DEPOIS do codigo. Antes dele, o codigo antigo cria projeto sem
`status_id` e o CHECK recusaria.
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0040_projeto_vivo_exige_status"
down_revision: str | None = "0039_status_de_projeto_por_time"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Mesmos padroes e mesmo UPDATE da 0039 (migration nao importa outra migration).
PADROES: tuple[tuple[str, str, str, str, int, bool], ...] = (
    ("PLANNING", "Planejamento", "gray", "OPEN", 0, True),
    ("ACTIVE", "Ativo", "blue", "IN_PROGRESS", 1, True),
    ("BLOCKED", "Bloqueado", "orange", "IN_PROGRESS", 2, False),
    ("COMPLETED", "Concluído", "green", "DONE", 3, True),
    ("CANCELLED", "Cancelado", "red", "CANCELLED", 4, True),
)

# Time raiz criado pelo codigo antigo depois da 0039 nasceu sem status. Um INSERT
# so: com um por status, o primeiro ja faria o NOT EXISTS barrar os outros.
SEMEIA_RAIZ_SEM_STATUS = (
    """
    INSERT INTO public.project_status_option
        (workspace_id, team_id, name, color, semantic, "position",
         is_default_target, legacy_status)
    SELECT t.workspace_id, t.id, v.nome, v.cor, CAST(v.sem AS public.column_semantic),
           v.pos, v.alvo, CAST(v.legado AS public.project_status)
      FROM public.team t
     CROSS JOIN (VALUES
    """
    + ", ".join(
        f"('{legado}', '{nome}', '{cor}', '{sem}', {pos}, {str(alvo).lower()})"
        for legado, nome, cor, sem, pos, alvo in PADROES
    )
    + """
     ) AS v(legado, nome, cor, sem, pos, alvo)
     WHERE t.parent_team_id IS NULL
       AND NOT EXISTS (
           SELECT 1 FROM public.project_status_option o WHERE o.team_id = t.id
       );
    """
)

PREENCHE_STATUS_ID = """
    WITH RECURSIVE arvore AS (
        SELECT id, id AS raiz FROM public.team WHERE parent_team_id IS NULL
        UNION ALL
        SELECT t.id, a.raiz FROM public.team t JOIN arvore a ON t.parent_team_id = a.id
    )
    UPDATE public.project p
       SET status_id = o.id
      FROM arvore a
      JOIN public.project_status_option o ON o.team_id = a.raiz
     WHERE p.team_id = a.id
       AND o.legacy_status = p.status
       AND p.status_id IS NULL;
"""


def upgrade() -> None:
    op.execute(SEMEIA_RAIZ_SEM_STATUS)
    op.execute(PREENCHE_STATUS_ID)
    op.execute(
        """
        ALTER TABLE public.project ADD CONSTRAINT project_status_required_when_common
            CHECK (status_id IS NOT NULL OR deleted_at IS NOT NULL);
        """
    )


def downgrade() -> None:
    op.execute(
        "ALTER TABLE public.project DROP CONSTRAINT IF EXISTS project_status_required_when_common;"
    )
