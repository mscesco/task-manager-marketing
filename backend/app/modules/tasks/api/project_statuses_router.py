"""Router /project-statuses: os status de projeto do time raiz.

Ler: quem ve o time raiz. Criar, editar e apagar: quem tem `project.update`
nele (conferido no servico).
"""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Query, status

from app.core.deps import SessionDep, UoWDep
from app.modules.auth.api.dependencies import TenantContextDep
from app.modules.tasks.api.schemas import (
    ProjectStatusOptionCreateRequest,
    ProjectStatusOptionResponse,
    ProjectStatusOptionUpdateRequest,
)
from app.modules.tasks.application.project_status_service import ProjectStatusService

router = APIRouter(prefix="/project-statuses", tags=["projects"])


@router.get("", response_model=list[ProjectStatusOptionResponse])
async def list_statuses(
    _: TenantContextDep,
    session: SessionDep,
    team_id: uuid.UUID | None = Query(
        None, description="Status da raiz deste time. Ausente = de todas as raizes visiveis."
    ),
) -> list[ProjectStatusOptionResponse]:
    itens = await ProjectStatusService(session).list(team_id)
    return [ProjectStatusOptionResponse.model_validate(i) for i in itens]


@router.post("", response_model=ProjectStatusOptionResponse, status_code=status.HTTP_201_CREATED)
async def create_status(
    payload: ProjectStatusOptionCreateRequest, _: TenantContextDep, uow: UoWDep
) -> ProjectStatusOptionResponse:
    option = await ProjectStatusService(uow.session).create(
        team_id=payload.team_id,
        name=payload.name,
        color=payload.color,
        semantic=payload.semantic,
    )
    resposta = ProjectStatusOptionResponse.model_validate(option)
    await uow.commit()
    return resposta


@router.patch("/{option_id}", response_model=ProjectStatusOptionResponse)
async def update_status(
    option_id: uuid.UUID,
    payload: ProjectStatusOptionUpdateRequest,
    _: TenantContextDep,
    uow: UoWDep,
) -> ProjectStatusOptionResponse:
    option = await ProjectStatusService(uow.session).update(
        option_id=option_id,
        name=payload.name,
        color=payload.color,
        make_target=payload.is_default_target is True,
        position=payload.position,
    )
    resposta = ProjectStatusOptionResponse.model_validate(option)
    await uow.commit()
    return resposta


@router.delete("/{option_id}")
async def delete_status(
    option_id: uuid.UUID,
    _: TenantContextDep,
    uow: UoWDep,
    destination_id: uuid.UUID | None = Query(
        None, description="Para onde vao os projetos deste status (obrigatorio se houver)."
    ),
) -> dict[str, int]:
    movidos = await ProjectStatusService(uow.session).delete(
        option_id=option_id, destination_id=destination_id
    )
    await uow.commit()
    return {"moved": movidos}
