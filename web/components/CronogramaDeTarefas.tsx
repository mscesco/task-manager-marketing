"use client";
// A visualização em cronograma: uma linha por tarefa e a barra do início ao prazo.
// Arrastar a barra move as duas datas; puxar uma ponta muda só ela. Clicar (ou
// Enter) abre a tarefa, que é o caminho pelo teclado. No celular não abre.

import { useRef, useState, type PointerEvent as EventoDePonteiro } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import EmptyState from "@/components/EmptyState";
import { useAvisar } from "@/components/Toasts";
import { listarDescendentes, updateTask, type ApiError, type Task } from "@/lib/api";
import { dataParaTela } from "@/lib/baseTable";
import { NOME_DO_MES, inicioDaSemana, rotuloDoDia, somarDias } from "@/lib/baseViews";
import { deadlineTonePorColuna, type Coluna } from "@/lib/coluna";
import { aplicarArraste, barraNaJanela, diasEntre, extensao, type ModoDoArraste } from "@/lib/cronograma";
import { agoraNoWorkspace } from "@/lib/prazo";
import { DEADLINE_COLOR } from "@/lib/status";
import { useFaixaDeTela } from "@/lib/useFaixaDeTela";

type Zoom = "semana" | "mes";
const LARGURA: Record<Zoom, number> = { semana: 40, mes: 14 };
const DIAS: Record<Zoom, number> = { semana: 28, mes: 91 };
const ALTURA_DA_LINHA = 34;
const LARGURA_DOS_TITULOS = 260;

type Arraste = { id: string; modo: ModoDoArraste; x0: number; delta: number };

export default function CronogramaDeTarefas({
  tarefas,
  colunas,
  onAbrir,
  onAtualizada,
}: {
  /** As da tela, já filtradas como no kanban. */
  tarefas: Task[];
  colunas: Coluna[];
  onAbrir: (t: Task) => void;
  /** Uma tarefa de `tarefas` salva: a tela atualiza a lista dela. */
  onAtualizada: (t: Task) => void;
}) {
  const avisar = useAvisar();
  const celular = useFaixaDeTela() === "celular";
  const hoje = agoraNoWorkspace().data;
  const [zoom, setZoom] = useState<Zoom>("semana");
  const [inicio, setInicio] = useState(() => somarDias(inicioDaSemana(hoje), -7));
  const [subtarefas, setSubtarefas] = useState<Task[] | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [arraste, setArraste] = useState<Arraste | null>(null);
  // Soltar depois de arrastar dispara um clique; ele não deve abrir a tarefa.
  const engolirClique = useRef(false);

  if (celular) {
    return (
      <EmptyState
        title="Abra no computador"
        description="O cronograma precisa de uma tela maior. Abra no computador ou no tablet, ou use a lista."
      />
    );
  }

  const w = LARGURA[zoom];
  const dias = DIAS[zoom];
  const colunaPorId = new Map(colunas.map((c) => [c.id, c]));
  const todas = [...tarefas, ...(subtarefas ?? [])];
  const porId = new Map(todas.map((t) => [t.id, t]));

  // Cada principal seguida das subtarefas dela (pelo `path`), na ordem da tela.
  const linhas: { task: Task; nivel: number }[] = [];
  for (const t of tarefas) {
    linhas.push({ task: t, nivel: 0 });
    (subtarefas ?? [])
      .filter((s) => s.path.startsWith(`${t.path}.`))
      .sort((a, b) => a.path.localeCompare(b.path))
      .forEach((s) => linhas.push({ task: s, nivel: s.depth - t.depth }));
  }
  const comData = linhas.filter((l) => extensao(l.task));
  const semData = linhas.filter((l) => !extensao(l.task));
  const diasDaJanela = Array.from({ length: dias }, (_, i) => somarDias(inicio, i));
  const posHoje = diasEntre(inicio, hoje);

  async function alternarSubtarefas() {
    if (subtarefas) return setSubtarefas(null);
    setCarregando(true);
    try {
      const ja = new Set(tarefas.map((t) => t.id));
      setSubtarefas((await listarDescendentes(tarefas)).filter((t) => !ja.has(t.id)));
    } catch (e) {
      avisar((e as ApiError).message || "Não consegui carregar as subtarefas.");
    } finally {
      setCarregando(false);
    }
  }

  async function gravar(task: Task, modo: ModoDoArraste, delta: number) {
    const r = aplicarArraste(task, modo, delta);
    if ("erro" in r) return avisar(r.erro);
    try {
      const salva = await updateTask(task.id, r);
      if (tarefas.some((t) => t.id === task.id)) onAtualizada({ ...task, ...salva });
      else setSubtarefas((s) => s && s.map((x) => (x.id === salva.id ? { ...x, ...salva } : x)));
    } catch (e) {
      avisar((e as ApiError).message || "Não consegui mudar as datas.");
    }
  }

  async function soltarSemData(task: Task, dia: string) {
    try {
      const salva = await updateTask(task.id, { due_date: dia });
      if (tarefas.some((t) => t.id === task.id)) onAtualizada({ ...task, ...salva });
      else setSubtarefas((s) => s && s.map((x) => (x.id === salva.id ? { ...x, ...salva } : x)));
    } catch (e) {
      avisar((e as ApiError).message || "Não consegui pôr o prazo.");
    }
  }

  function comecar(e: EventoDePonteiro<HTMLElement>, id: string, modo: ModoDoArraste) {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setArraste({ id, modo, x0: e.clientX, delta: 0 });
  }
  function mover(e: EventoDePonteiro<HTMLElement>) {
    if (!arraste) return;
    const delta = Math.round((e.clientX - arraste.x0) / w);
    if (delta !== arraste.delta) setArraste({ ...arraste, delta });
  }
  function soltar() {
    if (!arraste) return;
    const task = porId.get(arraste.id);
    if (task && arraste.delta !== 0) {
      engolirClique.current = true;
      gravar(task, arraste.modo, arraste.delta);
    }
    setArraste(null);
  }

  // A tarefa como ela fica durante o arraste (prévia), ou como está.
  function datasDe(t: Task) {
    if (arraste?.id !== t.id || arraste.delta === 0) return t;
    const r = aplicarArraste(t, arraste.modo, arraste.delta);
    return "erro" in r ? t : { ...t, ...r };
  }

  // Um rótulo de mês onde ele começa (e no início da janela).
  const meses = diasDaJanela
    .map((d, i) => ({ d, i }))
    .filter(({ d, i }) => i === 0 || d.endsWith("-01"));

  return (
    // Abaixo de 1280 px o painel desce: a linha do tempo precisa da largura.
    <div className="flex min-w-0 gap-3 max-xl:flex-col">
      <div className="min-w-0 flex-1">
        <div className="mb-2 flex flex-wrap items-center gap-1">
          <button
            className="btn btn-ghost"
            style={{ padding: "2px 6px" }}
            aria-label="Voltar"
            title="Voltar"
            onClick={() => setInicio(somarDias(inicio, -Math.floor(dias / 2)))}
          >
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
          <button
            className="btn btn-ghost"
            style={{ padding: "2px 6px" }}
            aria-label="Avançar"
            title="Avançar"
            onClick={() => setInicio(somarDias(inicio, Math.floor(dias / 2)))}
          >
            <ChevronRight size={16} aria-hidden="true" />
          </button>
          <button className="btn btn-ghost ml-1 text-sm" onClick={() => setInicio(somarDias(inicioDaSemana(hoje), -7))}>
            Hoje
          </button>
          <span className="muted ml-2 text-xs">
            {dataParaTela(inicio)} – {dataParaTela(diasDaJanela[dias - 1])}
          </span>
          <div role="group" aria-label="Zoom" className="ml-auto inline-flex gap-1">
            {(["semana", "mes"] as const).map((z) => (
              <button
                key={z}
                type="button"
                aria-pressed={zoom === z}
                className="btn btn-ghost text-sm"
                style={{ padding: "2px 10px", color: zoom === z ? "var(--accent)" : undefined, fontWeight: zoom === z ? 700 : 500 }}
                onClick={() => setZoom(z)}
              >
                {z === "semana" ? "Semanas" : "Meses"}
              </button>
            ))}
          </div>
        </div>

        <div className="flex overflow-hidden rounded-xl border border-border bg-surface">
          {/* Títulos: fixos, fora da rolagem. */}
          <div className="shrink-0 border-r border-border" style={{ width: LARGURA_DOS_TITULOS }}>
            <div className="border-b border-border" style={{ height: 44 }} />
            {comData.map(({ task, nivel }) => (
              <div
                key={task.id}
                className="flex items-center border-b border-border text-sm last:border-b-0"
                style={{ height: ALTURA_DA_LINHA, paddingLeft: 10 + nivel * 16, paddingRight: 8 }}
              >
                <button
                  type="button"
                  className="min-w-0 cursor-pointer truncate border-none bg-transparent p-0 text-left text-ink hover:underline"
                  title={task.title}
                  onClick={() => onAbrir(task)}
                >
                  {task.title}
                </button>
              </div>
            ))}
          </div>

          {/* A linha do tempo rola de lado. */}
          <div className="min-w-0 flex-1 overflow-x-auto">
            <div
              className="relative"
              style={{ width: dias * w }}
              // Soltar uma tarefa do painel "Sem data" põe o prazo no dia apontado.
              onDragOver={(ev) => ev.preventDefault()}
              onDrop={(ev) => {
                ev.preventDefault();
                const task = porId.get(ev.dataTransfer.getData("text/plain"));
                const i = Math.floor((ev.clientX - ev.currentTarget.getBoundingClientRect().left) / w);
                if (task && i >= 0 && i < dias) soltarSemData(task, diasDaJanela[i]);
              }}
            >
              <div className="relative border-b border-border" style={{ height: 44 }}>
                {meses.map(({ d, i }) => (
                  <span
                    key={d}
                    className="absolute top-1 whitespace-nowrap text-xs font-semibold text-ink-soft"
                    style={{ left: i * w + 4 }}
                  >
                    {NOME_DO_MES[Number(d.slice(5, 7)) - 1]}
                  </span>
                ))}
                {diasDaJanela.map((d, i) =>
                  zoom === "semana" || diasEntre(inicioDaSemana(d), d) === 0 ? (
                    <span
                      key={d}
                      className={`absolute bottom-1 text-[11px] ${d === hoje ? "font-bold text-accent" : "text-ink-faint"}`}
                      style={{ left: i * w, width: zoom === "semana" ? w : undefined, textAlign: zoom === "semana" ? "center" : "left", paddingLeft: zoom === "semana" ? 0 : 2 }}
                    >
                      {zoom === "semana" ? Number(d.slice(8)) : rotuloDoDia(d)}
                    </span>
                  ) : null,
                )}
              </div>

              {posHoje >= 0 && posHoje < dias && (
                <div
                  aria-hidden
                  className="pointer-events-none absolute bottom-0 z-[1] w-px bg-accent"
                  style={{ left: posHoje * w + w / 2, top: 44 }}
                />
              )}

              {comData.map(({ task }) => {
                const t = datasDe(task);
                const b = barraNaJanela(t, inicio, dias);
                const coluna = colunaPorId.get(task.column_id);
                const tom = coluna ? deadlineTonePorColuna(coluna, t.due_date, task.is_archived, task.due_time) : null;
                const e = extensao(t)!;
                const rotulo = e.marco
                  ? `${task.title}, ${dataParaTela(e.de)}`
                  : `${task.title}, de ${dataParaTela(e.de)} a ${dataParaTela(e.ate)}`;
                return (
                  <div key={task.id} className="relative border-b border-border last:border-b-0" style={{ height: ALTURA_DA_LINHA }}>
                    {b && (
                      <button
                        type="button"
                        aria-label={rotulo}
                        title={rotulo}
                        className="absolute top-[7px] flex cursor-grab items-center border-none p-0 active:cursor-grabbing"
                        style={{
                          left: b.primeira * w + (b.marco ? w / 2 - 8 : 2),
                          width: b.marco ? 16 : (b.ultima - b.primeira + 1) * w - 4,
                          height: 20,
                          background: coluna?.color ?? "var(--accent)",
                          borderRadius: b.marco ? 4 : 6,
                          transform: b.marco ? "rotate(45deg) scale(0.8)" : undefined,
                          opacity: task.is_archived ? 0.5 : 1,
                          outline: tom ? `2px solid ${DEADLINE_COLOR[tom]}` : undefined,
                          outlineOffset: 1,
                          touchAction: "none",
                        }}
                        onPointerDown={(ev) => comecar(ev, task.id, "mover")}
                        onPointerMove={mover}
                        onPointerUp={soltar}
                        onPointerCancel={() => setArraste(null)}
                        onClick={() => {
                          if (engolirClique.current) {
                            engolirClique.current = false;
                            return;
                          }
                          onAbrir(task);
                        }}
                      >
                        {!b.marco && !b.corteEsq && task.start_date && (
                          <span
                            aria-hidden
                            className="h-full w-2 shrink-0 cursor-ew-resize"
                            onPointerDown={(ev) => comecar(ev, task.id, "inicio")}
                          />
                        )}
                        <span className="flex-1" />
                        {!b.marco && !b.corteDir && task.due_date && (
                          <span
                            aria-hidden
                            className="h-full w-2 shrink-0 cursor-ew-resize"
                            onPointerDown={(ev) => comecar(ev, task.id, "fim")}
                          />
                        )}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        {comData.length === 0 && (
          <p className="muted mt-2 text-sm" role="status">
            Nenhuma tarefa com data neste quadro.
          </p>
        )}
      </div>

      <aside className="w-[200px] shrink-0 max-xl:w-full" aria-label="Sem data">
        <button
          type="button"
          className="btn mb-3 w-full text-sm"
          aria-pressed={subtarefas !== null}
          disabled={carregando}
          onClick={alternarSubtarefas}
        >
          {carregando ? "Carregando…" : "Mostrar subtarefas"}
        </button>
        <h3 className="label mb-1">Sem data ({semData.length})</h3>
        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {semData.map(({ task }) => (
            <li
              key={task.id}
              draggable
              onDragStart={(ev) => ev.dataTransfer.setData("text/plain", task.id)}
              className="truncate rounded-sm bg-accent-soft px-1 text-xs text-ink"
              title={task.title}
            >
              <button
                type="button"
                className="w-full cursor-pointer truncate border-none bg-transparent p-0 text-left text-inherit"
                onClick={() => onAbrir(task)}
              >
                {task.title}
              </button>
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}
