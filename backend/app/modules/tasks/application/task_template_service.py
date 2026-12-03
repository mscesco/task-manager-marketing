"""Modelos de tarefa: o catalogo do time raiz.

Mesmo alcance e mesma permissao de categoria e tag (`project.update` na raiz).
Responsavel que nao alcanca mais o time raiz some do modelo: na leitura e na
gravacao. O commit e do Unit of Work, no router.
"""

from __future__ import annotations

import uuid
from datetime import date
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.tenant import require_tenant
from app.db.models import Task, TaskTemplate
from app.modules.tasks.application.collaboration_service import CollaborationService
from app.modules.tasks.application.link_service import validar_links
from app.modules.tasks.application.project_label_service import (
    _assert_edita_projeto,
    _nome_valido,
    _raizes_visiveis,
    visible_root,
)
from app.modules.tasks.application.task_guards import (
    TaskScopeGuards,
    user_can_view_team,
    user_ids_reaching_root,
)
from app.modules.tasks.application.task_service import CreateTaskCommand, TaskService
from app.modules.tasks.domain.dashboard import workspace_now
from app.modules.tasks.domain.task_template import (
    assignee_ids,
    date_at,
    keep_assignees,
    offset_from,
    validate_tree,
    walk,
)
from app.modules.tasks.infrastructure.attachment_repository import (
    AttachmentRepository,
    NovoLink,
)
from app.modules.tasks.infrastructure.task_repository import TaskRepository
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

    async def create_task(
        self,
        *,
        template_id: uuid.UUID,
        team_id: uuid.UUID,
        board_id: uuid.UUID | None,
        project_id: uuid.UUID | None,
        base_date: date | None,
        tree: dict[str, Any] | None,
        assignee_ids: list[uuid.UUID] | None,
        title: str | None = None,
        description: str | None = None,
    ) -> Task:
        """Cria a tarefa e as subtarefas do modelo, numa transacao so.

        `tree` e a arvore revisada na tela; sem ela vale a do modelo, so com os
        responsaveis que enxergam o time de destino. `assignee_ids` troca os da
        tarefa principal. Onde ninguem sobra, entra quem cria. `title` e
        `description` trocam os da principal (a solicitacao manda os do pedido).
        """
        modelo = await self.get(template_id)
        arvore = modelo.tree if tree is None else self._validar(tree)
        if assignee_ids is not None:
            arvore = {**arvore, "assignee_ids": [str(a) for a in assignee_ids]}
        if title is not None:
            arvore = {**arvore, "title": title}
        if description is not None:
            arvore = {**arvore, "description": description}
        return await self._criar_no(
            TaskService(self._session),
            arvore,
            base=base_date or workspace_now().today,
            padrao=tree is None,
            escolhidos_na_raiz=assignee_ids is not None,
            team_id=team_id,
            board_id=board_id,
            project_id=project_id,
            parent=None,
        )

    async def draft_from_task(self, task_id: uuid.UUID) -> dict[str, Any]:
        """O rascunho de "Salvar como modelo": a arvore da tarefa, sem gravar.

        As datas viram dias contados do inicio da principal (ou do dia em que
        ela nasceu). Arquivadas ficam de fora.
        """
        repo = TaskRepository(self._session)
        task = await repo.get_by_id_or_raise(task_id)
        await TaskScopeGuards(self._session).assert_visible(task)
        base = task.start_date or workspace_now(task.created_at).today
        collab = CollaborationService(self._session)
        links = AttachmentRepository(self._session)

        async def no(t: Task) -> dict[str, Any]:
            filhas = await repo.list_children(parent_task_id=t.id)
            return {
                "title": t.title,
                "description": t.description,
                "start_offset": offset_from(base, t.start_date),
                "due_offset": offset_from(base, t.due_date),
                "assignee_ids": [str(a) for a in await collab.assignee_ids_for(t)],
                "links": [
                    {"title": a.title, "url": a.url} for a in await links.list_links(task_id=t.id)
                ],
                "children": [await no(f) for f in filhas],
            }

        return {"name": task.title[:120], "tree": await no(task)}

    async def _criar_no(
        self,
        tasks: TaskService,
        no: dict[str, Any],
        *,
        base: date,
        padrao: bool,
        escolhidos_na_raiz: bool,
        team_id: uuid.UUID,
        board_id: uuid.UUID | None,
        project_id: uuid.UUID | None,
        parent: Task | None,
    ) -> Task:
        pessoas = [uuid.UUID(str(a)) for a in no.get("assignee_ids", [])]
        if padrao and not (parent is None and escolhidos_na_raiz):
            # Padrao do modelo: quem nao enxerga o time de destino fica de fora, calado.
            destino = parent.team_id if parent is not None else team_id
            pessoas = [
                p for p in pessoas
                if await user_can_view_team(self._session, team_id=destino, user_id=p)
            ]
        task = await tasks.create(
            CreateTaskCommand(
                title=no["title"],
                description=no.get("description", ""),
                project_id=parent.project_id if parent is not None else project_id,
                parent_task_id=parent.id if parent is not None else None,
                team_id=None if parent is not None else team_id,
                board_id=None if parent is not None else board_id,
                start_date=date_at(base, no.get("start_offset")),
                due_date=date_at(base, no.get("due_offset")),
                assignee_ids=pessoas or [require_tenant().user_id],
            )
        )
        if no.get("links"):
            await AttachmentRepository(self._session).replace_links(
                [NovoLink(title=i["title"], url=i["url"]) for i in no["links"]], task_id=task.id
            )
        for filho in no.get("children", []):
            await self._criar_no(
                tasks, filho, base=base, padrao=padrao, escolhidos_na_raiz=False,
                team_id=team_id, board_id=board_id, project_id=project_id, parent=task,
            )
        return task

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

    @staticmethod
    def _validar(tree: dict[str, Any]) -> dict[str, Any]:
        """Limites da arvore e links limpos (mesma regra dos links da tarefa)."""
        validate_tree(tree)
        for no, _ in walk(tree):
            no["links"] = [
                {"title": link.title, "url": link.url}
                for link in validar_links([(i["title"], i["url"]) for i in no.get("links", [])])
            ]
        return tree

    async def _arvore_valida(self, raiz: uuid.UUID, tree: dict[str, Any]) -> dict[str, Any]:
        self._validar(tree)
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
