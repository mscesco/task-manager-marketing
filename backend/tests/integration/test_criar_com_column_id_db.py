"""`POST /tasks` com `column_id`: a tarefa nasce na coluna, e o status vem dela.

Reaproveita o mundo de `test_patch_column_id_db` (quadro do SEO com uma coluna
sem ponte, "Aguardando cliente").
"""

from __future__ import annotations

import uuid

import pytest

from app.db.models.enums import TaskStatus
from tests.integration.conftest import cliente
from tests.integration.test_patch_column_id_db import SEM_PONTE, _coluna, _setup

pytestmark = pytest.mark.integration


def _corpo(c, **extra):
    return {
        "title": "artigo",
        "team_id": str(c["seo"]),
        "board_id": str(c["quadro"].id),
        "assignee_ids": [str(c["sup"])],
        **extra,
    }


async def test_nasce_na_coluna_sem_ponte(db) -> None:
    c = await _setup(db)
    await db.commit()
    alvo = await _coluna(db, board_id=c["quadro"].id, nome=SEM_PONTE)

    async with cliente(db, c["ctx_sup"]) as cli:
        r = await cli.post("/api/v1/tasks", json=_corpo(c, column_id=str(alvo)))

    assert r.status_code == 201, r.text
    body = r.json()
    assert uuid.UUID(body["column_id"]) == alvo
    assert body["status"] == TaskStatus.IN_PROGRESS.value


async def test_nasce_concluida_carimba_a_conclusao(db) -> None:
    c = await _setup(db)
    await db.commit()
    alvo = await _coluna(db, board_id=c["quadro"].id, nome="Concluído")

    async with cliente(db, c["ctx_sup"]) as cli:
        r = await cli.post("/api/v1/tasks", json=_corpo(c, column_id=str(alvo)))

    assert r.status_code == 201, r.text
    body = r.json()
    assert body["status"] == TaskStatus.COMPLETED.value
    assert body["completed_at"] is not None
    assert body["terminal_since"] is not None


async def test_status_e_column_id_juntos_e_recusado(db) -> None:
    c = await _setup(db)
    await db.commit()
    alvo = await _coluna(db, board_id=c["quadro"].id, nome=SEM_PONTE)

    async with cliente(db, c["ctx_sup"]) as cli:
        r = await cli.post(
            "/api/v1/tasks", json=_corpo(c, column_id=str(alvo), status="BACKLOG")
        )

    assert r.status_code == 422, r.text


async def test_coluna_de_outro_quadro_e_recusada(db) -> None:
    c = await _setup(db)
    await db.commit()

    async with cliente(db, c["ctx_sup"]) as cli:
        r = await cli.post(
            "/api/v1/tasks", json=_corpo(c, column_id=str(uuid.uuid4()))
        )

    assert r.status_code == 422, r.text
