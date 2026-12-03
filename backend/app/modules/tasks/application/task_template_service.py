"""Modelos de tarefa: o catalogo do time raiz.

Mesmo alcance e mesma permissao de categoria e tag (`project.update` na raiz).
Responsavel que nao alcanca mais o time raiz some do modelo: na leitura e na
gravacao. O commit e do Unit of Work, no router.
"""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.tenant import require_tenant
from app.db.models import TaskTemplate
from app.modules.tasks.application.link_service import validar_links
from app.modules.tasks.application.project_label_service import (
    _assert_edita_projeto,
    _nome_valido,
    _raizes_visiveis,
    visible_root,
)
from app.modules.tasks.application.task_guards import user_ids_reaching_root
from app.modules.tasks.domain.task_template import (
    assignee_ids,
    keep_assignees,
    validate_tree,
    walk,
)
from app.shared.exceptions.base import ConflictError, EntityNotFoundError


class TaskTemplateService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def list(self, team_id: uuid.UUID | None) -> list[TaskTemplate]:
        """Os modelos da raiz de `team_id`; sem ele, os de todas as raizes visiveis."""
        stmt = select(TaskTemplate).where(
            TaskTemplate.workspace_id == require_tenant().workspace_id
        )
        if team_id is not None:
            stmt = stmt.where(TaskTemplate.team_id == visible_root(team_id))
        else:
            raizes = _raizes_visiveis()
            if raizes is not None:
                stmt = stmt.where(TaskTemplate.team_id.in_(raizes))
        modelos = list((await self._session.execute(stmt.order_by(TaskTemplate.name))).scalars())
        for m in modelos:
            await self._limpar(m)
        return modelos

    async def get(self, template_id: uuid.UUID) -> TaskTemplate:
        modelo = await self._visivel(template_id)
        await self._limpar(modelo)
        return modelo

    async def create(self, *, team_id: uuid.UUID, name: str, tree: dict[str, Any]) -> TaskTemplate:
        raiz = visible_root(team_id)
        _assert_edita_projeto(raiz)
        nome = _nome_valido(name)
        await self._assert_nome_livre(raiz, nome, exceto=None)
        modelo = TaskTemplate(
            workspace_id=require_tenant().workspace_id,
            team_id=raiz,
            name=nome,
            tree=await self._arvore_valida(raiz, tree),
            created_by=require_tenant().user_id,
        )
        self._session.add(modelo)
        await self._session.flush()
        return modelo

    async def update(
        self, *, template_id: uuid.UUID, name: str | None, tree: dict[str, Any] | None
    ) -> TaskTemplate:
        modelo = await self._visivel(template_id)
        _assert_edita_projeto(modelo.team_id)
        if name is not None:
            nome = _nome_valido(name)
            await self._assert_nome_livre(modelo.team_id, nome, exceto=modelo.id)
            modelo.name = nome
        if tree is not None:
            modelo.tree = await self._arvore_valida(modelo.team_id, tree)
        await self._session.flush()
        return modelo

    async def delete(self, *, template_id: uuid.UUID) -> None:
        """Apaga; o formulario que apontava o modelo fica sem ele (FK SET NULL)."""
        modelo = await self._visivel(template_id)
        _assert_edita_projeto(modelo.team_id)
        await self._session.delete(modelo)
        await self._session.flush()

    # ----------------------------------------------------
    async def _visivel(self, template_id: uuid.UUID) -> TaskTemplate:
        modelo = (
            await self._session.execute(
                select(TaskTemplate).where(
                    TaskTemplate.id == template_id,
                    TaskTemplate.workspace_id == require_tenant().workspace_id,
                )
            )
        ).scalar_one_or_none()
        raizes = _raizes_visiveis()
        # Fora da lente e 404, como id inexistente.
        if modelo is None or (raizes is not None and modelo.team_id not in raizes):
            raise EntityNotFoundError("TaskTemplate", identifier=template_id)
        return modelo

    async def _arvore_valida(self, raiz: uuid.UUID, tree: dict[str, Any]) -> dict[str, Any]:
        validate_tree(tree)
        for no, _ in walk(tree):
            no["links"] = [
                {"title": link.titulo, "url": link.url}
                for link in validar_links([(i["title"], i["url"]) for i in no.get("links", [])])
            ]
        alcancam = await user_ids_reaching_root(
            self._session, user_ids=assignee_ids(tree), root_id=raiz
        )
        return keep_assignees(tree, alcancam)

    async def _limpar(self, modelo: TaskTemplate) -> None:
        """Tira quem nao alcanca mais a raiz, sem gravar (o proximo salvamento grava)."""
        ids = assignee_ids(modelo.tree)
        alcancam = await user_ids_reaching_root(self._session, user_ids=ids, root_id=modelo.team_id)
        if alcancam != ids:
            # `expunge`: a arvore limpa e so para a resposta, nao um UPDATE.
            self._session.expunge(modelo)
            modelo.tree = keep_assignees(modelo.tree, alcancam)

    async def _assert_nome_livre(
        self, raiz: uuid.UUID, nome: str, *, exceto: uuid.UUID | None
    ) -> None:
        stmt = select(TaskTemplate.id).where(
            TaskTemplate.team_id == raiz, func.lower(TaskTemplate.name) == nome.lower()
        )
        if exceto is not None:
            stmt = stmt.where(TaskTemplate.id != exceto)
        if (await self._session.execute(stmt)).first() is not None:
            raise ConflictError("Já existe um modelo com esse nome.", details={"field": "name"})
