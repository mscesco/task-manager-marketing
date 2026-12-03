"""Modelos de tarefa: o catalogo do time raiz, por HTTP."""

from __future__ import annotations

import uuid

import pytest
from sqlalchemy import func, select, update

from app.core.tenant import Membership, TeamNode, TenantContext
from app.db.models import Task, TaskTemplate, User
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


# ---------------------------------------------------------- criar a partir do modelo
async def _modelo(db, w, tree):
    modelo = TaskTemplate(workspace_id=w["ws"], team_id=w["root"], name="M",
                          tree=tree, created_by=w["manager"])
    db.add(modelo)
    await db.commit()
    return str(modelo.id)


async def _arvore_criada(db, raiz_id):
    raiz = await db.get(Task, raiz_id)
    filhas = (await db.execute(select(Task).where(Task.parent_task_id == raiz.id))).scalars().all()
    return raiz, list(filhas)


async def test_dates_count_from_the_base_date(db) -> None:
    w = await _world(db)
    modelo = await _modelo(db, w, _tree())
    async with cliente(db, w["ctx"]) as c:
        r = await c.post("/api/v1/tasks/from-template", json={
            "template_id": modelo, "team_id": str(w["sub"]), "base_date": "2026-12-28",
        })
    assert r.status_code == 201, r.text
    assert r.json()["due_date"] == "2027-01-02"
    raiz, filhas = await _arvore_criada(db, uuid.UUID(r.json()["id"]))
    assert raiz.team_id == w["sub"]
    assert [(t.title, str(t.start_date), str(t.due_date)) for t in filhas] == [
        ("Arte", "2026-12-29", "2026-12-30")
    ]


async def test_default_assignees_without_reach_drop_and_creator_fills_in(db) -> None:
    w = await _world(db)
    modelo = await _modelo(db, w, _tree(
        assignee_ids=[str(w["operator"])],
        children=[{"title": "Arte", "assignee_ids": [str(w["outsider"])]}],
    ))
    async with cliente(db, w["ctx"]) as c:
        r = await c.post("/api/v1/tasks/from-template",
                         json={"template_id": modelo, "team_id": str(w["sub"])})
    assert r.status_code == 201, r.text
    assert r.json()["assignee_ids"] == [str(w["operator"])]
    _, filhas = await _arvore_criada(db, uuid.UUID(r.json()["id"]))
    async with cliente(db, w["ctx"]) as c:
        filha = await c.get(f"/api/v1/tasks/{filhas[0].id}")
    # Quem nao enxerga o time sai calado; sem ninguem, entra quem cria.
    assert filha.json()["assignee_ids"] == [str(w["manager"])]


async def test_revised_tree_wins_and_failure_creates_nothing(db) -> None:
    w = await _world(db)
    modelo = await _modelo(db, w, _tree())
    revisada = {"title": "Revisada", "children": [
        {"title": "Arte", "assignee_ids": [str(w["outsider"])]},
    ]}
    async with cliente(db, w["ctx"]) as c:
        r = await c.post("/api/v1/tasks/from-template", json={
            "template_id": modelo, "team_id": str(w["sub"]), "tree": revisada,
        })
    # Escolha explicita de quem nao alcanca e recusada, e nada nasce.
    assert r.status_code == 422, r.text
    titulos = (await db.execute(select(Task.title).where(Task.workspace_id == w["ws"]))).scalars()
    assert "Revisada" not in list(titulos)


async def test_draft_from_task_turns_dates_into_offsets(db) -> None:
    w = await _world(db)
    await db.commit()
    async with cliente(db, w["ctx"]) as c:
        mae = await c.post("/api/v1/tasks", json={
            "title": "Feira", "team_id": str(w["sub"]), "start_date": "2026-12-10",
            "due_date": "2026-12-15", "assignee_ids": [str(w["operator"])],
        })
        assert mae.status_code == 201, mae.text
        await c.post("/api/v1/tasks", json={
            "title": "Estande", "parent_task_id": mae.json()["id"], "due_date": "2026-12-12",
            "assignee_ids": [str(w["manager"])],
        })
        r = await c.post(f"/api/v1/task-templates/from-task/{mae.json()['id']}")
    assert r.status_code == 200, r.text
    tree = r.json()["tree"]
    assert (tree["start_offset"], tree["due_offset"]) == (0, 5)
    assert tree["assignee_ids"] == [str(w["operator"])]
    assert [(f["title"], f["due_offset"]) for f in tree["children"]] == [("Estande", 2)]
    assert await db.scalar(select(func.count()).select_from(TaskTemplate)) == 0


async def test_links_are_kept(db) -> None:
    w = await _world(db)
    await db.commit()
    arvore = _tree(links=[{"title": "Pasta", "url": "https://drive.google.com/x"}])
    async with cliente(db, w["ctx"]) as c:
        r = await c.post("/api/v1/task-templates",
                         json={"team_id": str(w["root"]), "name": "X", "tree": arvore})
        assert r.status_code == 201, r.text
        criada = await c.post("/api/v1/tasks/from-template",
                              json={"template_id": r.json()["id"], "team_id": str(w["sub"])})
        links = await c.get(f"/api/v1/tasks/{criada.json()['id']}/links")
    assert [link["url"] for link in links.json()] == ["https://drive.google.com/x"]


async def test_team_listing_says_where_templates_are_managed(db) -> None:
    w = await _world(db)
    await db.commit()
    async with cliente(db, w["ctx"]) as c:
        r = await c.get("/api/v1/workspaces/current/teams")
    flags = {i["id"]: i["can_manage_templates"] for i in r.json()["items"]}
    assert flags[str(w["root"])] is True
    assert flags[str(w["sub"])] is False
