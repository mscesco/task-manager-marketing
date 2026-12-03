"""Status de projeto do time raiz: o catalogo e como um projeto entra num status.

Mesmo alcance e mesma permissao de categoria e tag (`project.update` na raiz).
O commit e do Unit of Work, no router.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

from sqlalchemy import case, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.tenant import require_tenant
from app.db.models import Project, ProjectStatusOption
from app.db.models.enums import ColumnSemantic, ProjectStatus
from app.modules.tasks.application.project_label_service import (
    _assert_edita_projeto,
    _cor_valida,
    _nome_valido,
    _raizes_visiveis,
    visible_root,
)
from app.modules.tasks.domain.project_status_defaults import (
    DEFAULTS,
    SEMANTIC_BY_LEGACY,
    derived_legacy,
)
from app.shared.exceptions.base import (
    ConflictError,
    EntityNotFoundError,
    ValidationError,
)

CODE_NO_DESTINATION = "status_sem_destino"
CODE_REQUIRED_SEMANTIC = "status_semantica_obrigatoria"

#: Todo projeto nasce em OPEN e "concluir" procura DONE: o time nao fica sem esses alvos.
REQUIRED_SEMANTICS = frozenset({ColumnSemantic.OPEN, ColumnSemantic.DONE})

Option = ProjectStatusOption


class ProjectStatusService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def list(self, team_id: uuid.UUID | None) -> list[Option]:
        """Os status da raiz de `team_id`; sem ele, os de todas as raizes visiveis."""
        stmt = select(Option).where(Option.workspace_id == require_tenant().workspace_id)
        if team_id is not None:
            stmt = stmt.where(Option.team_id == visible_root(team_id))
        else:
            raizes = _raizes_visiveis()
            if raizes is not None:
                stmt = stmt.where(Option.team_id.in_(raizes))
        stmt = stmt.order_by(Option.team_id, Option.position)
        return list((await self._session.execute(stmt)).scalars())

    async def create(
        self, *, team_id: uuid.UUID, name: str, color: str, semantic: ColumnSemantic
    ) -> Option:
        raiz = visible_root(team_id)
        _assert_edita_projeto(raiz)
        nome = _nome_valido(name)
        await self._assert_name_free(raiz, nome, exceto=None)
        irmaos = await self._options(raiz)
        option = Option(
            workspace_id=require_tenant().workspace_id,
            team_id=raiz,
            name=nome,
            color=_cor_valida(color),
            semantic=semantic,
            position=len(irmaos),
            # O primeiro de um significado vira o alvo dele.
            is_default_target=not any(o.semantic is semantic for o in irmaos),
        )
        self._session.add(option)
        await self._session.flush()
        return option

    async def update(
        self,
        *,
        option_id: uuid.UUID,
        name: str | None = None,
        color: str | None = None,
        make_target: bool = False,
        position: int | None = None,
    ) -> Option:
        option = await self._get_editable(option_id)
        if name is not None:
            nome = _nome_valido(name)
            await self._assert_name_free(option.team_id, nome, exceto=option.id)
            option.name = nome
        if color is not None:
            option.color = _cor_valida(color)
        if make_target and not option.is_default_target:
            await self._move_target(option.team_id, option.semantic, to=option)
        if position is not None:
            irmaos = [o for o in await self._options(option.team_id) if o.id != option.id]
            irmaos.insert(max(0, min(position, len(irmaos))), option)
            for i, o in enumerate(irmaos):
                o.position = i
        await self._session.flush()
        return option

    async def delete(self, *, option_id: uuid.UUID, destination_id: uuid.UUID | None) -> int:
        """Apaga o status, levando os projetos dele para `destination_id`.

        Devolve quantos projetos vivos mudaram. Recusa deixar o time sem alvo
        de A fazer ou de Feito.
        """
        option = await self._get_editable(option_id)
        irmaos = await self._options(option.team_id)
        sucessor = None
        if option.is_default_target:
            sucessor = next(
                (o for o in irmaos if o.id != option.id and o.semantic is option.semantic),
                None,
            )
            if sucessor is None and option.semantic in REQUIRED_SEMANTICS:
                raise ValidationError(
                    "O time precisa de pelo menos um status deste tipo. "
                    "Crie outro antes de apagar este.",
                    code=CODE_REQUIRED_SEMANTIC,
                    details={"semantic": option.semantic.value},
                )

        usados = (
            await self._session.execute(
                select(func.count()).where(Project.status_id == option.id)
            )
        ).scalar_one()
        vivos = 0
        if usados:
            if destination_id is None or destination_id == option.id:
                raise ValidationError(
                    "Escolha para qual status os projetos devem ir.",
                    code=CODE_NO_DESTINATION,
                    details={"field": "destination_id", "projetos": usados},
                )
            destino = next((o for o in irmaos if o.id == destination_id), None)
            if destino is None:
                raise ValidationError(
                    "O status de destino tem de ser deste time.",
                    details={"field": "destination_id"},
                )
            vivos = await self._move_projects(option, destino)

        if sucessor is not None:
            await self._move_target(option.team_id, option.semantic, to=sucessor)
        await self._session.delete(option)
        await self._session.flush()
        for i, o in enumerate(o for o in irmaos if o.id != option.id):
            o.position = i
        await self._session.flush()
        return vivos

    # ----------------------------------------------------
    async def _options(self, raiz: uuid.UUID) -> list[Option]:
        stmt = select(Option).where(Option.team_id == raiz).order_by(Option.position)
        return list((await self._session.execute(stmt)).scalars())

    async def _get_editable(self, option_id: uuid.UUID) -> Option:
        option = (
            await self._session.execute(
                select(Option).where(
                    Option.id == option_id,
                    Option.workspace_id == require_tenant().workspace_id,
                )
            )
        ).scalar_one_or_none()
        raizes = _raizes_visiveis()
        # Fora da lente e 404, como id inexistente.
        if option is None or (raizes is not None and option.team_id not in raizes):
            raise EntityNotFoundError(Option.__name__, identifier=option_id)
        _assert_edita_projeto(option.team_id)
        return option

    async def _assert_name_free(
        self, raiz: uuid.UUID, nome: str, *, exceto: uuid.UUID | None
    ) -> None:
        stmt = select(Option.id).where(
            Option.team_id == raiz, func.lower(Option.name) == nome.lower()
        )
        if exceto is not None:
            stmt = stmt.where(Option.id != exceto)
        if (await self._session.execute(stmt)).first() is not None:
            raise ConflictError("Já existe um status com esse nome.", details={"field": "name"})

    async def _move_target(
        self, raiz: uuid.UUID, semantic: ColumnSemantic, *, to: Option
    ) -> None:
        # Tirar, flush, por: o indice parcial do alvo nao e DEFERRABLE.
        for o in await self._options(raiz):
            if o.semantic is semantic and o.is_default_target and o.id != to.id:
                o.is_default_target = False
        await self._session.flush()
        to.is_default_target = True
        await self._session.flush()

    async def _move_projects(self, origem: Option, destino: Option) -> int:
        """Todos os projetos de `origem` (apagados tambem: a FK e RESTRICT)."""
        feito = destino.semantic is ColumnSemantic.DONE
        resultado = await self._session.execute(
            update(Project)
            .where(Project.status_id == origem.id)
            .values(
                status_id=destino.id,
                status=derived_legacy(destino.legacy_status, destino.semantic),
                completed_at=(
                    func.coalesce(Project.completed_at, datetime.now(UTC)) if feito else None
                ),
            )
            .returning(case((Project.deleted_at.is_(None), 1), else_=0))
        )
        return sum(resultado.scalars().all())


# --------------------------------------------------------
# Usado pelo provisionamento e pelo ProjectService
# --------------------------------------------------------
async def seed_project_statuses(
    session: AsyncSession, *, workspace_id: uuid.UUID, team_id: uuid.UUID
) -> None:
    """Os status padrao de um time raiz novo, na mesma transacao que o cria."""
    session.add_all(
        Option(
            workspace_id=workspace_id,
            team_id=team_id,
            name=d.name,
            color=d.color,
            semantic=d.semantic,
            position=i,
            is_default_target=d.is_default_target,
            legacy_status=d.legacy,
        )
        for i, d in enumerate(DEFAULTS)
    )
    await session.flush()


async def resolve_status(
    session: AsyncSession,
    *,
    root_id: uuid.UUID,
    status_id: uuid.UUID | None = None,
    legacy: ProjectStatus | None = None,
) -> Option:
    """O status em que o projeto vai entrar.

    `status_id` tem de ser da raiz. Pelo ENUM antigo: a ponte primeiro, o alvo
    do significado depois. Sem nenhum dos dois: o alvo de A fazer.
    """
    opcoes = list(
        (
            await session.execute(select(Option).where(Option.team_id == root_id))
        ).scalars()
    )
    if status_id is not None:
        escolhida = next((o for o in opcoes if o.id == status_id), None)
        if escolhida is None:
            raise ValidationError(
                "Este status não é do time do projeto.", details={"field": "status_id"}
            )
        return escolhida
    if legacy is not None:
        ponte = next((o for o in opcoes if o.legacy_status is legacy), None)
        if ponte is not None:
            return ponte
    semantic = SEMANTIC_BY_LEGACY[legacy] if legacy is not None else ColumnSemantic.OPEN
    alvo = next((o for o in opcoes if o.semantic is semantic and o.is_default_target), None)
    if alvo is None:
        raise ValidationError(
            "O time do projeto não tem status deste tipo.",
            details={"field": "status", "semantic": semantic.value},
        )
    return alvo


def apply_status(project: Project, option: Option) -> None:
    """Poe o projeto no status, com o ENUM derivado e a data de conclusao."""
    project.status_id = option.id
    project.status = derived_legacy(option.legacy_status, option.semantic)
    if option.semantic is ColumnSemantic.DONE:
        if project.completed_at is None:
            project.completed_at = datetime.now(UTC)
    else:
        project.completed_at = None

