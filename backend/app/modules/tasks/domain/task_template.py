"""Modelo de tarefa: a arvore (tarefa e subtarefas) e as regras dela, sem banco.

Cada no: `title`, `description`, `start_offset`/`due_offset` (dias corridos a
partir do dia de partida), `assignee_ids`, `links` ({title, url}) e `children`.
"""

from __future__ import annotations

import uuid
from collections.abc import Iterator
from datetime import date, timedelta
from typing import Any, Final

from app.shared.exceptions.base import ValidationError

MAX_TASKS: Final = 100
MAX_LEVELS: Final = 5

Node = dict[str, Any]


def walk(node: Node, level: int = 1) -> Iterator[tuple[Node, int]]:
    yield node, level
    for child in node.get("children", []):
        yield from walk(child, level + 1)


def validate_tree(tree: Node) -> None:
    """422 se a arvore passa dos limites ou tem inicio depois do prazo.

    O formato de cada campo ja veio validado pelo schema; aqui fica o que olha
    a arvore inteira (o `@model_validator` devolveria 500).
    """
    nos = list(walk(tree))
    if len(nos) > MAX_TASKS:
        raise ValidationError(
            f"Um modelo tem no máximo {MAX_TASKS} tarefas, contando as subtarefas.",
            details={"field": "tree", "max": MAX_TASKS},
        )
    if max(nivel for _, nivel in nos) > MAX_LEVELS:
        raise ValidationError(
            f"Um modelo tem no máximo {MAX_LEVELS} níveis de subtarefa.",
            details={"field": "tree", "max_levels": MAX_LEVELS},
        )
    for no, _ in nos:
        inicio, prazo = no.get("start_offset"), no.get("due_offset")
        if inicio is not None and prazo is not None and inicio > prazo:
            raise ValidationError(
                f"Em “{no['title']}”, o início vem depois do prazo.",
                details={"field": "tree", "title": no["title"]},
            )


def assignee_ids(tree: Node) -> set[uuid.UUID]:
    return {uuid.UUID(str(a)) for no, _ in walk(tree) for a in no.get("assignee_ids", [])}


def keep_assignees(tree: Node, allowed: set[uuid.UUID]) -> Node:
    """A arvore so com os responsaveis em `allowed` (copia; a original fica)."""
    return {
        **tree,
        "assignee_ids": [a for a in tree.get("assignee_ids", []) if uuid.UUID(str(a)) in allowed],
        "children": [keep_assignees(c, allowed) for c in tree.get("children", [])],
    }


def date_at(base: date, offset: int | None) -> date | None:
    return None if offset is None else base + timedelta(days=offset)


def offset_from(base: date, day: date | None) -> int | None:
    """Dias de `base` ate `day`, presos em 0..365 (data antes da base vira 0)."""
    return None if day is None else min(max((day - base).days, 0), 365)
