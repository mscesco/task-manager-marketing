"use client";
// A visualização em cronograma: uma linha por tarefa e a barra do início ao prazo.
// Arrastar a barra move as duas datas; puxar uma ponta muda só ela. Clicar (ou
// Enter) abre a tarefa, que é o caminho pelo teclado. No celular não abre.

import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as EventoDePonteiro } from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import Avatar from "@/components/Avatar";
import EmptyState from "@/components/EmptyState";
import { ComPrevia, PreviaDaTarefa } from "@/components/PreviaDaTarefa";
import { useAvisar } from "@/components/Toasts";
import { listMembers, listarDescendentes, updateTask, type ApiError, type Task } from "@/lib/api";
import { dataParaTela } from "@/lib/baseTable";
import { NOME_DO_MES, inicioDaSemana, rotuloDoDia, somarDias } from "@/lib/baseViews";
import { deadlineTonePorColuna, semanticaTerminal, type Coluna } from "@/lib/coluna";
import {
  agrupar,
  aplicarArraste,
  barraNaJanela,
  diasEntre,
  extensao,
  fimDeSemana,
  janelaQueCabe,
  type Agrupamento,
  type ModoDoArraste,
  type Zoom,
} from "@/lib/cronograma";
import { agoraNoWorkspace } from "@/lib/prazo";
import { DEADLINE_COLOR } from "@/lib/status";
import { useFaixaDeTela } from "@/lib/useFaixaDeTela";

const ALTURA_DA_LINHA = 40;
const ALTURA_DA_BARRA = 26;
const ALTURA_DO_TOPO = 48;
const CHAVE_DA_LARGURA = "tm_cronograma_titulos";
const TITULOS = { min: 200, max: 480, padrao: 300 };
const ALTURA_DO_GRUPO = 32;
const ROTULO_DO_AGRUPAMENTO: Record<Agrupamento, string> = {
  nenhum: "Nenhum",
  coluna: "Coluna",
  responsavel: "Responsável",
  projeto: "Projeto",
};

function lerGuardado(chave: string): string | null {
  try {
    return localStorage.getItem(chave);
  } catch {
    return null;
  }
}
function guardar(chave: string, valor: string) {
  try {
    localStorage.setItem(chave, valor);
  } catch {
    // Sem localStorage: vale até recarregar.
  }
}

type Arraste = { id: string; modo: ModoDoArraste; x0: number; delta: number };

/** A largura dos títulos guardada no navegador, presa entre o mínimo e o máximo. */
function larguraGuardada(): number {
  try {
    const n = Number(localStorage.getItem(CHAVE_DA_LARGURA));
    if (n) return Math.min(TITULOS.max, Math.max(TITULOS.min, n));
  } catch {
    // Sem localStorage: fica no padrão.
  }
  return TITULOS.padrao;
}

export default function CronogramaDeTarefas({
  tarefas,
  colunas,
  onAbrir,
  onAtualizada,
  nomesDosProjetos,
  chave = "padrao",
}: {
  /** As da tela, já filtradas como no kanban. */
  tarefas: Task[];
  colunas: Coluna[];
  onAbrir: (t: Task) => void;
  /** Uma tarefa de `tarefas` salva: a tela atualiza a lista dela. */
  onAtualizada: (t: Task) => void;
  /** Para a prévia dizer o projeto. */
  nomesDosProjetos?: ReadonlyMap<string, string>;
  /** A tela (como a da visualização): o agrupamento e os grupos recolhidos ficam por tela. */
  chave?: string;
}) {
  const avisar = useAvisar();
  const [por, setPor] = useState<Agrupamento>("nenhum");
  const [recolhidos, setRecolhidos] = useState<Set<string>>(new Set());
  useEffect(() => {
    const salvo = lerGuardado(`tm_crono_agrupar:${chave}`) as Agrupamento | null;
    setPor(salvo && salvo in ROTULO_DO_AGRUPAMENTO ? salvo : "nenhum");
    setRecolhidos(new Set(JSON.parse(lerGuardado(`tm_crono_recolhidos:${chave}`) ?? "[]") as string[]));
  }, [chave]);
  const celular = useFaixaDeTela() === "celular";
  const hoje = agoraNoWorkspace().data;
  const [zoom, setZoom] = useState<Zoom>("semana");
  const [inicio, setInicio] = useState(() => somarDias(inicioDaSemana(hoje), -7));
  const [subtarefas, setSubtarefas] = useState<Task[] | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [arraste, setArraste] = useState<Arraste | null>(null);
  const [nomes, setNomes] = useState<Map<string, string>>(new Map());
  const [larguraDosTitulos, setLarguraDosTitulos] = useState(TITULOS.padrao);
  // A largura da área da linha do tempo; 0 até medir.
  const [larguraUtil, setLarguraUtil] = useState(0);
  const area = useRef<HTMLDivElement>(null);
  // O quadro cabe na altura da tela; só as linhas rolam, o topo da página fica.
  const quadro = useRef<HTMLDivElement>(null);
  const [alturaMaxima, setAlturaMaxima] = useState<number | null>(null);
  // Soltar depois de arrastar dispara um clique; ele não deve abrir a tarefa.
  const engolirClique = useRef(false);

  useEffect(() => setLarguraDosTitulos(larguraGuardada()), []);
  // Rolagem de lado (trackpad, ou Shift + roda) anda a janela dia a dia, sem as setas.
  const sobraDaRolagem = useRef(0);
  const larguraDoDia = useRef(36);
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const rolar = (e: WheelEvent) => {
      const bruto = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.shiftKey ? e.deltaY : 0;
      // Firefox com roda de mouse conta em linhas (~3 por passo), não em pixels.
      const dx = e.deltaMode === 1 ? bruto * 16 : bruto;
      if (dx === 0) return;
      // `passive: false`: sem isso, Shift + roda também rolaria a página.
      e.preventDefault();
      sobraDaRolagem.current += dx;
      const passos = Math.trunc(sobraDaRolagem.current / larguraDoDia.current);
      if (passos === 0) return;
      sobraDaRolagem.current -= passos * larguraDoDia.current;
      setInicio((i) => somarDias(i, passos));
    };
    el.addEventListener("wheel", rolar, { passive: false });
    return () => el.removeEventListener("wheel", rolar);
    // No celular a linha do tempo não existe; ao voltar para a tela larga, liga de novo.
  }, [celular]);
  useLayoutEffect(() => {
    const medir = () => {
      const el = quadro.current;
      if (!el) return;
      const topo = el.getBoundingClientRect().top + window.scrollY;
      // 24 = a margem de baixo da página: sem ela a página ainda rolaria um pouco.
      setAlturaMaxima(Math.max(320, window.innerHeight - topo - 24));
    };
    medir();
    window.addEventListener("resize", medir);
    // Algo novo acima do quadro (pastilhas de filtro, "Sem data" em cima na tela
    // estreita) muda a altura da página: mede de novo.
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(medir);
    ro?.observe(document.body);
    return () => {
      window.removeEventListener("resize", medir);
      ro?.disconnect();
    };
  }, [celular]);
  useEffect(() => {
    listMembers()
      .then((ms) => setNomes(new Map(ms.map((m) => [m.id, m.name]))))
      .catch(() => {});
  }, []);
  useEffect(() => {
    const el = area.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => setLarguraUtil(Math.floor(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [celular]);

  if (celular) {
    return (
      <EmptyState
        title="Abra no computador"
        description="O cronograma precisa de uma tela maior. Abra no computador ou no tablet, ou use a lista."
      />
    );
  }

  // Antes de medir (e no jsdom), a largura de uma tela comum.
  const { dias, w } = janelaQueCabe(larguraUtil || 1000, zoom);
  larguraDoDia.current = w;
  const colunaPorId = new Map(colunas.map((c) => [c.id, c]));
  const todas = [...tarefas, ...(subtarefas ?? [])];
  const porId = new Map(todas.map((t) => [t.id, t]));
  const ctxDaPrevia = { colunaPorId, nomesDasPessoas: nomes, nomesDosProjetos };

  // Cada principal seguida das subtarefas dela (pelo `path`), na ordem da tela.
  const comFilhas = (t: Task) => [
    { task: t, nivel: 0 },
    ...(subtarefas ?? [])
      .filter((s) => s.path.startsWith(`${t.path}.`))
      .sort((a, b) => a.path.localeCompare(b.path))
      .map((s) => ({ task: s, nivel: s.depth - t.depth })),
  ];
  const linhas = tarefas.flatMap(comFilhas);
  const semData = linhas.filter((l) => !extensao(l.task));
  // As linhas da tela: o título de cada grupo e, se aberto, as tarefas dele com data.
  type Fila =
    | { tipo: "grupo"; chave: string; titulo: string; quantas: number; aberto: boolean }
    | { tipo: "tarefa"; chave: string; task: Task; nivel: number };
  const filas: Fila[] = agrupar(tarefas, por, {
    colunas: [...colunas].sort((a, b) => a.position - b.position),
    pessoas: nomes,
    projetos: nomesDosProjetos,
  }).flatMap((g) => {
    const doGrupo = g.tarefas.flatMap(comFilhas).filter((l) => extensao(l.task));
    if (doGrupo.length === 0) return [];
    const aberto = !recolhidos.has(g.chave);
    const tarefasDoGrupo: Fila[] = aberto
      ? doGrupo.map((l) => ({ tipo: "tarefa", chave: `${g.chave}:${l.task.id}`, ...l }))
      : [];
    return g.titulo === null
      ? tarefasDoGrupo
      : [{ tipo: "grupo", chave: g.chave, titulo: g.titulo, quantas: doGrupo.length, aberto }, ...tarefasDoGrupo];
  });
  const comData = linhas.filter((l) => extensao(l.task));

  function alternarGrupo(k: string) {
    const novo = new Set(recolhidos);
    if (novo.has(k)) novo.delete(k);
    else novo.add(k);
    setRecolhidos(novo);
    guardar(`tm_crono_recolhidos:${chave}`, JSON.stringify([...novo]));
  }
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

  function aplicarSalva(task: Task, salva: Task) {
    if (tarefas.some((t) => t.id === task.id)) onAtualizada({ ...task, ...salva });
    else setSubtarefas((s) => s && s.map((x) => (x.id === salva.id ? { ...x, ...salva } : x)));
  }

  async function gravar(task: Task, modo: ModoDoArraste, delta: number) {
    const r = aplicarArraste(task, modo, delta);
    if ("erro" in r) return avisar(r.erro);
    try {
      aplicarSalva(task, await updateTask(task.id, r));
    } catch (e) {
      avisar((e as ApiError).message || "Não consegui mudar as datas.");
    }
  }

  async function soltarSemData(task: Task, dia: string) {
    try {
      aplicarSalva(task, await updateTask(task.id, { due_date: dia }));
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

  function puxarTitulos(e: EventoDePonteiro<HTMLElement>) {
    const x0 = e.clientX;
    const l0 = larguraDosTitulos;
    let ultima = l0;
    const mexe = (ev: PointerEvent) => {
      ultima = Math.min(TITULOS.max, Math.max(TITULOS.min, l0 + ev.clientX - x0));
      setLarguraDosTitulos(ultima);
    };
    const larga = () => {
      window.removeEventListener("pointermove", mexe);
      window.removeEventListener("pointerup", larga);
      try {
        localStorage.setItem(CHAVE_DA_LARGURA, String(ultima));
      } catch {
        // Sem localStorage: vale só até recarregar.
      }
    };
    window.addEventListener("pointermove", mexe);
    window.addEventListener("pointerup", larga);
  }

  // Um rótulo de mês onde ele começa (e no início da janela).
  const meses = diasDaJanela
    .map((d, i) => ({ d, i }))
    .filter(({ d, i }) => i === 0 || d.endsWith("-01"));
  const curto = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}`;
  const nomeDe = (id: string) => nomes.get(id) ?? "";

  return (
    // Abaixo de 1280 px o painel vira uma faixa em cima: a linha do tempo fica com a
    // largura e continua cabendo na altura da tela.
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
          <label className="ml-auto flex items-center gap-1.5 text-sm text-ink-soft">
            Agrupar por
            <select
              className="input"
              style={{ width: "auto", padding: "2px 8px", height: 30 }}
              value={por}
              onChange={(e) => {
                const v = e.target.value as Agrupamento;
                setPor(v);
                guardar(`tm_crono_agrupar:${chave}`, v);
              }}
            >
              {(Object.keys(ROTULO_DO_AGRUPAMENTO) as Agrupamento[]).map((a) => (
                <option key={a} value={a}>
                  {ROTULO_DO_AGRUPAMENTO[a]}
                </option>
              ))}
            </select>
          </label>
          <div role="group" aria-label="Zoom" className="inline-flex gap-1">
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

        <div
          ref={quadro}
          className="flex overflow-y-auto overflow-x-hidden rounded-xl border border-border bg-surface"
          style={{ maxHeight: alturaMaxima ?? undefined }}
        >
          {/* Títulos: fixos, fora da rolagem; a borda direita arrasta a largura. */}
          <div className="relative shrink-0 border-r border-border" style={{ width: larguraDosTitulos }}>
            <div
              className="sticky top-0 z-[3] flex items-end border-b border-border bg-surface px-2.5 pb-1.5 text-xs font-semibold text-ink-soft"
              style={{ height: ALTURA_DO_TOPO }}
            >
              Tarefa
            </div>
            {filas.map((f) => {
              if (f.tipo === "grupo") {
                return (
                  <button
                    key={`g-${f.chave}`}
                    type="button"
                    aria-expanded={f.aberto}
                    className="flex w-full cursor-pointer items-center gap-1.5 border-0 border-b border-border bg-surface-2 px-2.5 text-left text-[12.5px] font-semibold text-ink"
                    style={{ height: ALTURA_DO_GRUPO }}
                    onClick={() => alternarGrupo(f.chave)}
                  >
                    <ChevronDown size={14} aria-hidden style={{ transform: f.aberto ? undefined : "rotate(-90deg)" }} />
                    <span className="min-w-0 flex-1 truncate">{f.titulo}</span>
                    <span className="font-normal text-ink-faint">{f.quantas}</span>
                  </button>
                );
              }
              const { task, nivel } = f;
              const coluna = colunaPorId.get(task.column_id);
              const [primeira, ...outras] = task.assignee_ids ?? [];
              return (
                <div
                  key={f.chave}
                  className="flex items-center gap-2 border-b border-border text-[13px] last:border-b-0"
                  style={{ height: ALTURA_DA_LINHA, paddingLeft: 10 + nivel * 16, paddingRight: 10 }}
                >
                  <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: coluna?.color ?? "var(--border)" }} />
                  <button
                    type="button"
                    className="min-w-0 flex-1 cursor-pointer truncate border-none bg-transparent p-0 text-left text-ink hover:underline"
                    title={task.title}
                    onClick={() => onAbrir(task)}
                  >
                    {task.title}
                  </button>
                  {task.due_date && <span className="shrink-0 text-[11.5px] text-ink-faint">{curto(task.due_date)}</span>}
                  {primeira && (
                    <span aria-hidden className="flex shrink-0 items-center">
                      <Avatar id={primeira} name={nomeDe(primeira)} size="xs" />
                      {outras.length > 0 && <span className="ml-0.5 text-[10.5px] text-ink-faint">+{outras.length}</span>}
                    </span>
                  )}
                </div>
              );
            })}
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Largura da coluna de tarefas"
              className="absolute inset-y-0 -right-1 z-[2] w-2 cursor-col-resize hover:bg-accent/30"
              onPointerDown={(e) => {
                e.preventDefault();
                puxarTitulos(e);
              }}
            />
          </div>

          {/* `clip`, não `hidden`: não vira caixa de rolagem, e o cabeçalho continua `sticky`. */}
          <div ref={area} className="min-w-0 flex-1 overflow-x-clip">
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
              {/* Fins de semana sombreados, por baixo de tudo; nos meses, listras finas demais. */}
              {diasDaJanela.map((d, i) =>
                zoom === "semana" && fimDeSemana(d) ? (
                  <div
                    key={`fds-${d}`}
                    aria-hidden
                    className="pointer-events-none absolute bottom-0 bg-surface-2/70"
                    style={{ left: i * w, width: w, top: ALTURA_DO_TOPO }}
                  />
                ) : null,
              )}

              <div className="sticky top-0 z-[3] border-b border-border bg-surface" style={{ height: ALTURA_DO_TOPO }}>
                {posHoje >= 0 && posHoje < dias && (
                  <span
                    className="pointer-events-none absolute z-[2] -translate-x-1/2 rounded-full bg-accent px-1.5 text-[10.5px] font-semibold leading-4 text-white"
                    style={{ left: posHoje * w + w / 2, bottom: -8 }}
                  >
                    Hoje
                  </span>
                )}
                {meses.map(({ d, i }) => (
                  <span
                    key={d}
                    className="absolute top-1.5 whitespace-nowrap text-xs font-semibold text-ink-soft"
                    style={{ left: i * w + 4 }}
                  >
                    {NOME_DO_MES[Number(d.slice(5, 7)) - 1]}
                  </span>
                ))}
                {diasDaJanela.map((d, i) =>
                  zoom === "semana" || diasEntre(inicioDaSemana(d), d) === 0 ? (
                    <span
                      key={d}
                      className={`absolute bottom-1.5 text-[11px] ${
                        d === hoje ? "font-bold text-accent" : fimDeSemana(d) ? "text-ink-faint/70" : "text-ink-faint"
                      }`}
                      style={{
                        left: i * w,
                        width: zoom === "semana" ? w : undefined,
                        textAlign: zoom === "semana" ? "center" : "left",
                        paddingLeft: zoom === "semana" ? 0 : 2,
                      }}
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
                  style={{ left: posHoje * w + w / 2, top: ALTURA_DO_TOPO }}
                />
              )}

              {filas.map((f) => {
                if (f.tipo === "grupo") {
                  return <div key={`g-${f.chave}`} className="border-b border-border bg-surface-2/60" style={{ height: ALTURA_DO_GRUPO }} />;
                }
                const { task } = f;
                const t = datasDe(task);
                const b = barraNaJanela(t, inicio, dias);
                const coluna = colunaPorId.get(task.column_id);
                const cor = coluna?.color ?? "var(--accent)";
                const tom = coluna ? deadlineTonePorColuna(coluna, t.due_date, task.is_archived, task.due_time) : null;
                const e = extensao(t)!;
                const rotulo = e.marco
                  ? `${task.title}, ${dataParaTela(e.de)}`
                  : `${task.title}, de ${dataParaTela(e.de)} a ${dataParaTela(e.ate)}`;
                const largura = b ? (b.marco ? 16 : (b.ultima - b.primeira + 1) * w - 4) : 0;
                // Cabe o título dentro? Estimativa de ~6,5 px por letra mais o avatar.
                const dentro = !!b && !b.marco && largura >= task.title.length * 6.5 + 34;
                const progresso =
                  (task.subtask_total ?? 0) > 0 ? (task.subtask_done ?? 0) / (task.subtask_total ?? 1) : 0;
                const encerrada = (coluna && semanticaTerminal(coluna.semantic)) || task.is_archived;
                const primeira = task.assignee_ids?.[0];
                return (
                  <div key={f.chave} className="relative border-b border-border last:border-b-0" style={{ height: ALTURA_DA_LINHA }}>
                    {b && (
                      <ComPrevia previa={<PreviaDaTarefa task={task} ctx={ctxDaPrevia} />}>
                        {(g) => (
                          <button
                            ref={g.ref}
                            type="button"
                            aria-label={rotulo}
                            className="absolute flex cursor-grab items-center overflow-hidden border p-0 text-left active:cursor-grabbing"
                            style={{
                              top: (ALTURA_DA_LINHA - ALTURA_DA_BARRA) / 2 + (b.marco ? 5 : 0),
                              left: b.primeira * w + (b.marco ? w / 2 - 8 : 2),
                              width: largura,
                              height: b.marco ? 16 : ALTURA_DA_BARRA,
                              // Tinta clara da cor da coluna; o progresso é a parte mais forte.
                              background: b.marco
                                ? cor
                                : `linear-gradient(to right, color-mix(in srgb, ${cor} 55%, var(--surface)) ${progresso * 100}%, color-mix(in srgb, ${cor} 22%, var(--surface)) ${progresso * 100}%)`,
                              borderColor: cor,
                              borderRadius: b.marco ? 3 : 7,
                              transform: b.marco ? "rotate(45deg)" : undefined,
                              opacity: encerrada ? 0.55 : 1,
                              outline: tom ? `2px solid ${DEADLINE_COLOR[tom]}` : undefined,
                              outlineOffset: 1,
                              touchAction: "none",
                            }}
                            onPointerEnter={g.onPointerEnter}
                            onPointerLeave={g.onPointerLeave}
                            onFocus={g.onFocus}
                            onBlur={g.onBlur}
                            onPointerDown={(ev) => {
                              g.onPointerDown();
                              comecar(ev, task.id, "mover");
                            }}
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
                            <span aria-hidden className="min-w-0 flex-1 truncate px-1 text-[12px] font-medium text-ink">
                              {dentro ? task.title : ""}
                            </span>
                            {dentro && primeira && (
                              // `flex`: sem ele o avatar (inline-flex) senta na linha de base e desce.
                              <span aria-hidden className="mr-1 flex shrink-0">
                                <Avatar id={primeira} name={nomeDe(primeira)} size="xs" />
                              </span>
                            )}
                            {!b.marco && !b.corteDir && task.due_date && (
                              <span
                                aria-hidden
                                className="h-full w-2 shrink-0 cursor-ew-resize"
                                onPointerDown={(ev) => comecar(ev, task.id, "fim")}
                              />
                            )}
                          </button>
                        )}
                      </ComPrevia>
                    )}
                    {/* Barra curta e marco: o título ao lado, fora da barra. */}
                    {b && !dentro && (
                      <span
                        aria-hidden
                        className="pointer-events-none absolute flex items-center gap-1 whitespace-nowrap text-[12px] text-ink-soft"
                        style={{ left: b.primeira * w + (b.marco ? w / 2 + 14 : largura + 8), top: 0, height: ALTURA_DA_LINHA }}
                      >
                        {primeira && <Avatar id={primeira} name={nomeDe(primeira)} size="xs" />}
                        {task.title}
                      </span>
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

      <aside
        className="w-[200px] shrink-0 max-xl:order-first max-xl:flex max-xl:w-full max-xl:flex-wrap max-xl:items-center max-xl:gap-2"
        aria-label="Sem data"
      >
        <button
          type="button"
          className="btn mb-3 w-full text-sm max-xl:mb-0 max-xl:w-auto"
          disabled={carregando}
          onClick={alternarSubtarefas}
        >
          {carregando ? "Carregando…" : subtarefas !== null ? "Ocultar subtarefas" : "Mostrar subtarefas"}
        </button>
        <h3 className="label mb-1 max-xl:mb-0">Sem data ({semData.length})</h3>
        <ul className="m-0 flex list-none flex-col gap-1 p-0 max-xl:flex-row max-xl:flex-wrap">
          {semData.map(({ task }) => (
            <li
              key={task.id}
              draggable
              onDragStart={(ev) => ev.dataTransfer.setData("text/plain", task.id)}
              className="truncate rounded-md border border-border bg-surface px-1.5 py-1 text-[12.5px] text-ink max-xl:max-w-[220px]"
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
