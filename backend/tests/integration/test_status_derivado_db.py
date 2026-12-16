"""`task.status` e `project.status` nao sao gravados: vem da coluna e do status do projeto.

A ponte (`legacy_status`) manda; sem ela, o padrao do significado. Le do banco
(`populate_existing`), nunca o valor em memoria.
"""

from __future__ import annotations

import uuid

import pytest
from sqlalchemy import select

from app.db.models import BoardColumn, Project, ProjectStatusOption, Task
from app.db.models.enums import (
    PROJECT_STATUS_BY_SEMANTIC,
    TASK_STATUS_BY_SEMANTIC,
    ColumnSemantic,
    ProjectStatus,
    TaskStatus,
)
from tests.integration import factories as f

pytestmark = pytest.mark.integration


async def _status_no_banco(db, model, row_id):
    return (
        await db.execute(
            select(model.status)
            .where(model.id == row_id)
            .execution_options(populate_existing=True)
        )
    ).scalar_one()


async def test_tarefa_em_coluna_sem_ponte_tem_o_status_do_significado(db) -> None:
    ws = await f.make_workspace(db)
    team = await f.make_team(db, workspace_id=ws)
    user = await f.make_user(db, workspace_id=ws, org_role="ADMIN")
    quadro = await f.make_board(db, workspace_id=ws, team_id=team)
    t = await f.make_task(
        db, workspace_id=ws, created_by=user, team_id=team, board_id=quadro.id,
        status=TaskStatus.EXTERNAL_APPROVAL,
    )
    assert await _status_no_banco(db, Task, t.id) == TaskStatus.EXTERNAL_APPROVAL

    colunas = (
        await db.execute(select(BoardColumn).where(BoardColumn.board_id == quadro.id))
    ).scalars().all()
    for coluna in colunas:
        coluna.legacy_status = None
    await db.flush()
    for semantica in ColumnSemantic:
        coluna = next(c for c in colunas if c.semantic is semantica)
        t.column_id = coluna.id
        await db.flush()
        assert await _status_no_banco(db, Task, t.id) == TASK_STATUS_BY_SEMANTIC[semantica]


async def test_projeto_segue_o_status_escolhido(db) -> None:
    ws = await f.make_workspace(db)
    team = await f.make_team(db, workspace_id=ws)
    user = await f.make_user(db, workspace_id=ws, org_role="ADMIN")
    pid = await f.make_project(db, workspace_id=ws, created_by=user, team_id=team)
    assert await _status_no_banco(db, Project, pid) == ProjectStatus.PLANNING

    criado_por_gente = ProjectStatusOption(
        id=uuid.uuid4(), workspace_id=ws, team_id=team, name="Em aprovacao",
        color="blue", position=9, semantic=ColumnSemantic.IN_PROGRESS,
        is_default_target=False, legacy_status=None,
    )
    db.add(criado_por_gente)
    await db.flush()
    projeto = await db.get(Project, pid)
    projeto.status_id = criado_por_gente.id
    await db.flush()
    assert await _status_no_banco(db, Project, pid) == (
        PROJECT_STATUS_BY_SEMANTIC[ColumnSemantic.IN_PROGRESS]
    )
