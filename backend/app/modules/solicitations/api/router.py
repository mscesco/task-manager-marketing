"""Router de Solicitacoes: envio publico e triagem.

    POST /solicitacoes/publico            -- publica (sem auth, rate-limited)
    GET  /solicitacoes                    -- fila de triagem (solicitation.read)
    GET  /solicitacoes/{id}               -- detalhe (solicitation.read)
    POST /solicitacoes/{id}/tarefa        -- solicitation.review
    POST /solicitacoes/{id}/criar-tarefa  -- solicitation.review
    POST /solicitacoes/{id}/andamento     -- solicitation.review
    POST /solicitacoes/{id}/aprovar       -- solicitation.review
    POST /solicitacoes/{id}/rejeitar      -- solicitation.review

Defesas da rota publica: rate limit por IP, honeypot (descartado em silencio no
servico), limites de tamanho no schema, categoria validada e 404 generico para
workspace invalido.
"""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Query, status

from app.core.deps import SessionDep, UoWDep
from app.core.rate_limit import public_submit_limiter, rate_limit
from app.modules.auth.api.dependencies import (
    TenantContextDep,
    require_permission,
)
from app.modules.solicitations.api.schemas import (
    AndarRequest,
    BatchItemResponse,
    BatchListResponse,
    BatchResponse,
    CriarTarefaRequest,
    FormOption,
    MarkTaskRequest,
    PublicSolicitationCreateRequest,
    PublicSolicitationCreateResponse,
    ReviewRequest,
    SolicitationResponse,
    TarefaCriadaResponse,
)
from app.modules.solicitations.application.service import (
    AndarCommand,
    CreatePublicCommand,
    CriarTarefaCommand,
    MarkTaskCommand,
    ReviewCommand,
    SolicitationItem,
    SolicitationService,
)
from app.shared.pagination import PageParams

router = APIRouter(prefix="/solicitacoes", tags=["solicitacoes"])


# --------------------------------------------------------
# Publica
# --------------------------------------------------------
@router.post(
    "/publico",
    response_model=PublicSolicitationCreateResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit(public_submit_limiter))],
)
async def create_public_solicitation(
    payload: PublicSolicitationCreateRequest,
    session: SessionDep,
    uow: UoWDep,
) -> PublicSolicitationCreateResponse:
    """Recebe um envio do formulario publico (sem login).

    Um envio pode trazer varias categorias; cada uma vira uma
    solicitacao independente, todas sob o mesmo protocolo.
    """
    criadas = await SolicitationService(session).create_public(
        uow,
        CreatePublicCommand(
            workspace_slug=payload.workspace_slug,
            # Campo a campo: sem esta linha o `form_id` some.
            form_id=payload.form_id,
            requester_name=payload.requester_name,
            requester_email=str(payload.requester_email),
            requester_phone=payload.requester_phone,
            requester_department=payload.requester_department,
            requester_polo=payload.requester_polo,
            items=[
                SolicitationItem(
                    category=item.category,
                    summary=item.summary,
                    answers=[a.model_dump() for a in item.answers],
                )
                for item in payload.items
            ],
            honeypot=payload.website,
        ),
    )
    # Honeypot: criadas None => bot. Devolve protocolo falso no mesmo formato.
    if criadas is None:
        return PublicSolicitationCreateResponse(
            protocol=uuid.uuid4().hex[:8].upper(), created=len(payload.items)
        )
    return PublicSolicitationCreateResponse(
        protocol=str(criadas[0].batch_id).split("-")[0].upper(),
        created=len(criadas),
    )


# --------------------------------------------------------
# Triagem (autenticada)
# --------------------------------------------------------
@router.get(
    "",
    response_model=BatchListResponse,
    dependencies=[Depends(require_permission("solicitation.read"))],
)
async def list_solicitations(
    _: TenantContextDep,
    session: SessionDep,
    page: int = Query(1, ge=1),
    # Dez envios por pagina; o payload traz as `answers` de todas as secoes.
    size: int = Query(10, ge=1, le=50),
    filtro: str | None = Query(
        None,
        alias="status",
        description=(
            "PENDING | APPROVED | IN_PROGRESS | DONE | REJECTED | ACTIVE. "
            "Semantica de LOTE: o envio aparece se QUALQUER "
            "demanda dele casar."
        ),
    ),
    team_id: uuid.UUID | None = Query(
        None,
        description=(
            "Recorta a fila pelos formularios deste time e dos descendentes "
            "dele. Ausente = tudo o que a lente permite."
        ),
    ),
    q: str | None = Query(
        None, max_length=120, description="Nome, e-mail ou protocolo (15/10)."
    ),
    form_id: uuid.UUID | None = Query(None, description="So deste formulario."),
    without_task: bool = Query(
        False, description="So demandas aceitas que ainda nao viraram tarefa."
    ),
) -> BatchListResponse:
    """Fila de triagem agrupada por ENVIO -- um card por submissao.

    Paginacao e por envio (`total` conta submissoes), pra nao partir um
    envio ao meio entre duas paginas.
    """
    service = SolicitationService(session)
    lotes, total = await service.list_batches(
        params=PageParams(page=page, size=size),
        filtro=filtro,
        team_id=team_id,
        search=q,
        form_id=form_id,
        without_task=without_task,
    )
    # Uma consulta para a pagina inteira, nao uma por item.
    todos = [item for lote in lotes for item in lote.items]
    rotulos = await service.rotulos_de_categoria(todos)
    titulos = await service.titulos_das_tarefas(todos)
    formularios = await service.titulos_dos_formularios(todos)
    modelos = await service.modelos_dos_formularios(todos)

    def _com_rotulo(item) -> BatchItemResponse:
        resposta = BatchItemResponse.model_validate(item)
        mudanca: dict = {}
        rotulo = rotulos.get((item.form_id, item.category))
        if rotulo is not None:
            mudanca["category_title"] = rotulo.title
            mudanca["category_emoji"] = rotulo.emoji
            mudanca["category_sla"] = rotulo.sla_text
        # Tarefa apagada nao entra em `titulos`: `task_title` fica `None`.
        if item.task_id is not None:
            mudanca["task_title"] = titulos.get(item.task_id)
        return resposta.model_copy(update=mudanca) if mudanca else resposta

    return BatchListResponse(
        items=[
            BatchResponse(
                batch_id=lote.batch_id,
                # Mesmo protocolo que o solicitante levou embora.
                protocol=str(lote.batch_id).split("-")[0].upper(),
                requester_name=lote.requester_name,
                requester_email=lote.requester_email,
                requester_phone=lote.requester_phone,
                requester_department=lote.requester_department,
                requester_polo=lote.requester_polo,
                created_at=lote.created_at,
                # Um envio e de um formulario so: todos os itens tem o mesmo.
                form_id=lote.items[0].form_id,
                form_title=formularios.get(lote.items[0].form_id),
                form_task_template_id=modelos.get(lote.items[0].form_id, (None, None))[0],
                form_team_id=modelos.get(lote.items[0].form_id, (None, None))[1],
                items=[_com_rotulo(item) for item in lote.items],
            )
            for lote in lotes
        ],
        total=total,
        page=page,
        size=size,
        # Mesma aba e caixinha da lista, para os numeros baterem com a tela.
        tab_totals=await service.count_by_tab(
            team_id, q, form_id, filtro=filtro, without_task=without_task
        ),
        form_options=[
            FormOption(id=fid, title=titulo)
            for fid, titulo in await service.form_options(team_id)
        ],
    )


@router.get(
    "/{solicitation_id}",
    response_model=SolicitationResponse,
    dependencies=[Depends(require_permission("solicitation.read"))],
)
async def get_solicitation(
    solicitation_id: uuid.UUID,
    _: TenantContextDep,
    session: SessionDep,
) -> SolicitationResponse:
    solicitation = await SolicitationService(session).get(solicitation_id)
    return SolicitationResponse.model_validate(solicitation)


@router.post(
    "/{solicitation_id}/tarefa",
    response_model=SolicitationResponse,
    dependencies=[Depends(require_permission("solicitation.review"))],
)
async def mark_task_created(
    solicitation_id: uuid.UUID,
    payload: MarkTaskRequest,
    _: TenantContextDep,
    session: SessionDep,
    uow: UoWDep,
) -> SolicitationResponse:
    """Marca/desmarca "tarefa criada" numa solicitacao APROVADA."""
    solicitation = await SolicitationService(session).mark_task(
        uow,
        MarkTaskCommand(
            solicitation_id=solicitation_id,
            created=payload.created,
            task_ref=payload.task_ref,
            # Campo a campo: declarar no schema nao chega ao dominio.
            task_id=payload.task_id,
        ),
    )
    return SolicitationResponse.model_validate(solicitation)


@router.post(
    "/{solicitation_id}/criar-tarefa",
    response_model=TarefaCriadaResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_permission("solicitation.review"))],
)
async def criar_tarefa_da_solicitacao(
    solicitation_id: uuid.UUID,
    payload: CriarTarefaRequest,
    _: TenantContextDep,
    session: SessionDep,
    uow: UoWDep,
) -> TarefaCriadaResponse:
    """Cria a tarefa a partir do pedido e ja a vincula.

    Devolve a solicitacao e a tarefa, para a tela oferecer "abrir a tarefa".
    """
    solicitation, tarefa = await SolicitationService(session).criar_tarefa(
        uow,
        CriarTarefaCommand(
            solicitation_id=solicitation_id,
            board_id=payload.board_id,
            assignee_ids=payload.assignee_ids,
            tree=payload.tree.model_dump(mode="json") if payload.tree else None,
            base_date=payload.base_date,
        ),
    )
    return TarefaCriadaResponse(
        solicitacao=SolicitationResponse.model_validate(solicitation),
        task_id=tarefa.id,
        task_title=tarefa.title,
    )


@router.post(
    "/{solicitation_id}/andamento",
    response_model=SolicitationResponse,
    dependencies=[Depends(require_permission("solicitation.review"))],
)
async def andar_solicitacao(
    solicitation_id: uuid.UUID,
    payload: AndarRequest,
    _: TenantContextDep,
    session: SessionDep,
    uow: UoWDep,
) -> SolicitationResponse:
    """Move um pedido aceito entre aprovada, em andamento e concluida.

    Separada de `/aprovar` para nao reescrever quem triou e quando.
    """
    solicitation = await SolicitationService(session).andar(
        uow,
        AndarCommand(
            solicitation_id=solicitation_id, novo_status=payload.status
        ),
    )
    return SolicitationResponse.model_validate(solicitation)


@router.post(
    "/{solicitation_id}/aprovar",
    response_model=SolicitationResponse,
    dependencies=[Depends(require_permission("solicitation.review"))],
)
async def approve_solicitation(
    solicitation_id: uuid.UUID,
    payload: ReviewRequest,
    _: TenantContextDep,
    session: SessionDep,
    uow: UoWDep,
) -> SolicitationResponse:
    solicitation = await SolicitationService(session).review(
        uow,
        ReviewCommand(
            solicitation_id=solicitation_id, approve=True, note=payload.note
        ),
    )
    return SolicitationResponse.model_validate(solicitation)


@router.post(
    "/{solicitation_id}/rejeitar",
    response_model=SolicitationResponse,
    dependencies=[Depends(require_permission("solicitation.review"))],
)
async def reject_solicitation(
    solicitation_id: uuid.UUID,
    payload: ReviewRequest,
    _: TenantContextDep,
    session: SessionDep,
    uow: UoWDep,
) -> SolicitationResponse:
    solicitation = await SolicitationService(session).review(
        uow,
        ReviewCommand(
            solicitation_id=solicitation_id, approve=False, note=payload.note
        ),
    )
    return SolicitationResponse.model_validate(solicitation)
