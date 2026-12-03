"""Status de projeto: os que todo time raiz ganha, e o ENUM antigo derivado.

A migration 0039 tem copia de `DEFAULTS` (ha teste que confere).
"""

from __future__ import annotations

from typing import Final, NamedTuple

from app.db.models.enums import ColumnSemantic, ProjectStatus


class DefaultStatus(NamedTuple):
    legacy: ProjectStatus
    name: str
    color: str
    semantic: ColumnSemantic
    is_default_target: bool


DEFAULTS: Final[tuple[DefaultStatus, ...]] = (
    DefaultStatus(ProjectStatus.PLANNING, "Planejamento", "gray", ColumnSemantic.OPEN, True),
    DefaultStatus(ProjectStatus.ACTIVE, "Ativo", "blue", ColumnSemantic.IN_PROGRESS, True),
    DefaultStatus(ProjectStatus.BLOCKED, "Bloqueado", "orange", ColumnSemantic.IN_PROGRESS, False),
    DefaultStatus(ProjectStatus.COMPLETED, "Concluído", "green", ColumnSemantic.DONE, True),
    DefaultStatus(ProjectStatus.CANCELLED, "Cancelado", "red", ColumnSemantic.CANCELLED, True),
)

#: O ENUM antigo de um status criado por gente (sem ponte).
LEGACY_BY_SEMANTIC: Final[dict[ColumnSemantic, ProjectStatus]] = {
    ColumnSemantic.OPEN: ProjectStatus.PLANNING,
    ColumnSemantic.IN_PROGRESS: ProjectStatus.ACTIVE,
    ColumnSemantic.DONE: ProjectStatus.COMPLETED,
    ColumnSemantic.CANCELLED: ProjectStatus.CANCELLED,
}

#: Para achar o status quando a escrita vem pelo ENUM antigo e o time nao tem a ponte.
SEMANTIC_BY_LEGACY: Final[dict[ProjectStatus, ColumnSemantic]] = {
    d.legacy: d.semantic for d in DEFAULTS
}


def derived_legacy(legacy_status: ProjectStatus | None, semantic: ColumnSemantic) -> ProjectStatus:
    """O `project.status` de um projeto neste status: a ponte primeiro, o significado depois."""
    return legacy_status if legacy_status is not None else LEGACY_BY_SEMANTIC[semantic]
