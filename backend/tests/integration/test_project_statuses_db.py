"""Status de projeto por time raiz: catalogo, entrada do projeto e o ENUM derivado."""

from __future__ import annotations

import uuid

import pytest
from sqlalchemy import select

from app.core.tenant import Membership, TeamNode, TenantContext
from app.db.models import Project, ProjectStatusOption
from app.modules.auth.domain.permissions import permissions_for_actor
from app.modules.tasks.application.project_status_service import (
    CODE_NO_DESTINATION,
    CODE_REQUIRED_SEMANTIC,
)
from tests.integration import factories as f
from tests.integration.conftest import cliente

pytestmark = pytest.mark.integration


async def _world(db):
    ws = await f.make_workspace(db)
    root = await f.make_team(db, workspace_id=ws)
    sub = await f.make_team(db, workspace_id=ws, parent_team_id=root)
    other_root = await f.make_team(db, workspace_id=ws)
    manager = await f.make_user(db, workspace_id=ws)
    await f.add_member(db, workspace_id=ws, user_id=manager, team_id=root, role="MANAGER")
    operator = await f.make_user(db, workspace_id=ws)
    await f.add_member(db, workspace_id=ws, user_id=operator, team_id=sub, role="OPERATOR")
    tree = (
        TeamNode(team_id=root, parent_team_id=None),
        TeamNode(team_id=sub, parent_team_id=root),
        TeamNode(team_id=other_root, parent_team_id=None),
    )

    def ctx(user, team, role):
        m = (Membership(team_id=team, role=role),)
        return TenantContext(
            workspace_id=ws,
            user_id=user,
            roles=frozenset({role}),
            permissions=permissions_for_actor(memberships=m, tree=tree, org_role=None),
            memberships=m,
            team_tree=tree,
        )

    return {
        "ws": ws,
        "root": root,
        "sub": sub,
        "other_root": other_root,
        "manager": manager,
        "ctx": ctx(manager, root, "MANAGER"),
        "ctx_op": ctx(operator, sub, "OPERATOR"),
    }


async def _options(db, team):
    rows = await db.execute(
        select(ProjectStatusOption)
        .where(ProjectStatusOption.team_id == team)
        .order_by(ProjectStatusOption.position)
    )
    return {o.name: o for o in rows.scalars()}


async def test_root_team_starts_with_the_five_statuses(db) -> None:
    w = await _world(db)
    opts = await _options(db, w["root"])
    assert list(opts) == ["Planejamento", "Ativo", "Bloqueado", "Concluído", "Cancelado"]
    assert await _options(db, w["sub"]) == {}


async def test_project_without_status_enters_the_open_target(db) -> None:
    w = await _world(db)
    await db.commit()
    async with cliente(db, w["ctx"]) as c:
        r = await c.post("/api/v1/projects", json={"title": "P", "team_id": str(w["sub"])})
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["status"] == "PLANNING"
    assert body["status_option"]["name"] == "Planejamento"
    assert body["status_option"]["semantic"] == "OPEN"


async def test_legacy_status_on_create_still_works_and_sets_completed_at(db) -> None:
    w = await _world(db)
    await db.commit()
    async with cliente(db, w["ctx"]) as c:
        r = await c.post(
            "/api/v1/projects",
            json={"title": "P", "team_id": str(w["root"]), "status": "COMPLETED"},
        )
    assert r.status_code == 201, r.text
    assert r.json()["status_option"]["name"] == "Concluído"
    assert r.json()["completed_at"] is not None


async def test_custom_done_status_completes_and_leaving_it_reopens(db) -> None:
    w = await _world(db)
    pid = await f.make_project(
        db, workspace_id=w["ws"], created_by=w["manager"], team_id=w["root"]
    )
    await db.commit()
    async with cliente(db, w["ctx"]) as c:
        novo = await c.post(
            "/api/v1/project-statuses",
            json={"team_id": str(w["root"]), "name": "Entregue", "color": "green",
                  "semantic": "DONE"},
        )
        assert novo.status_code == 201, novo.text
        assert novo.json()["is_default_target"] is False
        feito = await c.patch(
            f"/api/v1/projects/{pid}", json={"status_id": novo.json()["id"]}
        )
        aberto = await c.patch(f"/api/v1/projects/{pid}", json={"status": "PLANNING"})

    assert feito.status_code == 200, feito.text
    assert feito.json()["status"] == "COMPLETED"
    assert feito.json()["completed_at"] is not None
    assert aberto.json()["status_option"]["name"] == "Planejamento"
    assert aberto.json()["completed_at"] is None


async def test_status_from_another_root_is_refused(db) -> None:
    w = await _world(db)
    alheio = (await _options(db, w["other_root"]))["Ativo"]
    await db.commit()
    async with cliente(db, w["ctx"]) as c:
        r = await c.post(
            "/api/v1/projects",
            json={"title": "P", "team_id": str(w["root"]), "status_id": str(alheio.id)},
        )
    assert r.status_code == 422, r.text


async def test_deleting_a_status_in_use_asks_where_the_projects_go(db) -> None:
    w = await _world(db)
    ativo = (await _options(db, w["root"]))["Ativo"]
    pid = await f.make_project(db, workspace_id=w["ws"], created_by=w["manager"], team_id=w["root"])
    (await db.get(Project, pid)).status_id = ativo.id
    await db.commit()
    async with cliente(db, w["ctx"]) as c:
        r = await c.delete(f"/api/v1/project-statuses/{ativo.id}")
    assert r.status_code == 422, r.text
    assert r.json()["error"]["code"] == CODE_NO_DESTINATION


async def test_deleting_bridge_status_moves_projects_and_legacy_writes_fall_to_target(db) -> None:
    w = await _world(db)
    opts = await _options(db, w["root"])
    pid = await f.make_project(db, workspace_id=w["ws"], created_by=w["manager"], team_id=w["root"])
    projeto = await db.get(Project, pid)
    projeto.status_id = opts["Bloqueado"].id
    await db.commit()

    async with cliente(db, w["ctx"]) as c:
        apagou = await c.delete(
            f"/api/v1/project-statuses/{opts['Bloqueado'].id}",
            params={"destination_id": str(opts["Ativo"].id)},
        )
        depois = await c.get(f"/api/v1/projects/{pid}")
        # O n8n ainda manda BLOCKED: cai no alvo de Fazendo.
        legado = await c.patch(f"/api/v1/projects/{pid}", json={"status": "BLOCKED"})

    assert apagou.status_code == 200, apagou.text
    assert apagou.json() == {"moved": 1}
    assert depois.json()["status_option"]["name"] == "Ativo"
    assert legado.status_code == 200, legado.text
    assert legado.json()["status_option"]["name"] == "Ativo"


async def test_last_open_target_cannot_be_deleted(db) -> None:
    w = await _world(db)
    planejamento = (await _options(db, w["root"]))["Planejamento"]
    await db.commit()
    async with cliente(db, w["ctx"]) as c:
        recusa = await c.delete(f"/api/v1/project-statuses/{planejamento.id}")
    assert recusa.status_code == 422
    assert recusa.json()["error"]["code"] == CODE_REQUIRED_SEMANTIC


async def test_deleting_a_target_hands_it_to_a_sibling(db) -> None:
    w = await _world(db)
    planejamento = (await _options(db, w["root"]))["Planejamento"]
    await db.commit()
    async with cliente(db, w["ctx"]) as c:
        ideia = await c.post(
            "/api/v1/project-statuses",
            json={"team_id": str(w["root"]), "name": "Ideia", "semantic": "OPEN"},
        )
        apagou = await c.delete(f"/api/v1/project-statuses/{planejamento.id}")
        lista = await c.get("/api/v1/project-statuses", params={"team_id": str(w["root"])})
    assert apagou.status_code == 200, apagou.text
    alvo = next(o for o in lista.json() if o["semantic"] == "OPEN")
    assert alvo["id"] == ideia.json()["id"]
    assert alvo["is_default_target"] is True
    assert [o["position"] for o in lista.json()] == list(range(len(lista.json())))


async def test_operator_without_project_update_cannot_edit_the_catalog(db) -> None:
    w = await _world(db)
    await db.commit()
    async with cliente(db, w["ctx_op"]) as c:
        r = await c.post(
            "/api/v1/project-statuses",
            json={"team_id": str(w["sub"]), "name": "Meu", "semantic": "OPEN"},
        )
    assert r.status_code == 403, r.text


async def test_list_filters_projects_by_semantic(db) -> None:
    w = await _world(db)
    opts = await _options(db, w["root"])
    kw = {"workspace_id": w["ws"], "created_by": w["manager"], "team_id": w["root"]}
    aberto = await f.make_project(db, **kw)
    feito = await f.make_project(db, **kw)
    (await db.get(Project, feito)).status_id = opts["Concluído"].id
    await db.commit()
    async with cliente(db, w["ctx"]) as c:
        r = await c.get("/api/v1/projects", params={"semantic": "DONE"})
    assert [uuid.UUID(p["id"]) for p in r.json()["items"]] == [feito]
    assert aberto not in [uuid.UUID(p["id"]) for p in r.json()["items"]]
