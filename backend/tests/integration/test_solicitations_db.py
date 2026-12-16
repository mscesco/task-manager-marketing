"""Modulo de Solicitacoes: envio publico, fila, triagem e marcacao de tarefa.

    - criacao publica resolve workspace por slug e nasce PENDING;
    - honeypot descarta em silencio (nada persistido);
    - slug desconhecido e rejeitado; lote invalido nao grava nada;
    - fila escopada por tenant, agrupada por envio, filtrada por status;
    - aprovar registra revisor/quando; rejeitar exige justificativa;
    - pedido ja triado nao e triado de novo;
    - HTTP: rota publica sem auth, honeypot indistinguivel, sem `form_id` 422,
      a aba inteira fechada a quem nao tria, rate limit 429.

Os envios de servico passam por um formulario publicado, como a rota exige.
"""

from __future__ import annotations

import uuid
from typing import NamedTuple

import pytest
from sqlalchemy import text

from app.core.tenant import Membership, TenantContext
from app.db.models import Workspace
from app.db.unit_of_work import UnitOfWork
from app.modules.auth.domain.permissions import (
    permissions_for_actor,
    permissions_for_roles,
)
from app.modules.solicitations.application.service import (
    CreatePublicCommand,
    MarkTaskCommand,
    ReviewCommand,
    SolicitationItem,
    SolicitationService,
)
from app.shared.exceptions.base import (
    BusinessRuleError,
    EntityNotFoundError,
    ValidationError,
)
from app.shared.pagination import PageParams
from tests.integration import factories as f
from tests.integration.conftest import acting_as, cliente, mship

pytestmark = pytest.mark.integration


# --------------------------------------------------------
# Helpers
# --------------------------------------------------------
class _Form(NamedTuple):
    slug: str  # do workspace
    id: uuid.UUID
    team: uuid.UUID


_SECOES = ("arte", "divulgacao", "email", "evento", "impressao", "site", "video")


async def _ws_com_formulario(db) -> tuple[uuid.UUID, _Form]:
    """Workspace com slug conhecido e um formulario publicado com `_SECOES`."""
    from app.db.models import SolicitationForm, SolicitationSection

    slug = f"ws-{uuid.uuid4().hex[:8]}"
    ws = Workspace(id=uuid.uuid4(), name="WS Solicitacoes", slug=slug)
    db.add(ws)
    await db.flush()
    time = await f.make_team(db, workspace_id=ws.id)
    form = SolicitationForm(
        id=uuid.uuid4(), workspace_id=ws.id, team_id=time, slug="pedidos",
        title="Pedidos", is_published=True,
    )
    db.add(form)
    await db.flush()
    for posicao, secao in enumerate(_SECOES):
        db.add(SolicitationSection(
            workspace_id=ws.id, form_id=form.id, slug=secao, title=secao,
            position=posicao,
        ))
    await db.flush()
    return ws.id, _Form(slug, form.id, time)


def _item(category: str = "arte", summary: str = "Banner do processo seletivo") -> SolicitationItem:
    return SolicitationItem(
        category=category,
        summary=summary,
        answers=[
            {"label": "Formato da arte", "value": "Digital"},
            {"label": "Para que sera utilizada?", "value": "Divulgar PS"},
        ],
    )


def _cmd(form: _Form, **overrides) -> CreatePublicCommand:
    """Envio padrao: UM item (categoria 'arte'). Use items=[...] pra lote."""
    base = dict(
        workspace_slug=form.slug,
        form_id=form.id,
        requester_name="Maria do Polo",
        requester_email="Maria@Polo.Ex",
        requester_phone="11 99999-0000",
        requester_department="Coordenacao",
        requester_polo="Taboao",
        items=[_item()],
        honeypot="",
    )
    base.update(overrides)
    return CreatePublicCommand(**base)


async def _criar_uma(db, form: _Form, **overrides):
    """Envio de 1 item; devolve a unica solicitacao criada."""
    async with UnitOfWork(db) as uow:
        criadas = await SolicitationService(db).create_public(
            uow, _cmd(form, **overrides)
        )
    assert criadas is not None and len(criadas) == 1
    return criadas[0]


async def _reviewer(db, ws: uuid.UUID, *, role: str = "MANAGER"):
    """Pessoa com `role` no time dono do formulario do workspace."""
    team = (
        await db.execute(
            text("SELECT team_id FROM solicitation_form WHERE workspace_id=:w"),
            {"w": ws},
        )
    ).scalar_one()
    user = await f.make_user(db, workspace_id=ws)
    await f.add_member(db, workspace_id=ws, user_id=user, team_id=team, role=role)
    return team, user


async def _tarefa(db, ws: uuid.UUID, team: uuid.UUID, user: uuid.UUID) -> uuid.UUID:
    """Uma tarefa no time do formulario, para ligar a uma solicitacao."""
    return (await f.make_task(db, workspace_id=ws, created_by=user, team_id=team)).id


# --------------------------------------------------------
# Criacao publica (nivel de servico)
# --------------------------------------------------------
async def test_create_public_persiste_pending_no_workspace_do_slug(db) -> None:
    ws, form = await _ws_com_formulario(db)
    s = await _criar_uma(db, form)

    row = (
        await db.execute(
            text(
                "SELECT workspace_id, status, requester_email, "
                "batch_seq, batch_total FROM solicitation WHERE id=:i"
            ),
            {"i": s.id},
        )
    ).one()
    assert row.workspace_id == ws
    assert row.status == "PENDING"
    # normalizacao: e-mail gravado em minusculas
    assert row.requester_email == "maria@polo.ex"
    # envio de 1 categoria e um lote de 1
    assert (row.batch_seq, row.batch_total) == (1, 1)


async def test_create_public_honeypot_descarta_sem_persistir(db) -> None:
    _, form = await _ws_com_formulario(db)
    async with UnitOfWork(db) as uow:
        s = await SolicitationService(db).create_public(
            uow, _cmd(form, honeypot="http://spam.example")
        )
    assert s is None
    total = (
        await db.execute(text("SELECT count(*) FROM solicitation"))
    ).scalar_one()
    assert total == 0


async def test_create_public_slug_desconhecido_404(db) -> None:
    async with UnitOfWork(db) as uow:
        with pytest.raises(EntityNotFoundError):
            await SolicitationService(db).create_public(
                uow, _cmd(_Form("slug-que-nao-existe", uuid.uuid4(), uuid.uuid4()))
            )


# --------------------------------------------------------
# Fila (tenant + filtro)
# --------------------------------------------------------
async def test_fila_escopada_por_tenant(db) -> None:
    """Solicitacao do WS A NAO aparece na fila lida como WS B."""
    ws_a, form_a = await _ws_com_formulario(db)
    await _criar_uma(db, form_a)

    ws_b, _ = await _ws_com_formulario(db)
    team_b, user_b = await _reviewer(db, ws_b)
    with acting_as(
        workspace_id=ws_b, user_id=user_b, memberships=(mship(team_b, "MANAGER"),)
    ):
        lotes, total = await SolicitationService(db).list_batches(
            params=PageParams(size=100), filtro=None, team_id=None)
    assert (lotes, total) == ([], 0)

    team_a, user_a = await _reviewer(db, ws_a)
    with acting_as(
        workspace_id=ws_a, user_id=user_a, memberships=(mship(team_a, "MANAGER"),)
    ):
        lotes_a, total_a = await SolicitationService(db).list_batches(
            params=PageParams(size=100), filtro=None, team_id=None)
    assert total_a == 1
    assert len(lotes_a[0].items) == 1


async def test_fila_filtra_por_status_e_conta_pendentes(db) -> None:
    """Filtro por status conta ENVIOS; a aba PENDING conta DEMANDAS.

    Duas unidades diferentes na mesma tela, por isso conferidas juntas.
    """
    ws, form = await _ws_com_formulario(db)
    svc = SolicitationService(db)
    s1 = await _criar_uma(db, form)
    await _criar_uma(db, form, items=[_item(summary="Outra")])

    team, user = await _reviewer(db, ws)
    with acting_as(
        workspace_id=ws, user_id=user, memberships=(mship(team, "MANAGER"),)
    ):
        async with UnitOfWork(db) as uow:
            await svc.review(
                uow, ReviewCommand(solicitation_id=s1.id, approve=True, note=None)
            )
        _, pend = await svc.list_batches(
            params=PageParams(size=100), filtro="PENDING", team_id=None)
        _, aprov = await svc.list_batches(
            params=PageParams(size=100), filtro="APPROVED", team_id=None)
        assert pend == 1  # envios com ao menos uma pendente
        assert aprov == 1
        assert (await svc.count_by_tab(None))["PENDING"] == 1  # demandas pendentes

        with pytest.raises(ValidationError):
            await svc.list_batches(params=PageParams(size=100), filtro="QUALQUER", team_id=None)


# --------------------------------------------------------
# Triagem (aprovar / rejeitar)
# --------------------------------------------------------
async def test_aprovar_registra_revisor_e_momento(db) -> None:
    ws, form = await _ws_com_formulario(db)
    svc = SolicitationService(db)
    s = await _criar_uma(db, form)

    team, user = await _reviewer(db, ws)
    with acting_as(
        workspace_id=ws, user_id=user, memberships=(mship(team, "MANAGER"),)
    ):
        async with UnitOfWork(db) as uow:
            out = await svc.review(
                uow, ReviewCommand(solicitation_id=s.id, approve=True, note=None)
            )
    assert out.status == "APPROVED"
    assert out.reviewed_by_user_id == user
    assert out.reviewed_at is not None


async def test_rejeitar_sem_justificativa_falha(db) -> None:
    ws, form = await _ws_com_formulario(db)
    svc = SolicitationService(db)
    s = await _criar_uma(db, form)
    # Guarda o id ANTES da tentativa que vai rolar back: o __aexit__ do UoW
    # faz rollback quando o caso de uso nao commita, e session.rollback()
    # EXPIRA todos os objetos da sessao. Ler `s.id` depois disso dispararia
    # um lazy-load sincrono fora do greenlet (MissingGreenlet).
    sid = s.id

    team, user = await _reviewer(db, ws)
    with acting_as(
        workspace_id=ws, user_id=user, memberships=(mship(team, "MANAGER"),)
    ):
        async with UnitOfWork(db) as uow:
            with pytest.raises(ValidationError):
                await svc.review(
                    uow,
                    ReviewCommand(solicitation_id=sid, approve=False, note="  "),
                )

    # Segue PENDING. Leitura por SQL puro de proposito: prova o estado REAL
    # da linha, sem passar pelo identity map (que acabou de ser expirado).
    status_atual = (
        await db.execute(
            text("SELECT status FROM solicitation WHERE id=:i"), {"i": sid}
        )
    ).scalar_one()
    assert status_atual == "PENDING"


async def test_rejeitar_com_justificativa_persiste_nota(db) -> None:
    ws, form = await _ws_com_formulario(db)
    svc = SolicitationService(db)
    s = await _criar_uma(db, form)

    team, user = await _reviewer(db, ws)
    with acting_as(
        workspace_id=ws, user_id=user, memberships=(mship(team, "MANAGER"),)
    ):
        async with UnitOfWork(db) as uow:
            out = await svc.review(
                uow,
                ReviewCommand(
                    solicitation_id=s.id,
                    approve=False,
                    note="Prazo insuficiente pro porte da demanda.",
                ),
            )
    assert out.status == "REJECTED"
    assert out.review_note == "Prazo insuficiente pro porte da demanda."


async def test_triagem_dupla_bloqueada(db) -> None:
    """Solicitacao ja triada nao pode ser aprovada/rejeitada de novo."""
    ws, form = await _ws_com_formulario(db)
    svc = SolicitationService(db)
    s = await _criar_uma(db, form)

    team, user = await _reviewer(db, ws)
    with acting_as(
        workspace_id=ws, user_id=user, memberships=(mship(team, "MANAGER"),)
    ):
        async with UnitOfWork(db) as uow:
            await svc.review(
                uow, ReviewCommand(solicitation_id=s.id, approve=True, note=None)
            )
        async with UnitOfWork(db) as uow:
            with pytest.raises(BusinessRuleError):
                await svc.review(
                    uow,
                    ReviewCommand(solicitation_id=s.id, approve=False, note="x"),
                )


async def test_review_de_outro_tenant_e_404(db) -> None:
    """Revisor do WS B nao enxerga (logo nao tria) solicitacao do WS A."""
    _ws_a, form_a = await _ws_com_formulario(db)
    svc = SolicitationService(db)
    s = await _criar_uma(db, form_a)

    ws_b, _ = await _ws_com_formulario(db)
    team_b, user_b = await _reviewer(db, ws_b)
    with acting_as(
        workspace_id=ws_b, user_id=user_b, memberships=(mship(team_b, "MANAGER"),)
    ):
        async with UnitOfWork(db) as uow:
            with pytest.raises(EntityNotFoundError):
                await svc.review(
                    uow,
                    ReviewCommand(solicitation_id=s.id, approve=True, note=None),
                )


# --------------------------------------------------------
# HTTP (rota publica + autorizacao + rate limit)
# --------------------------------------------------------
async def _publico(db) -> tuple[str, str]:
    """Slug do workspace e id do formulario publicado, para o corpo HTTP."""
    _ws, form = await _ws_com_formulario(db)
    return form.slug, str(form.id)


def _payload(slug: str, form_id: str, **overrides) -> dict:
    base = {
        "workspace_slug": slug,
        "form_id": form_id,
        "requester_name": "Joao da Sede",
        "requester_email": "joao@teste.dev",
        "requester_phone": "11 98888-7777",
        "requester_department": "RH",
        "requester_polo": "Sede",
        "items": [
            {
                "category": "email",
                "summary": "Comunicado de recesso",
                "answers": [
                    {"label": "O que deseja comunicar?", "value": "Recesso"}
                ],
            }
        ],
        "website": "",
    }
    base.update(overrides)
    return base


def _ip() -> dict:
    """XFF unico por chamada: cada teste ganha um balde proprio no limiter
    (singleton de modulo -- sem isso, os testes disputariam a mesma janela)."""
    return {"X-Forwarded-For": f"10.0.{uuid.uuid4().int % 250}.{uuid.uuid4().int % 250}"}


async def test_http_publico_cria_sem_auth(db) -> None:
    slug, form = await _publico(db)
    async with cliente(db) as client:
        r = await client.post(
            "/api/v1/solicitacoes/publico", json=_payload(slug, form), headers=_ip()
        )
    assert r.status_code == 201
    assert r.json()["protocol"]


async def test_http_publico_sem_form_id_e_recusado(db) -> None:
    """Sem formulario nasceria um pedido orfao, visivel na fila da organizacao
    inteira."""
    slug, form = await _publico(db)
    corpo = _payload(slug, form)
    del corpo["form_id"]
    async with cliente(db) as client:
        r = await client.post("/api/v1/solicitacoes/publico", json=corpo, headers=_ip())
    assert r.status_code == 422
    total = (await db.execute(text("SELECT count(*) FROM solicitation"))).scalar_one()
    assert total == 0


@pytest.mark.parametrize(
    "over",
    [
        {"requester_name": None},
        {"requester_name": "M"},
        {"requester_name": "   "},
        {"requester_name": " M "},
        {
            "items": [
                {
                    "category": "email",
                    "summary": "   ",
                    "answers": [{"label": "O que deseja comunicar?", "value": "x"}],
                }
            ]
        },
        {"requester_email": None},
        {"requester_email": "nao-e-email"},
    ],
)
async def test_http_publico_sem_nome_ou_email_valido_e_recusado(db, over) -> None:
    """Nome e e-mail valem em todo formulario: a fila e organizada por quem
    pediu, e o aviso de mudanca de status precisa do endereco."""
    slug, form = await _publico(db)
    corpo = {
        k: v for k, v in _payload(slug, form, **over).items() if v is not None
    }
    async with cliente(db) as client:
        r = await client.post("/api/v1/solicitacoes/publico", json=corpo, headers=_ip())
    assert r.status_code == 422
    total = (await db.execute(text("SELECT count(*) FROM solicitation"))).scalar_one()
    assert total == 0


async def test_http_honeypot_responde_201_indistinguivel(db) -> None:
    slug, form = await _publico(db)
    async with cliente(db) as client:
        r = await client.post(
            "/api/v1/solicitacoes/publico",
            json=_payload(slug, form, website="http://spam.example"),
            headers=_ip(),
        )
    assert r.status_code == 201
    assert r.json()["protocol"]  # protocolo falso, mesmo formato
    total = (
        await db.execute(text("SELECT count(*) FROM solicitation"))
    ).scalar_one()
    assert total == 0


async def test_http_rate_limit_429_no_estouro(db, monkeypatch) -> None:
    """Mesmo IP alem do teto do ENVIO -> 429; LER o formulario continua
    liberado, porque o envio tem balde proprio."""
    from app.core.rate_limit import public_submit_limiter

    teto = 2
    monkeypatch.setattr(public_submit_limiter, "_max", teto)
    slug, form = await _publico(db)
    ip = _ip()  # UM ip fixo pra este teste
    async with cliente(db) as client:
        for _ in range(teto):
            ok = await client.post(
                "/api/v1/solicitacoes/publico", json=_payload(slug, form), headers=ip
            )
            assert ok.status_code == 201
        bloqueada = await client.post(
            "/api/v1/solicitacoes/publico", json=_payload(slug, form), headers=ip
        )
        leitura = await client.get(
            f"/api/v1/solicitacoes/publico/formularios?workspace={slug}", headers=ip
        )
    assert bloqueada.status_code == 429
    assert leitura.status_code == 200


async def test_http_fila_sem_token_401(db) -> None:
    async with cliente(db) as client:
        r = await client.get("/api/v1/solicitacoes")
    assert r.status_code == 401


@pytest.mark.parametrize("role", ["OPERATOR", "SUPERVISOR"])
async def test_http_sem_permissao_403_em_tudo_inclusive_leitura(db, role) -> None:
    """A aba inteira e fechada, nao so as acoes: o GET tambem exige
    `solicitation.review`, que SUPERVISOR nao tem."""
    ws, form = await _ws_com_formulario(db)
    s = await _criar_uma(db, form)

    team, usuario = await _reviewer(db, ws, role=role)
    ctx = TenantContext(
        workspace_id=ws,
        user_id=usuario,
        roles=frozenset({role}),
        permissions=permissions_for_roles(frozenset({role})),
        memberships=(Membership(team_id=team, role=role),),
    )
    async with cliente(db, ctx) as client:
        assert (await client.get("/api/v1/solicitacoes")).status_code == 403
        assert (
            await client.get(f"/api/v1/solicitacoes/{s.id}")
        ).status_code == 403
        assert (
            await client.post(
                f"/api/v1/solicitacoes/{s.id}/aprovar", json={"note": None}
            )
        ).status_code == 403
        assert (
            await client.post(
                f"/api/v1/solicitacoes/{s.id}/rejeitar", json={"note": "x"}
            )
        ).status_code == 403
        assert (
            await client.post(
                f"/api/v1/solicitacoes/{s.id}/tarefa", json={"created": True}
            )
        ).status_code == 403


@pytest.mark.parametrize("role", ["ADMIN", "MANAGER"])
async def test_http_admin_e_manager_acessam_a_fila(db, role) -> None:
    """O outro lado da trava: quem deve entrar, entra.

    ADMIN e papel de ORGANIZACAO (sem vinculo de time); MANAGER, de time.
    """
    ws, form = await _ws_com_formulario(db)
    await _criar_uma(db, form)

    if role == "ADMIN":
        usuario = await f.make_user(db, workspace_id=ws, org_role="ADMIN")
        ctx = TenantContext(
            workspace_id=ws,
            user_id=usuario,
            roles=frozenset({role}),
            permissions=permissions_for_actor(
                memberships=(), tree=(), org_role="ADMIN"
            ),
            org_role="ADMIN",
        )
    else:
        team, usuario = await _reviewer(db, ws, role=role)
        ctx = TenantContext(
            workspace_id=ws,
            user_id=usuario,
            roles=frozenset({role}),
            permissions=permissions_for_roles(frozenset({role})),
            memberships=(Membership(team_id=team, role=role),),
        )
    async with cliente(db, ctx) as client:
        lista = await client.get("/api/v1/solicitacoes")
    assert lista.status_code == 200
    assert lista.json()["total"] == 1


# --------------------------------------------------------
# Lote (multi-selecao de categorias num unico envio)
# --------------------------------------------------------
async def test_lote_cria_uma_linha_por_categoria_na_ordem_selecionada(db) -> None:
    """3 categorias -> 3 linhas irmas, batch_seq na ordem de selecao."""
    ws, form = await _ws_com_formulario(db)
    async with UnitOfWork(db) as uow:
        criadas = await SolicitationService(db).create_public(
            uow,
            _cmd(
                form,
                items=[
                    _item(category="arte", summary="Banner"),
                    _item(category="divulgacao", summary="Post do PS"),
                    _item(category="impressao", summary="Cartaz A3"),
                ],
            ),
        )
    assert criadas is not None and len(criadas) == 3

    linhas = (
        await db.execute(
            text(
                "SELECT category, batch_id, batch_seq, batch_total, status "
                "FROM solicitation WHERE workspace_id=:w ORDER BY batch_seq"
            ),
            {"w": ws},
        )
    ).all()
    assert [r.category for r in linhas] == ["arte", "divulgacao", "impressao"]
    assert [r.batch_seq for r in linhas] == [1, 2, 3]
    assert {r.batch_total for r in linhas} == {3}
    # mesmo lote -> mesmo protocolo pro solicitante
    assert len({r.batch_id for r in linhas}) == 1
    assert {r.status for r in linhas} == {"PENDING"}


async def test_lote_triagem_independente_por_irma(db) -> None:
    """Aprovar a arte e rejeitar a divulgacao do MESMO envio."""
    ws, form = await _ws_com_formulario(db)
    svc = SolicitationService(db)
    async with UnitOfWork(db) as uow:
        criadas = await svc.create_public(
            uow,
            _cmd(
                form,
                items=[
                    _item(category="arte", summary="Banner"),
                    _item(category="divulgacao", summary="Post do PS"),
                ],
            ),
        )
    assert criadas is not None
    arte, divulgacao = criadas[0].id, criadas[1].id

    team, user = await _reviewer(db, ws)
    with acting_as(
        workspace_id=ws, user_id=user, memberships=(mship(team, "MANAGER"),)
    ):
        async with UnitOfWork(db) as uow:
            await svc.review(
                uow, ReviewCommand(solicitation_id=arte, approve=True, note=None)
            )
        async with UnitOfWork(db) as uow:
            await svc.review(
                uow,
                ReviewCommand(
                    solicitation_id=divulgacao,
                    approve=False,
                    note="Prazo de 10 dias uteis nao atendido.",
                ),
            )

    estados = dict(
        (
            await db.execute(
                text("SELECT id, status FROM solicitation WHERE workspace_id=:w"),
                {"w": ws},
            )
        ).all()
    )
    assert estados[arte] == "APPROVED"
    assert estados[divulgacao] == "REJECTED"


async def test_lote_invalido_nao_grava_nenhuma_linha(db) -> None:
    """Tudo-ou-nada: categoria ruim no meio aborta o envio inteiro."""
    _, form = await _ws_com_formulario(db)
    async with UnitOfWork(db) as uow:
        with pytest.raises(ValidationError):
            await SolicitationService(db).create_public(
                uow,
                _cmd(
                    form,
                    items=[
                        _item(category="arte"),
                        _item(category="categoria-invalida"),
                        _item(category="evento"),
                    ],
                ),
            )
    total = (
        await db.execute(text("SELECT count(*) FROM solicitation"))
    ).scalar_one()
    assert total == 0


async def test_lote_vazio_rejeitado(db) -> None:
    _, form = await _ws_com_formulario(db)
    async with UnitOfWork(db) as uow:
        with pytest.raises(ValidationError):
            await SolicitationService(db).create_public(uow, _cmd(form, items=[]))


async def test_http_lote_um_post_um_protocolo(db) -> None:
    """Multi-selecao NAO vira N requests: um POST so (o rate limit e por IP)."""
    slug, form = await _publico(db)
    payload = _payload(
        slug,
        form,
        items=[
            {
                "category": "arte",
                "summary": "Banner",
                "answers": [{"label": "Formato", "value": "Digital"}],
            },
            {
                "category": "evento",
                "summary": "Aula inaugural",
                "answers": [{"label": "Nome do evento", "value": "Aula"}],
            },
        ],
    )
    async with cliente(db) as client:
        r = await client.post(
            "/api/v1/solicitacoes/publico", json=payload, headers=_ip()
        )
    assert r.status_code == 201
    assert r.json()["created"] == 2
    assert r.json()["protocol"]

    total = (
        await db.execute(text("SELECT count(*) FROM solicitation"))
    ).scalar_one()
    assert total == 2


# --------------------------------------------------------
# Fila AGRUPADA por envio
# --------------------------------------------------------
async def _envio(db, form: _Form, *categorias: str):
    """Cria um envio com N categorias e devolve as linhas."""
    async with UnitOfWork(db) as uow:
        criadas = await SolicitationService(db).create_public(
            uow, _cmd(form, items=[_item(category=c) for c in categorias])
        )
    assert criadas is not None
    return criadas


async def test_fila_agrupa_um_card_por_envio(db) -> None:
    """Envio de 3 categorias = UM lote com 3 itens em ordem."""
    ws, form = await _ws_com_formulario(db)
    await _envio(db, form, "arte", "video", "evento")

    team, user = await _reviewer(db, ws)
    with acting_as(
        workspace_id=ws, user_id=user, memberships=(mship(team, "MANAGER"),)
    ):
        lotes, total = await SolicitationService(db).list_batches(
            params=PageParams(size=100), filtro=None, team_id=None)
    assert total == 1  # UM envio, nao tres demandas
    assert len(lotes[0].items) == 3
    assert [i.batch_seq for i in lotes[0].items] == [1, 2, 3]
    assert [i.category for i in lotes[0].items] == ["arte", "video", "evento"]
    # dados do solicitante sobem pro cabecalho do card
    assert lotes[0].requester_name == "Maria do Polo"


async def test_paginacao_por_envio_nao_parte_lote_ao_meio(db) -> None:
    """`total` conta ENVIOS e nenhum vem incompleto.

    Paginar por LINHA traria 2 das 3 demandas de um envio na pagina 1 e a
    terceira na 2 -- o card apareceria com secoes faltando.
    """
    ws, form = await _ws_com_formulario(db)
    await _envio(db, form, "arte", "video", "evento")  # 3 demandas
    await _envio(db, form, "site", "email")            # 2 demandas
    await _envio(db, form, "impressao")                # 1 demanda

    team, user = await _reviewer(db, ws)
    with acting_as(
        workspace_id=ws, user_id=user, memberships=(mship(team, "MANAGER"),)
    ):
        svc = SolicitationService(db)
        pg1, total = await svc.list_batches(
            params=PageParams(page=1, size=2), filtro=None, team_id=None)
        pg2, _ = await svc.list_batches(
            params=PageParams(page=2, size=2), filtro=None, team_id=None)

    assert total == 3          # ENVIOS, nao as 6 demandas
    assert len(pg1) == 2
    assert len(pg2) == 1
    # cada lote veio INTEIRO (batch_total bate com o que chegou)
    for lote in pg1 + pg2:
        assert len(lote.items) == lote.items[0].batch_total
    # e nenhum envio aparece nas duas paginas
    assert not ({b.batch_id for b in pg1} & {b.batch_id for b in pg2})


async def test_filtro_traz_envio_inteiro_mesmo_com_status_misto(db) -> None:
    """HAVING, nao WHERE: envio com 1 pendente + 2 aprovadas aparece em "Pendentes" com as TRES
    secoes visiveis. Esconder as aprovadas mostraria um card mutilado.
    """
    ws, form = await _ws_com_formulario(db)
    criadas = await _envio(db, form, "arte", "video", "evento")

    team, user = await _reviewer(db, ws)
    with acting_as(
        workspace_id=ws, user_id=user, memberships=(mship(team, "MANAGER"),)
    ):
        svc = SolicitationService(db)
        for alvo in criadas[:2]:  # aprova 2 das 3
            async with UnitOfWork(db) as uow:
                await svc.review(
                    uow,
                    ReviewCommand(solicitation_id=alvo.id, approve=True, note=None),
                )
        lotes, total = await svc.list_batches(
            params=PageParams(size=100), filtro="PENDING", team_id=None)

    assert total == 1
    assert len(lotes[0].items) == 3  # o card vem COMPLETO
    status = sorted(i.status for i in lotes[0].items)
    assert status == ["APPROVED", "APPROVED", "PENDING"]


async def test_filtro_aprovadas_sem_tarefa(db) -> None:
    """O filtro que existe pra demanda aprovada nao sumir."""
    ws, form = await _ws_com_formulario(db)
    criadas = await _envio(db, form, "arte", "video")

    team, user = await _reviewer(db, ws)
    with acting_as(
        workspace_id=ws, user_id=user, memberships=(mship(team, "MANAGER"),)
    ):
        svc = SolicitationService(db)
        for alvo in criadas:
            async with UnitOfWork(db) as uow:
                await svc.review(
                    uow,
                    ReviewCommand(solicitation_id=alvo.id, approve=True, note=None),
                )
        # duas aprovadas, nenhuma virou tarefa ainda
        assert (await svc.count_by_tab(None))["WITHOUT_TASK"] == 2
        _, total = await svc.list_batches(
            params=PageParams(size=100), filtro=None, team_id=None, without_task=True
        )
        assert total == 1

        # marca uma -> some da contagem
        async with UnitOfWork(db) as uow:
            await svc.mark_task(
                uow,
                MarkTaskCommand(
                    solicitation_id=criadas[0].id,
                    created=True,
                    task_id=await _tarefa(db, ws, team, user),
                ),
            )
        assert (await svc.count_by_tab(None))["WITHOUT_TASK"] == 1

        # marca a outra -> o envio inteiro sai do filtro
        async with UnitOfWork(db) as uow:
            await svc.mark_task(
                uow,
                MarkTaskCommand(
                    solicitation_id=criadas[1].id,
                    created=True,
                    task_id=await _tarefa(db, ws, team, user),
                ),
            )
        assert (await svc.count_by_tab(None))["WITHOUT_TASK"] == 0
        _, total_final = await svc.list_batches(
            params=PageParams(size=100), filtro=None, team_id=None, without_task=True
        )
        assert total_final == 0


# --------------------------------------------------------
# Marcacao de tarefa
# --------------------------------------------------------
async def test_marcar_tarefa_exige_aprovada(db) -> None:
    """PENDING e REJECTED nunca podem ter tarefa (guard + CHECK no banco)."""
    ws, form = await _ws_com_formulario(db)
    pendente = await _criar_uma(db, form)
    rejeitada = await _criar_uma(db, form, items=[_item(category="video")])

    team, user = await _reviewer(db, ws)
    with acting_as(
        workspace_id=ws, user_id=user, memberships=(mship(team, "MANAGER"),)
    ):
        svc = SolicitationService(db)
        async with UnitOfWork(db) as uow:
            await svc.review(
                uow,
                ReviewCommand(
                    solicitation_id=rejeitada.id, approve=False, note="fora do prazo"
                ),
            )
        tarefa = await _tarefa(db, ws, team, user)
        for alvo in (pendente.id, rejeitada.id):
            async with UnitOfWork(db) as uow:
                with pytest.raises(BusinessRuleError):
                    await svc.mark_task(
                        uow,
                        MarkTaskCommand(solicitation_id=alvo, created=True, task_id=tarefa),
                    )


async def test_marcar_e_desmarcar_tarefa_registra_quem_e_quando(db) -> None:
    ws, form = await _ws_com_formulario(db)
    s = await _criar_uma(db, form)

    team, user = await _reviewer(db, ws)
    with acting_as(
        workspace_id=ws, user_id=user, memberships=(mship(team, "MANAGER"),)
    ):
        svc = SolicitationService(db)
        async with UnitOfWork(db) as uow:
            await svc.review(
                uow, ReviewCommand(solicitation_id=s.id, approve=True, note=None)
            )
        async with UnitOfWork(db) as uow:
            marcada = await svc.mark_task(
                uow,
                MarkTaskCommand(
                    solicitation_id=s.id,
                    created=True,
                    task_id=await _tarefa(db, ws, team, user),
                ),
            )
        assert marcada.task_created_at is not None
        assert marcada.task_marked_by_user_id == user
        assert marcada.task_id is not None

        # desmarcar limpa os tres campos (erro de marcacao acontece)
        async with UnitOfWork(db) as uow:
            limpa = await svc.mark_task(
                uow, MarkTaskCommand(solicitation_id=s.id, created=False)
            )
        assert limpa.task_created_at is None
        assert limpa.task_marked_by_user_id is None
        assert limpa.task_id is None
