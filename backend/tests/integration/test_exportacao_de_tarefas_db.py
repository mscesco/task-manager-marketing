"""A exportacao personalizada de tarefas (Spec 070), pela rota.

Usa o mundo do painel (`test_painel_do_time_db`): t1..t10 no Marketing, tc no
Comercial. Aqui o relogio e o de verdade -- nada depende do "hoje" alem do
estado, que nao e conferido.
"""

from __future__ import annotations

import csv
import io
import uuid
from datetime import UTC, datetime

import pytest
from openpyxl import load_workbook
from sqlalchemy import select

from app.db.models import Comment, Task
from tests.integration import factories as f
from tests.integration.conftest import cliente
from tests.integration.test_painel_do_time_db import _como, _mundo

pytestmark = pytest.mark.integration

URL = "/api/v1/dashboard/export/tasks"
ORIGIN = "http://localhost:3000"


async def _task(db, title: str) -> Task:
    return (await db.execute(select(Task).where(Task.title == title))).scalar_one()


async def _get(db, m, quem: str, query: str):
    with _como(m, quem) as ctx:
        async with cliente(db, ctx) as cli:
            return await cli.get(f"{URL}?under_team_id={m['mkt']}&{query}")


def _linhas(r, aba: str = "Tarefas") -> list[dict]:
    rows = list(load_workbook(io.BytesIO(r.content))[aba].iter_rows(values_only=True))
    return [dict(zip(rows[0], row, strict=True)) for row in rows[1:]]


async def test_todas_em_aberto_entram_com_qualquer_prazo_ou_sem_prazo(db) -> None:
    m = await _mundo(db)
    sem_prazo = await f.make_task(
        db, workspace_id=m["ws"], created_by=m["ger"], team_id=m["mkt"], title="sem prazo"
    )
    await db.flush()
    r = await _get(db, m, "ger", "fields=title&fields=state")
    assert r.status_code == 200, r.text
    assert "tarefas-marketing-" in r.headers["content-disposition"]
    linhas = {lin["Tarefa"]: lin["Estado"] for lin in _linhas(r)}
    # abertas (a bloqueada t7 tambem); sem concluida, cancelada nem Comercial
    assert set(linhas) == {"t1", "t2", "t3", "t10", "t7", "t8", "t9", sem_prazo.title}
    assert linhas["sem prazo"] == "Sem prazo"
    assert linhas["t1"] == "Atrasada"
    # a coluna Bloqueado nao avisa de prazo, mas a tarefa vencida esta atrasada
    assert linhas["t7"] == "Atrasada"


async def test_sem_subtarefas_sai_so_a_tarefa_principal(db) -> None:
    m = await _mundo(db)
    r = await _get(db, m, "ger", "fields=title&subtasks=false")
    assert "t9" not in {lin["Tarefa"] for lin in _linhas(r)}


async def test_campos_saem_na_ordem_fixa_e_subtarefa_herda_o_projeto(db) -> None:
    m = await _mundo(db)
    t8, t9 = await _task(db, "t8"), await _task(db, "t9")
    t8.project_id = await f.make_project(
        db, workspace_id=m["ws"], created_by=m["ger"], team_id=m["mkt"], title="Vestibular"
    )
    t8.description = "**Briefing** completo"
    await f.make_watcher(db, workspace_id=m["ws"], task_id=t8.id, user_id=m["ana"])
    await db.flush()
    r = await _get(
        db, m, "ger",
        f"fields=project&fields=link&fields=id&fields=parent_id&fields=watchers"
        f"&fields=description&fields=created_at&origin={ORIGIN}",
    )
    assert r.status_code == 200, r.text
    linhas = {lin["ID"]: lin for lin in _linhas(r)}
    assert list(next(iter(linhas.values()))) == [
        "ID", "Link", "ID da tarefa principal", "Projeto", "Criada em",
        "Seguidores", "Descrição",
    ]
    a, b = linhas[str(t8.id)], linhas[str(t9.id)]
    assert a["Link"] == f"{ORIGIN}/tarefa/{t8.id}"
    assert (a["Projeto"], a["Seguidores"], a["Descrição"]) == (
        "Vestibular", "Ana", "**Briefing** completo"
    )
    assert (b["Projeto"], b["ID da tarefa principal"]) == ("Vestibular", str(t8.id))


async def test_campo_desconhecido_e_origem_de_fora_dao_422(db) -> None:
    m = await _mundo(db)
    assert (await _get(db, m, "ger", "fields=senha")).status_code == 422
    assert (await _get(db, m, "ger", "fields=title&scope=period")).status_code == 422
    for ruim in ("", "javascript:alert(1)", "http://x.com/caminho"):
        r = await _get(db, m, "ger", f"fields=link&origin={ruim}")
        assert r.status_code == 422, ruim


async def test_comentarios_ultimo_e_todos_sem_os_apagados(db) -> None:
    m = await _mundo(db)
    t1 = await _task(db, "t1")

    def comentario(texto, quando, apagado=False):
        db.add(Comment(
            id=uuid.uuid4(), workspace_id=m["ws"], task_id=t1.id, user_id=m["ger"],
            content=texto, created_at=quando, updated_at=quando,
            deleted_at=quando if apagado else None,
        ))

    comentario("primeiro", datetime(2026, 12, 1, 12, tzinfo=UTC))
    comentario("segundo", datetime(2026, 12, 2, 12, tzinfo=UTC))
    comentario("apagado", datetime(2026, 12, 3, 12, tzinfo=UTC), apagado=True)
    await db.flush()

    r = await _get(db, m, "ger", "fields=title&comments=last")
    t1_lin = next(lin for lin in _linhas(r) if lin["Tarefa"] == "t1")
    assert (t1_lin["Último comentário"], t1_lin["Autor do último comentário"]) == (
        "segundo", "Ger"
    )
    assert t1_lin["Data do último comentário"] == "02/12/2026 09:00"

    r = await _get(db, m, "ger", "fields=title&comments=all")
    assert [c["Comentário"] for c in _linhas(r, "Comentários")] == ["primeiro", "segundo"]

    r = await _get(db, m, "ger", "fields=title&comments=all&format=csv")
    t1_csv = next(
        row for row in csv.DictReader(io.StringIO(r.content.decode("utf-8-sig")), delimiter=";")
        if row["Tarefa"] == "t1"
    )
    assert t1_csv["Comentários"] == (
        "[01/12/2026 09:00] Ger: primeiro\n[02/12/2026 09:00] Ger: segundo"
    )


async def test_csv_tem_bom_ponto_e_virgula_e_formula_vira_texto(db) -> None:
    m = await _mundo(db)
    (await _task(db, "t1")).title = '=HYPERLINK("http://x";"y")'
    await db.flush()
    r = await _get(db, m, "ger", "fields=title&fields=column&format=csv")
    assert r.status_code == 200, r.text
    assert r.headers["content-type"].startswith("text/csv")
    assert r.content.startswith(b"\xef\xbb\xbf")
    texto = r.content.decode("utf-8-sig")
    assert texto.splitlines()[0] == "Tarefa;Coluna"
    assert "'=HYPERLINK" in texto


async def test_por_periodo_da_criacao_inclui_concluidas_e_respeita_a_caixa(db) -> None:
    m = await _mundo(db)
    for t in (await db.execute(select(Task).where(Task.workspace_id == m["ws"]))).scalars():
        t.created_at = datetime(2026, 1, 10, 12, tzinfo=UTC)
    (await _task(db, "t4")).created_at = datetime(2026, 2, 5, 12, tzinfo=UTC)
    (await _task(db, "t1")).created_at = datetime(2026, 2, 6, 12, tzinfo=UTC)
    await db.flush()
    base = "fields=title&scope=period&date_field=created&start=2026-02-01&end=2026-02-28"
    assert {lin["Tarefa"] for lin in _linhas(await _get(db, m, "ger", base))} == {"t1", "t4"}
    so_abertas = await _get(db, m, "ger", f"{base}&done=false")
    assert {lin["Tarefa"] for lin in _linhas(so_abertas)} == {"t1"}

    # Todos os comentarios: so os das tarefas do periodo
    for titulo in ("t1", "t2"):
        db.add(Comment(
            id=uuid.uuid4(), workspace_id=m["ws"], task_id=(await _task(db, titulo)).id,
            user_id=m["ger"], content=f"sobre {titulo}",
        ))
    await db.flush()
    r = await _get(db, m, "ger", f"{base}&comments=all")
    assert [c["Comentário"] for c in _linhas(r, "Comentários")] == ["sobre t1"]


async def test_filtro_de_pessoa_e_de_quem_ve_a_carga(db) -> None:
    m = await _mundo(db)
    r = await _get(db, m, "op", f"fields=title&assignee_id={m['op']}")
    assert r.status_code == 403
