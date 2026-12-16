"""Router /projects. Leitura para qualquer autenticado; escrita por
project.create / project.update / project.delete. Regra de negocio no ProjectService.

A coluna `project.is_archived` existe no banco mas nao tem mais escritor.
"""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import SessionDep, UoWDep
from app.db.models import Project, ProjectStatusOption
from app.db.models.enums import ColumnSemantic, ProjectStatus
from app.modules.auth.api.dependencies import TenantContextDep, require_permission
from app.modules.tasks.api.schemas import (
    ProjectCreateRequest,
    ProjectLabelResponse,
    ProjectListResponse,
    ProjectResponse,
    ProjectStatusOptionResponse,
    ProjectUpdateRequest,
)
from app.modules.tasks.application.project_label_service import labels_for
from app.modules.tasks.application.project_service import (
    CreateProjectCommand,
    ProjectFilters,
    ProjectService,
    UpdateProjectCommand,
)
from app.shared.pagination import PageParams

router = APIRouter(prefix="/projects", tags=["projects"])


async def _respostas(session: AsyncSession, projects: list[Project]) -> list[ProjectResponse]:
    """ProjectResponse com a categoria, as tags e o status de cada projeto."""
    labels = await labels_for(session, projects)
    ids = {p.status_id for p in projects if p.status_id is not None}
    status_por_id = (
        {
            o.id: o
            for o in (
                await session.execute(
                    select(ProjectStatusOption).where(ProjectStatusOption.id.in_(ids))
                )
            ).scalars()
        }
        if ids
        else {}
    )
    respostas = []
    for p in projects:
        categoria, tags = labels[p.id]
        opcao = status_por_id.get(p.status_id) if p.status_id else None
        respostas.append(
            ProjectResponse.model_validate(p).model_copy(
                update={
                    "category": categoria and ProjectLabelResponse.model_validate(categoria),
                    "tags": [ProjectLabelResponse.model_validate(t) for t in tags],
                    "status_option": opcao and ProjectStatusOptionResponse.model_validate(opcao),
                }
            )
        )
    return respostas


# --------------------------------------------------------
# Leitura
# --------------------------------------------------------
@router.get("", response_model=ProjectListResponse)
async def list_projects(
    _: TenantContextDep,
    session: SessionDep,
    page: int = Query(1, ge=1),
    size: int = Query(20, ge=1, le=100),
    project_status: ProjectStatus | None = Query(
        None,
        alias="status",
        deprecated=True,
        description="Vai sair: use `status_id` ou `semantic`.",
    ),
    status_id: uuid.UUID | None = None,
    semantic: list[ColumnSemantic] = Query(
        default_factory=list,
        description="Significado do status (repetivel, casa qualquer um).",
    ),
    include_archived: bool = False,
    team_id: uuid.UUID | None = Query(
        None,
        description=(
            "Recorta pelos projetos deste time e dos descendentes dele. "
            "Ausente = todos os que a lente permite."
        ),
    ),
) -> ProjectListResponse:
    """Lista projetos do workspace dentro da lente de time, paginado.

    `team_id` e opcional de proposito: o selo de projeto precisa de todos que a pessoa alcanca.
    """
    page_result = await ProjectService(session).list_page(
        params=PageParams(page=page, size=size),
        filters=ProjectFilters(
            status=project_status,
            status_id=status_id,
            semantics=tuple(semantic),
            include_archived=include_archived,
            team_id=team_id,
        ),
    )
    return ProjectListResponse(
        items=await _respostas(session, list(page_result.items)),
        total=page_result.total,
        page=page_result.page,
        size=page_result.size,
    )


@router.get("/{project_id}", response_model=ProjectResponse)
async def get_project(
    project_id: uuid.UUID,
    _: TenantContextDep,
    session: SessionDep,
) -> ProjectResponse:
    """Obtem um projeto pelo id.

    Pessoal alheio devolve 404 (privacy-preserving), nao 403.
    """
    project = await ProjectService(session).get(project_id)
    return (await _respostas(session, [project]))[0]


# --------------------------------------------------------
# Escrita
# --------------------------------------------------------
@router.post(
    "",
    response_model=ProjectResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_permission("project.create"))],
)
async def create_project(
    payload: ProjectCreateRequest, uow: UoWDep
) -> ProjectResponse:
    """Cria um projeto COMUM no workspace corrente.

    Pessoais NAO sao criados por esta rota -- so via fluxos internos
    (provisioning, cadastro de membro).
    """
    project = await ProjectService(uow.session).create(
        CreateProjectCommand(
            title=payload.title,
            team_id=payload.team_id,
            description=payload.description,
            status=payload.status,
            status_id=payload.status_id,
            start_date=payload.start_date,
            due_date=payload.due_date,
            category_id=payload.category_id,
            tag_ids=tuple(payload.tag_ids),
        )
    )
    resposta = (await _respostas(uow.session, [project]))[0]
    await uow.commit()
    return resposta


@router.patch(
    "/{project_id}",
    response_model=ProjectResponse,
    dependencies=[Depends(require_permission("project.update"))],
)
async def update_project(
    project_id: uuid.UUID,
    payload: ProjectUpdateRequest,
    uow: UoWDep,
) -> ProjectResponse:
    """Atualiza campos editaveis. Semantica PATCH.

    `created_by` e imutavel por design (nao entra no payload).
    """
    project = await ProjectService(uow.session).update(
        project_id=project_id,
        command=UpdateProjectCommand(
            title=payload.title,
            description=payload.description,
            status=payload.status,
            status_id=payload.status_id,
            start_date=payload.start_date,
            due_date=payload.due_date,
            set_category="category_id" in payload.model_fields_set,
            category_id=payload.category_id,
            tag_ids=None if payload.tag_ids is None else tuple(payload.tag_ids),
        ),
    )
    resposta = (await _respostas(uow.session, [project]))[0]
    await uow.commit()
    return resposta


@router.delete(
    "/{project_id}",
    response_model=ProjectResponse,
    dependencies=[Depends(require_permission("project.delete"))],
)
async def delete_project(
    project_id: uuid.UUID, uow: UoWDep
) -> ProjectResponse:
    """Soft-delete: marca deleted_at. 200 com body.

    Pessoal NAO pode ser deletado (409).
    """
    project = await ProjectService(uow.session).soft_delete(
        project_id=project_id
    )
    await uow.commit()
    return ProjectResponse.model_validate(project)
