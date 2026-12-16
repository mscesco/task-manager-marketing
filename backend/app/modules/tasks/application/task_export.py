"""A exportacao personalizada de tarefas (Spec 070): quem exporta escolhe as
tarefas, os campos e o formato. Uma linha por tarefa, em XLSX ou CSV.

A planilha do painel (`dashboard_export.py`) continua a parte, batendo com os
numeros da tela; esta reaproveita dela a lente e a protecao contra formula.
"""

from __future__ import annotations

import asyncio
import csv
import io
import uuid
from datetime import datetime
from enum import StrEnum

from openpyxl import Workbook
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.tenant import require_tenant
from app.db.models import Team
from app.modules.tasks.application.dashboard_export import (
    _PRIORITY,
    XLSX_MEDIA_TYPE,
    _dia,
    _slug,
    _table,
)
from app.modules.tasks.application.dashboard_service import (
    WORKLOAD_VERB,
    _allowed,
    _assert_period,
)
from app.modules.tasks.domain.dashboard import TIMEZONE, Period, workspace_now
from app.modules.tasks.infrastructure.task_repository import (
    TaskExportRow,
    TaskRepository,
)
from app.shared.exceptions.base import AuthorizationError

CSV_MEDIA_TYPE = "text/csv; charset=utf-8"
#: O Excel recusa celula maior que isto ao abrir o arquivo.
_XLSX_CELL_MAX = 32767
_STATE = {
    "done": "Concluída",
    "on_time": "No prazo",
    "overdue": "Atrasada",
    "no_due": "Sem prazo",
    "blocked": "Bloqueada",
}


class ExportField(StrEnum):
    ID = "id"
    LINK = "link"
    TITLE = "title"
    PARENT_ID = "parent_id"
    PARENT_TITLE = "parent_title"
    PROJECT = "project"
    TEAM = "team"
    STATE = "state"
    COLUMN = "column"
    PRIORITY = "priority"
    START_DATE = "start_date"
    DUE_DATE = "due_date"
    DUE_TIME = "due_time"
    CREATED_AT = "created_at"
    UPDATED_AT = "updated_at"
    COMPLETED_AT = "completed_at"
    ASSIGNEES = "assignees"
    WATCHERS = "watchers"
    CREATED_BY = "created_by"
    DESCRIPTION = "description"


def _instante(dt: datetime | None) -> str:
    return dt.astimezone(TIMEZONE).strftime("%d/%m/%Y %H:%M") if dt else ""


def _valor(f: ExportField, r: TaskExportRow, origin: str) -> str:
    match f:
        case ExportField.ID:
            return str(r.id)
        case ExportField.LINK:
            return f"{origin}/tarefa/{r.id}"
        case ExportField.TITLE:
            return r.title
        case ExportField.PARENT_ID:
            return str(r.parent_id) if r.parent_id else ""
        case ExportField.PARENT_TITLE:
            return r.parent_title or ""
        case ExportField.PROJECT:
            return r.project or ""
        case ExportField.TEAM:
            return r.team or ""
        case ExportField.STATE:
            return _STATE.get(r.state, r.state)
        case ExportField.COLUMN:
            return r.column_name
        case ExportField.PRIORITY:
            return _PRIORITY.get(r.priority, r.priority)
        case ExportField.START_DATE:
            return _dia(r.start_date)
        case ExportField.DUE_DATE:
            return _dia(r.due_date)
        case ExportField.DUE_TIME:
            return r.due_time.strftime("%H:%M") if r.due_time else ""
        case ExportField.CREATED_AT:
            return _instante(r.created_at)
        case ExportField.UPDATED_AT:
            return _instante(r.updated_at)
        case ExportField.COMPLETED_AT:
            return _instante(r.completed_at)
        case ExportField.ASSIGNEES:
            return r.assignees
        case ExportField.WATCHERS:
            return r.watchers
        case ExportField.CREATED_BY:
            return r.created_by or ""
        case ExportField.DESCRIPTION:
            return r.description


_HEADER = {
    ExportField.ID: "ID",
    ExportField.LINK: "Link",
    ExportField.TITLE: "Tarefa",
    ExportField.PARENT_ID: "ID da tarefa principal",
    ExportField.PARENT_TITLE: "Tarefa principal",
    ExportField.PROJECT: "Projeto",
    ExportField.TEAM: "Time",
    ExportField.STATE: "Estado",
    ExportField.COLUMN: "Coluna",
    ExportField.PRIORITY: "Prioridade",
    ExportField.START_DATE: "Início",
    ExportField.DUE_DATE: "Prazo",
    ExportField.DUE_TIME: "Hora",
    ExportField.CREATED_AT: "Criada em",
    ExportField.UPDATED_AT: "Atualizada em",
    ExportField.COMPLETED_AT: "Concluída em",
    ExportField.ASSIGNEES: "Responsáveis",
    ExportField.WATCHERS: "Seguidores",
    ExportField.CREATED_BY: "Criada por",
    ExportField.DESCRIPTION: "Descrição",
}


async def build_task_export(
    session: AsyncSession,
    under_team_id: uuid.UUID | None,
    *,
    scope: str,
    fields: list[ExportField],
    comments: str,
    fmt: str,
    origin: str,
    assignee_id: uuid.UUID | None = None,
    period: Period | None = None,
    date_field: str = "due",
    subtasks: bool = True,
    done: bool = True,
    at: datetime | None = None,
) -> tuple[bytes, str, str]:
    """O arquivo, o nome dele e o media type."""
    if period is not None:
        _assert_period(period)
    # A mesma regra do painel: filtrar por pessoa e de quem ve a carga.
    if assignee_id is not None and not _allowed(WORKLOAD_VERB, under_team_id):
        raise AuthorizationError("Filtrar por pessoa e de quem ve a carga do time.")
    now = workspace_now(at)
    rows, all_comments = await TaskRepository(session).task_export_rows(
        under_team_id, now, scope=scope, assignee_id=assignee_id, period=period,
        date_field=date_field, subtasks=subtasks, done=done, comments=comments,
    )
    time_nome = "todos-os-times"
    if under_team_id is not None:
        team = await session.get(Team, under_team_id)
        if team is not None and team.workspace_id == require_tenant().workspace_id:
            time_nome = team.name
    chosen = [f for f in ExportField if f in set(fields)]
    nome = f"tarefas-{_slug(time_nome)}-{now.today.isoformat()}"
    if fmt == "csv":
        content = await asyncio.to_thread(_csv, chosen, rows, all_comments, comments, origin)
        return content, f"{nome}.csv", CSV_MEDIA_TYPE
    content = await asyncio.to_thread(_xlsx, chosen, rows, all_comments, comments, origin)
    return content, f"{nome}.xlsx", XLSX_MEDIA_TYPE


def _matrix(
    fields: list[ExportField],
    rows: list[TaskExportRow],
    comments: str,
    origin: str,
    joined: dict[uuid.UUID, str] | None = None,
) -> tuple[list[str], list[list[str]]]:
    header = [_HEADER[f] for f in fields]
    if comments == "last":
        header += ["Último comentário", "Autor do último comentário", "Data do último comentário"]
    elif joined is not None:
        header.append("Comentários")
    body = []
    for r in rows:
        line = [_valor(f, r, origin) for f in fields]
        if comments == "last":
            line += [
                r.last_comment or "",
                r.last_comment_author or "",
                _instante(r.last_comment_at),
            ]
        elif joined is not None:
            line.append(joined.get(r.id, ""))
        body.append(line)
    return header, body


def _csv(fields, rows, all_comments, comments: str, origin: str) -> bytes:
    joined: dict[uuid.UUID, str] | None = None
    if comments == "all":
        joined = {}
        for c in all_comments:
            item = f"[{_instante(c.created_at)}] {c.author}: {c.content}"
            joined[c.task_id] = f"{joined[c.task_id]}\n{item}" if c.task_id in joined else item
    header, body = _matrix(fields, rows, comments, origin, joined)
    buf = io.StringIO()
    # `;`: o separador que o Excel em portugues espera.
    w = csv.writer(buf, delimiter=";", lineterminator="\r\n")
    w.writerow(header)
    w.writerows([[_neutral(v) for v in line] for line in body])
    # BOM: sem ele o Excel le os acentos como latin-1.
    return buf.getvalue().encode("utf-8-sig")


def _neutral(v: str) -> str:
    """Celula que o Excel leria como formula vira texto (CSV injection)."""
    return f"'{v}" if v[:1] in ("=", "+", "-", "@", "\t", "\r") else v


def _xlsx(fields, rows, all_comments, comments: str, origin: str) -> bytes:
    header, body = _matrix(fields, rows, comments, origin)
    wb = Workbook()
    ws = wb.active
    ws.title = "Tarefas"
    _table(ws, header, [[v[:_XLSX_CELL_MAX] for v in line] for line in body])
    if comments == "all":
        titles = {r.id: r.title for r in rows}
        _table(
            wb.create_sheet("Comentários"),
            ["ID da tarefa", "Tarefa", "Autor", "Data", "Comentário"],
            [
                [
                    str(c.task_id), titles.get(c.task_id, ""), c.author,
                    _instante(c.created_at), c.content[:_XLSX_CELL_MAX],
                ]
                for c in all_comments
            ],
        )
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()

