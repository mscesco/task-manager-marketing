"use client";
// Prévia da tarefa ao parar o mouse (~400 ms) ou focar pelo teclado, sem abrir o
// detalhe. Some ao sair, ao arrastar e no toque. Usada no calendário e no cronograma.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import Avatar from "@/components/Avatar";
import type { Task } from "@/lib/api";
import { dataParaTela } from "@/lib/baseTable";
import type { Coluna } from "@/lib/coluna";

const ESPERA_MS = 400;
const LARGURA = 280;

export type ContextoDaPrevia = {
  colunaPorId: ReadonlyMap<string, Coluna>;
  nomesDasPessoas: ReadonlyMap<string, string>;
  nomesDosProjetos?: ReadonlyMap<string, string>;
};

/** O conteúdo do balão. */
export function PreviaDaTarefa({ task, ctx }: { task: Task; ctx: ContextoDaPrevia }) {
  const coluna = ctx.colunaPorId.get(task.column_id);
  const projeto = task.project_id ? ctx.nomesDosProjetos?.get(task.project_id) : undefined;
  const pessoas = task.assignee_ids ?? [];
  const datas = [task.start_date && `Início ${dataParaTela(task.start_date)}`, task.due_date && `Prazo ${dataParaTela(task.due_date)}`]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="flex flex-col gap-1.5 text-[12.5px]">
      <strong className="text-[13.5px] leading-snug text-ink">{task.title}</strong>
      {coluna && (
        <span className="inline-flex items-center gap-1.5 text-ink-soft">
          <span aria-hidden className="size-2 rounded-full" style={{ background: coluna.color }} />
          {coluna.name}
        </span>
      )}
      {projeto && <span className="text-ink-soft">Projeto: {projeto}</span>}
      {datas && <span className="text-ink-soft">{datas}</span>}
      {(task.subtask_total ?? 0) > 0 && (
        <span className="text-ink-soft">
          {task.subtask_done ?? 0} de {task.subtask_total} subtarefas
        </span>
      )}
      {pessoas.length > 0 && (
        <span className="flex flex-wrap items-center gap-1.5">
          {pessoas.map((id) => (
            <span key={id} className="inline-flex items-center gap-1 text-ink-soft">
              <Avatar id={id} name={ctx.nomesDasPessoas.get(id)} size="xs" />
              {ctx.nomesDasPessoas.get(id)?.split(" ")[0] ?? ""}
            </span>
          ))}
        </span>
      )}
    </div>
  );
}

/** O que o gatilho (o cartão, a barra) espalha em si para ter a prévia. */
export type GatilhoDaPrevia = {
  ref: (el: HTMLElement | null) => void;
  onPointerEnter: (e: React.PointerEvent) => void;
  onPointerLeave: () => void;
  onPointerDown: () => void;
  onFocus: (e: React.FocusEvent) => void;
  onBlur: () => void;
};

/**
 * Dá ao gatilho os eventos da prévia e mostra `previa` perto dele. O balão vai
 * para o `body` (um ancestral com `transform` prenderia o `fixed`). Arrastar
 * começa com `pointerdown`, que já esconde.
 */
export function ComPrevia({
  previa,
  children,
}: {
  previa: ReactNode;
  children: (gatilho: GatilhoDaPrevia) => ReactNode;
}) {
  const el = useRef<HTMLElement | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  const cancelar = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setPos(null);
  };
  const mostrar = () => {
    const r = el.current?.getBoundingClientRect();
    if (!r) return;
    // À direita do gatilho; sem espaço, à esquerda. Preso na altura da janela.
    const direita = r.right + 8 + LARGURA < window.innerWidth;
    setPos({
      left: direita ? r.right + 8 : Math.max(8, r.left - 8 - LARGURA),
      top: Math.max(8, Math.min(r.top, window.innerHeight - 220)),
    });
  };
  useEffect(() => cancelar, []);

  return (
    <>
      {children({
        ref: (e) => {
          el.current = e;
        },
        onPointerEnter: (e) => {
          if (e.pointerType !== "mouse") return;
          cancelar();
          timer.current = setTimeout(mostrar, ESPERA_MS);
        },
        onPointerLeave: cancelar,
        onPointerDown: cancelar,
        onFocus: (e) => {
          if ((e.target as HTMLElement).matches(":focus-visible")) mostrar();
        },
        onBlur: cancelar,
      })}
      {pos &&
        createPortal(
          <div
            role="tooltip"
            className="pointer-events-none fixed z-[70] rounded-lg border border-border bg-surface p-3 shadow-[var(--shadow)]"
            style={{ left: pos.left, top: pos.top, width: LARGURA }}
          >
            {previa}
          </div>,
          document.body,
        )}
    </>
  );
}
