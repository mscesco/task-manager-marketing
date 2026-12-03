"""Toda coluna do Quadro geral pode ser apagada, e o status segue a coluna.

Um status que perdeu a coluna cai na coluna alvo do mesmo significado, na
criacao e na escrita por `status` (n8n, chaves de API).
"""

from __future__ import annotations

import pytest
from sqlalchemy import select

from app.core.tenant import Membership, TeamNode, TenantContext
from app.db.models.boards import Board, BoardColumn
from app.db.models.enums import TaskStatus
from app.modules.auth.domain.permissions import permissions_for_roles
from app.modules.tasks.application.board_service import BoardService
from app.modules.tasks.infrastructure.board_repository import BoardRepository
from tests.integration import factories as f
from tests.integration.conftest import acting_as, cliente

pytestmark = pytest.mark.integration


async def _world(db):
    ws = await f.make_workspace(db)
    root = await f.make_team(db, workspace_id=ws)
    manager = await f.make_user(db, workspace_id=ws)
    await f.add_member(db, workspace_id=ws, user_id=manager, team_id=root, role="MANAGER")
    tree = (TeamNode(team_id=root, parent_team_id=None),)
    ctx = TenantContext(
        workspace_id=ws,
        user_id=manager,
        roles=frozenset({"MANAGER"}),
        permissions=permissions_for_roles(frozenset({"MANAGER"})),
        memberships=(Membership(team_id=root, role="MANAGER"),),
        team_tree=tree,
    )
    board = (
        await db.execute(
            select(Board).where(Board.team_id == root, Board.is_default.is_(True))
        )
    ).scalar_one()
    columns = {
        c.name: c
        for c in (
            await db.execute(select(BoardColumn).where(BoardColumn.board_id == board.id))
        ).scalars()
    }
    return ws, root, manager, ctx, tree, board, columns


def _acting(ws, manager, tree, root):
    return acting_as(
        workspace_id=ws,
        user_id=manager,
        memberships=(Membership(team_id=root, role="MANAGER"),),
        team_tree=tree,
    )


async def test_bridge_column_of_default_board_can_be_deleted(db) -> None:
    ws, root, manager, _, tree, board, cols = await _world(db)
    task = await f.make_task(
        db, workspace_id=ws, created_by=manager, team_id=root, status=TaskStatus.BLOCKED
    )
    await db.flush()
    assert task.column_id == cols["Bloqueado"].id

    with _acting(ws, manager, tree, root):
        moved = await BoardService(db).apagar_coluna(
            board_id=board.id,
            column_id=cols["Bloqueado"].id,
            destino_id=cols["Em Andamento"].id,
        )
        await db.flush()
        await db.refresh(task)

        assert moved == 1
        assert task.column_id == cols["Em Andamento"].id
        assert task.status is TaskStatus.IN_PROGRESS

        # O status sem coluna cai no alvo do significado (IN_PROGRESS).
        _, column_id = await BoardRepository(db).default_board_and_column_for_status(
            TaskStatus.BLOCKED, root_team_id=root
        )
    assert column_id == cols["Em Andamento"].id


async def test_creating_with_status_whose_column_was_deleted_lands_on_semantic_target(
    db,
) -> None:
    ws, root, manager, ctx, tree, board, cols = await _world(db)
    with _acting(ws, manager, tree, root):
        await BoardService(db).apagar_coluna(
            board_id=board.id, column_id=cols["Planejado"].id, destino_id=None
        )
    await db.commit()

    async with cliente(db, ctx) as c:
        resp = await c.post(
            "/api/v1/tasks",
            json={
                "title": "vinda do n8n",
                "team_id": str(root),
                "status": "PLANNED",
                "assignee_ids": [str(manager)],
            },
        )
    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert body["column_id"] == str(cols["Backlog"].id)
    assert body["status"] == "BACKLOG"


async def test_list_filters_by_semantic_and_by_column(db) -> None:
    ws, root, manager, ctx, _, _, cols = await _world(db)
    planned = await f.make_task(
        db, workspace_id=ws, created_by=manager, team_id=root, status=TaskStatus.PLANNED
    )
    review = await f.make_task(
        db, workspace_id=ws, created_by=manager, team_id=root, status=TaskStatus.IN_REVIEW
    )
    done = await f.make_task(
        db, workspace_id=ws, created_by=manager, team_id=root, status=TaskStatus.COMPLETED
    )
    await db.commit()

    async with cliente(db, ctx) as c:
        open_or_doing = await c.get(
            "/api/v1/tasks", params=[("semantic", "OPEN"), ("semantic", "IN_PROGRESS")]
        )
        by_column = await c.get(
            "/api/v1/tasks", params={"column_id": str(cols["Aprovação Interna"].id)}
        )
        invalid = await c.get("/api/v1/tasks", params={"semantic": "PLANNED"})

    assert open_or_doing.status_code == 200, open_or_doing.text
    assert {t["id"] for t in open_or_doing.json()["items"]} == {
        str(planned.id),
        str(review.id),
    }
    assert [t["id"] for t in by_column.json()["items"]] == [str(review.id)]
    assert str(done.id) not in {t["id"] for t in open_or_doing.json()["items"]}
    assert invalid.status_code == 422
