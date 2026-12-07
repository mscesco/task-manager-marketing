"use client";
// A visualização em lista do quadro: as mesmas tarefas do kanban, numa tabela ordenável.

import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import Avatar from "@/components/Avatar";
import { listarFilhas, type Task } from "@/lib/api";
import { dataParaTela } from "@/lib/baseTable";
import { deadlineTonePorColuna, type Coluna } from "@/lib/coluna";
import { DEADLINE_COLOR } from "@/lib/status";

type Ordem = "titulo" | "coluna" | "inicio" | "prazo" | "projeto";

const CABECALHOS: { key: Ordem | null; label: string }[] = [
  { key: "titulo", label: "Título" },
  { key: "coluna", label: "Coluna" },
  { key: null, label: "Responsáveis" },
  { key: "inicio", label: "Início" },
  { key: "prazo", label: "Prazo" },
  { key: "projeto", label: "Projeto" },
];

/** Compara para a ordenação da lista; vazio sempre por último, nos dois sentidos. */
export function compararTarefas(
  a: Task,
  b: Task,
  ordem: Ordem,
  desc: boolean,
  colunaPorId: ReadonlyMap<string, Coluna>,
  projectNames: ReadonlyMap<string, string>,
): number {
  const valor = (t: Task): string | number | null => {
    switch (ordem) {
      case "titulo":
        return t.title.toLocaleLowerCase("pt-BR");
      case "coluna":
        return colunaPorId.get(t.column_id)?.position ?? null;
      case "inicio":
        return t.start_date;
      case "prazo":
        return t.due_date ? `${t.due_date} ${t.due_time ?? "99"}` : null;
      case "projeto":
        return t.project_id ? (projectNames.get(t.project_id) ?? null) : null;
    }
  };
  const va = valor(a);
  const vb = valor(b);
  if (va === vb) return 0;
  if (va === null) return 1;
  if (vb === null) return -1;
  return (va < vb ? -1 : 1) * (desc ? -1 : 1);
}

export default function ListaDeTarefas({
  tarefas,
  colunas,
  members,
  projectNames,
  onAbrir,
}: {
  /** Já filtradas e na ordem do quadro. */
  tarefas: Task[];
  colunas: Coluna[];
  members: Map<string, { name: string }>;
  projectNames: Map<string, string>;
  onAbrir: (t: Task) => void;
}) {
  const [ordem, setOrdem] = useState<{ key: Ordem; desc: boolean } | null>(null);
  const [agrupar, setAgrupar] = useState(true);
  const colunaPorId = new Map(colunas.map((c) => [c.id, c]));

  const ordenadas = ordem
    ? [...tarefas].sort((a, b) => compararTarefas(a, b, ordem.key, ordem.desc, colunaPorId, projectNames))
    : tarefas;

  function clicar(key: Ordem) {
    setOrdem((o) => (o?.key !== key ? { key, desc: false } : o.desc ? null : { key, desc: true }));
  }

  const grupos: { coluna: Coluna | null; tarefas: Task[] }[] = agrupar
    ? colunas
        .map((c) => ({ coluna: c as Coluna | null, tarefas: ordenadas.filter((t) => t.column_id === c.id) }))
        .filter((g) => g.tarefas.length > 0)
    : [{ coluna: null, tarefas: ordenadas }];

  const linha = (t: Task) => (
    <LinhaDaLista
      key={t.id}
      task={t}
      nivel={0}
      colunaPorId={colunaPorId}
      members={members}
      projectNames={projectNames}
      onAbrir={onAbrir}
    />
  );

  if (tarefas.length === 0) {
    return <p className="muted text-sm" role="status">Nenhuma tarefa neste quadro.</p>;
  }

  return (
    <div>
      <label className="mb-2 inline-flex cursor-pointer items-center gap-1.5 text-sm text-ink-soft">
        <input type="checkbox" checked={agrupar} onChange={(e) => setAgrupar(e.target.checked)} />
        Agrupar por coluna
      </label>
      <div className="overflow-x-auto rounded-xl border border-border bg-surface">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs text-ink-soft">
              {CABECALHOS.map((h) => (
                <th
                  key={h.label}
                  scope="col"
                  className="whitespace-nowrap px-3 py-2 font-semibold"
                  aria-sort={
                    h.key && ordem?.key === h.key ? (ordem.desc ? "descending" : "ascending") : undefined
                  }
                >
                  {h.key ? (
                    <button
                      type="button"
                      className="cursor-pointer border-none bg-transparent p-0 font-semibold text-inherit"
                      onClick={() => clicar(h.key as Ordem)}
                    >
                      {h.label}
                      {ordem?.key === h.key ? (ordem.desc ? " ↓" : " ↑") : ""}
                    </button>
                  ) : (
                    h.label
                  )}
                </th>
              ))}
            </tr>
          </thead>
          {grupos.map((g) => (
            <tbody key={g.coluna?.id ?? "todas"}>
              {g.coluna && (
                <tr className="bg-surface-2">
                  <th colSpan={CABECALHOS.length} scope="colgroup" className="px-3 py-1.5 text-left text-xs font-bold">
                    <span className="inline-flex items-center gap-2">
                      <span aria-hidden className="size-2 rounded-full" style={{ background: g.coluna.color }} />
                      {g.coluna.name}
                      <span className="font-semibold text-ink-faint">{g.tarefas.length}</span>
                    </span>
                  </th>
                </tr>
              )}
              {g.tarefas.map(linha)}
            </tbody>
          ))}
        </table>
      </div>
    </div>
  );
}

function LinhaDaLista({
  task,
  nivel,
  colunaPorId,
  members,
  projectNames,
  onAbrir,
}: {
  task: Task;
  nivel: number;
  colunaPorId: ReadonlyMap<string, Coluna>;
  members: Map<string, { name: string }>;
  projectNames: Map<string, string>;
  onAbrir: (t: Task) => void;
}) {
  // `null` = fechada.
  const [filhas, setFilhas] = useState<Task[] | null>(null);
  const [carregando, setCarregando] = useState(false);
  const coluna = colunaPorId.get(task.column_id);
  const temFilhas = (task.subtask_total ?? 0) > 0;
  const tom = coluna ? deadlineTonePorColuna(coluna, task.due_date, task.is_archived, task.due_time) : null;
  const ids = task.assignee_ids ?? [];

  async function alternar() {
    if (filhas) return setFilhas(null);
    setCarregando(true);
    try {
      setFilhas(await listarFilhas(task.id));
    } catch {
      setFilhas([]);
    } finally {
      setCarregando(false);
    }
  }

  return (
    <>
      {/* A linha inteira abre a tarefa; só a seta das subtarefas não. O botão do título
          continua sendo o caminho pelo teclado. Selecionar texto não abre. */}
      <tr
        className="cursor-pointer border-b border-border last:border-b-0 hover:bg-surface-2"
        style={{ opacity: task.is_archived ? 0.6 : 1 }}
        onClick={() => {
          if (!window.getSelection()?.toString()) onAbrir(task);
        }}
      >
        <td className="min-w-[220px] px-3 py-2" style={{ paddingLeft: 12 + nivel * 20 }}>
          <span className="inline-flex items-center gap-1">
            {temFilhas ? (
              <button
                type="button"
                className="btn btn-ghost size-5 shrink-0 justify-center"
                style={{ padding: 0, lineHeight: 0 }}
                aria-expanded={filhas !== null}
                aria-label={`${filhas ? "Fechar" : "Abrir"} as subtarefas de ${task.title}`}
                disabled={carregando}
                onClick={(e) => {
                  e.stopPropagation();
                  void alternar();
                }}
              >
                {filhas ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
              </button>
            ) : (
              <span aria-hidden className="inline-block size-5 shrink-0" />
            )}
            <button
              type="button"
              className="cursor-pointer border-none bg-transparent p-0 text-left font-semibold text-ink hover:underline"
              onClick={(e) => {
                e.stopPropagation();
                onAbrir(task);
              }}
            >
              {task.title}
            </button>
          </span>
        </td>
        <td className="whitespace-nowrap px-3 py-2">
          {coluna && (
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden className="size-2 rounded-full" style={{ background: coluna.color }} />
              {coluna.name}
            </span>
          )}
        </td>
        <td className="px-3 py-2">
          <span className="inline-flex items-center gap-1" title={ids.map((id) => members.get(id)?.name ?? "").join(", ")}>
            {ids.slice(0, 3).map((id) => (
              <Avatar key={id} name={members.get(id)?.name} size="xs" />
            ))}
            {ids.length > 3 && <span className="text-xs text-ink-faint">+{ids.length - 3}</span>}
          </span>
        </td>
        <td className="whitespace-nowrap px-3 py-2 text-ink-soft">
          {task.start_date ? dataParaTela(task.start_date) : "—"}
        </td>
        <td className="whitespace-nowrap px-3 py-2" style={{ color: tom ? DEADLINE_COLOR[tom] : undefined }}>
          {task.due_date ? dataParaTela(task.due_date) : <span className="text-ink-faint">—</span>}
        </td>
        <td className="px-3 py-2 text-ink-soft">
          {task.project_id ? (projectNames.get(task.project_id) ?? "—") : "—"}
        </td>
      </tr>
      {filhas?.map((f) => (
        <LinhaDaLista
          key={f.id}
          task={f}
          nivel={nivel + 1}
          colunaPorId={colunaPorId}
          members={members}
          projectNames={projectNames}
          onAbrir={onAbrir}
        />
      ))}
    </>
  );
}
