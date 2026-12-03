"""Router /task-templates: os modelos de tarefa do time raiz.

Ler: quem ve o time raiz. Criar, editar e apagar: quem tem `project.update`
nele (conferido no servico).
"""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Query, Response, status

from app.core.deps import SessionDep, UoWDep
from app.modules.auth.api.dependencies import TenantContextDep
from app.modules.tasks.api.schemas import (
    TaskTemplateCreateRequest,
    TaskTemplateDraftResponse,
    TaskTemplateResponse,
    TaskTemplateUpdateRequest,
)
from app.modules.tasks.application.task_template_service import TaskTemplateService

router = APIRouter(prefix="/task-templates", tags=["tasks"])


@router.get("", response_model=list[TaskTemplateResponse])
async def list_templates(
    _: TenantContextDep,
    session: SessionDep,
    team_id: uuid.UUID | None = Query(
        None, description="Modelos da raiz deste time. Ausente = de todas as raizes visiveis."
    ),
) -> list[TaskTemplateResponse]:
    modelos = await TaskTemplateService(session).list(team_id)
    return [TaskTemplateResponse.model_validate(m) for m in modelos]


@router.post("/from-task/{task_id}", response_model=TaskTemplateDraftResponse)
async def draft_from_task(
    task_id: uuid.UUID, _: TenantContextDep, session: SessionDep
) -> TaskTemplateDraftResponse:
    """O rascunho de "Salvar como modelo". Nao grava: quem salva e o POST comum."""
    rascunho = await TaskTemplateService(session).draft_from_task(task_id)
    return TaskTemplateDraftResponse(**rascunho)


@router.get("/{template_id}", response_model=TaskTemplateResponse)
async def get_template(
    template_id: uuid.UUID, _: TenantContextDep, session: SessionDep
) -> TaskTemplateResponse:
    return TaskTemplateResponse.model_validate(await TaskTemplateService(session).get(template_id))


@router.post("", response_model=TaskTemplateResponse, status_code=status.HTTP_201_CREATED)
async def create_template(
    payload: TaskTemplateCreateRequest, _: TenantContextDep, uow: UoWDep
) -> TaskTemplateResponse:
    modelo = await TaskTemplateService(uow.session).create(
        team_id=payload.team_id, name=payload.name, tree=payload.tree.model_dump(mode="json")
    )
    resposta = TaskTemplateResponse.model_validate(modelo)
    await uow.commit()
    return resposta


@router.patch("/{template_id}", response_model=TaskTemplateResponse)
async def update_template(
    template_id: uuid.UUID,
    payload: TaskTemplateUpdateRequest,
    _: TenantContextDep,
    uow: UoWDep,
) -> TaskTemplateResponse:
    modelo = await TaskTemplateService(uow.session).update(
        template_id=template_id,
        name=payload.name,
        tree=payload.tree.model_dump(mode="json") if payload.tree else None,
    )
    resposta = TaskTemplateResponse.model_validate(modelo)
    await uow.commit()
    return resposta


@router.delete("/{template_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_template(template_id: uuid.UUID, _: TenantContextDep, uow: UoWDep) -> Response:
    await TaskTemplateService(uow.session).delete(template_id=template_id)
    await uow.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
