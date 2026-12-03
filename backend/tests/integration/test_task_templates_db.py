"""Modelos de tarefa: o catalogo do time raiz, por HTTP."""

from __future__ import annotations

import pytest
from sqlalchemy import select, update

from app.core.tenant import Membership, TeamNode, TenantContext
from app.db.models import TaskTemplate, User
from app.db.models.solicitations import SolicitationForm
from app.modules.auth.domain.permissions import permissions_for_actor
from app.modules.solicitations.application.form_service import SolicitationFormService
from tests.integration import factories as f
from tests.integration.conftest import acting_as, cliente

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
    outsider = await f.make_user(db, workspace_id=ws)
    await f.add_member(db, workspace_id=ws, user_id=outsider, team_id=other_root, role="OPERATOR")
    tree = (
        TeamNode(team_id=root, parent_team_id=None),
        TeamNode(team_id=sub, parent_team_id=root),
        TeamNode(team_id=other_root, parent_team_id=None),
    )
    m = (Membership(team_id=root, role="MANAGER"),)
    ctx = TenantContext(
        workspace_id=ws,
        user_id=manager,
        roles=frozenset({"MANAGER"}),
        permissions=permissions_for_actor(memberships=m, tree=tree, org_role=None),
        memberships=m,
        team_tree=tree,
    )
    return {"ws": ws, "root": root, "sub": sub, "manager": manager, "operator": operator,
            "outsider": outsider, "tree": tree, "ctx": ctx}


def _tree(**over):
    return {
        "title": "Post de vestibular",
        "due_offset": 5,
        "children": [{"title": "Arte", "start_offset": 1, "due_offset": 2}],
        **over,
    }


async def test_created_in_a_subteam_lands_in_the_root(db) -> None:
    w = await _world(db)
    await db.commit()
    async with cliente(db, w["ctx"]) as c:
        r = await c.post("/api/v1/task-templates",
                         json={"team_id": str(w["sub"]), "name": "Vestibular", "tree": _tree()})
        assert r.status_code == 201, r.text
        assert r.json()["team_id"] == str(w["root"])
        assert r.json()["tree"]["children"][0]["due_offset"] == 2
        lista = await c.get("/api/v1/task-templates", params={"team_id": str(w["sub"])})
    assert [m["name"] for m in lista.json()] == ["Vestibular"]


async def test_name_is_unique_per_root_ignoring_case(db) -> None:
    w = await _world(db)
    await db.commit()
    async with cliente(db, w["ctx"]) as c:
        await c.post("/api/v1/task-templates",
                     json={"team_id": str(w["root"]), "name": "Evento", "tree": _tree()})
        r = await c.post("/api/v1/task-templates",
                         json={"team_id": str(w["root"]), "name": "evento", "tree": _tree()})
    assert r.status_code == 409, r.text


async def test_start_after_due_is_refused(db) -> None:
    w = await _world(db)
    await db.commit()
    async with cliente(db, w["ctx"]) as c:
        r = await c.post("/api/v1/task-templates", json={
            "team_id": str(w["root"]), "name": "X",
            "tree": _tree(children=[{"title": "Arte", "start_offset": 3, "due_offset": 2}]),
        })
    assert r.status_code == 422, r.text
    assert "Arte" in r.text


async def test_too_deep_is_refused(db) -> None:
    w = await _world(db)
    await db.commit()
    no = {"title": "6"}
    for nivel in range(5, 0, -1):
        no = {"title": str(nivel), "children": [no]}
    async with cliente(db, w["ctx"]) as c:
        r = await c.post("/api/v1/task-templates",
                         json={"team_id": str(w["root"]), "name": "X", "tree": no})
    assert r.status_code == 422, r.text


async def test_assignee_without_reach_silently_disappears(db) -> None:
    w = await _world(db)
    await db.commit()
    arvore = _tree(assignee_ids=[str(w["operator"]), str(w["outsider"])])
    async with cliente(db, w["ctx"]) as c:
        r = await c.post("/api/v1/task-templates",
                         json={"team_id": str(w["root"]), "name": "X", "tree": arvore})
        assert r.status_code == 201, r.text
        # Quem nao alcanca a raiz nem chega a ser gravado.
        assert r.json()["tree"]["assignee_ids"] == [str(w["operator"])]
        modelo_id = r.json()["id"]

        # Quem sai depois some na leitura, e o banco so muda no proximo salvamento.
        await db.execute(
update(User).where(User.id == w["operator"]).values(is_active=False)
        )
        await db.commit()
        lido = await c.get(f"/api/v1/task-templates/{modelo_id}")
    assert lido.json()["tree"]["assignee_ids"] == []
    gravado = (
        await db.execute(select(TaskTemplate.tree).where(TaskTemplate.id == modelo_id))
    ).scalar_one()
    assert gravado["assignee_ids"] == [str(w["operator"])]


async def test_deleting_releases_the_form(db) -> None:
    w = await _world(db)
    with acting_as(
        workspace_id=w["ws"], user_id=w["manager"], team_tree=w["tree"], org_role="ADMIN"
    ):
        form = await SolicitationFormService(db).criar_formulario(
            team_id=w["root"], slug="arte", title="Arte"
        )
    modelo = TaskTemplate(workspace_id=w["ws"], team_id=w["root"], name="M",
                          tree={"title": "T"}, created_by=w["manager"])
    db.add(modelo)
    await db.flush()
    form_row = await db.get(SolicitationForm, form.id)
    form_row.task_template_id = modelo.id
    await db.commit()
    async with cliente(db, w["ctx"]) as c:
        r = await c.delete(f"/api/v1/task-templates/{modelo.id}")
    assert r.status_code == 204, r.text
    await db.refresh(form_row)
    assert form_row.task_template_id is None
