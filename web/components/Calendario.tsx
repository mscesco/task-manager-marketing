"use client";
// Calendário de semanas inteiras: cada item no seu dia, e os sem dia numa lista ao lado. Mês ou semana; no celular, a semana em lista.
// Arrastar para outro dia chama `onSoltar`; a alternativa de teclado é abrir o item
// (`onAbrir`) e mudar a data por lá.

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Check, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";
import AnchoredPanel, { useAnchoredPanel } from "@/components/AnchoredPanel";
import Avatar from "@/components/Avatar";
import { ComPrevia } from "@/components/PreviaDaTarefa";
import {
  NOME_DO_MES,
  andarJanela,
  diasDaJanela,
  inicioDaSemana,
  janelaDoMes,
  mesDaJanela,
  rotuloDoDia,
  type JanelaDoCalendario,
} from "@/lib/baseViews";
import { LIMITE_POR_DIA, itensPorDia, type ItemDoCalendario } from "@/lib/calendario";
import { agoraNoWorkspace } from "@/lib/prazo";
import { useFaixaDeTela } from "@/lib/useFaixaDeTela";

const DIAS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
// Medidas para encher a altura da tela: o cabeçalho dos dias, a legenda e a margem
// de baixo; no mês, a linha mínima (o número do dia e o "+N": em tela baixa o
// dia mostra só o "+N", mas o calendário não passa da tela), o respiro da célula
// (padding e borda) e a linha do "+N".
const CABECALHO = 22;
const RODAPE = 48;
const LINHA_MINIMA = 60;
const RESPIRO_DA_CELULA = 13;
const LINHA_DO_MAIS = 20;
type Modo = "mes" | "semana";

export default function Calendario<T extends ItemDoCalendario>({
  itens,
  podeArrastar,
  onSoltar,
  onAbrir,
  acimaDoSemData,
  previa,
}: {
  itens: readonly T[];
  podeArrastar: boolean;
  onSoltar: (item: T, dia: string) => void;
  /** Sem ele o cartão é só texto. */
  onAbrir?: (item: T) => void;
  /** Controles no topo do painel "Sem data" (ex.: mostrar subtarefas). */
  acimaDoSemData?: ReactNode;
  /** O balão ao parar o mouse no cartão; sem ele, nada. */
  previa?: (item: T) => ReactNode;
}) {
  const hoje = agoraNoWorkspace().data;
  const celular = useFaixaDeTela() === "celular";
  const [modoEscolhido, setModo] = useState<Modo>("mes");
  const modo: Modo = celular ? "semana" : modoEscolhido;
  const janelaDeHoje = (m: Modo = modo): JanelaDoCalendario =>
    m === "semana"
      ? { inicio: inicioDaSemana(hoje), semanas: 1 }
      : janelaDoMes(Number(hoje.slice(0, 4)), Number(hoje.slice(5, 7)));
  const [janela, setJanela] = useState<JanelaDoCalendario>(() => janelaDeHoje());
  // Girar o aparelho troca mês por semana.
  useEffect(() => setJanela(janelaDeHoje()), [celular]); // eslint-disable-line react-hooks/exhaustive-deps
  const [sobre, setSobre] = useState<string | null>(null);
  // A grade enche a altura da tela; `null` = ainda não medida (fica o tamanho fixo).
  const grade = useRef<HTMLTableElement>(null);
  const [alturaUtil, setAlturaUtil] = useState<number | null>(null);

  const semanas = diasDaJanela(janela);
  const { porDia, semData } = itensPorDia(itens, semanas.flat());
  const doTitulo = mesDaJanela(janela);
  const ultimo = semanas[semanas.length - 1][6];
  useLayoutEffect(() => {
    const medir = () => {
      const el = grade.current;
      if (!el) return;
      const topo = el.getBoundingClientRect().top + window.scrollY;
      setAlturaUtil(window.innerHeight - topo - CABECALHO - RODAPE);
    };
    medir();
    window.addEventListener("resize", medir);
    // A página muda de altura quando aparece algo acima da grade (pastilhas de
    // filtro, meta do projeto): mede de novo, senão a grade passa do fim da tela.
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(medir);
    ro?.observe(document.body);
    return () => {
      window.removeEventListener("resize", medir);
      ro?.disconnect();
    };
  }, [modo, celular, semanas.length]);
  // Semana: a coluna vai até o fim da tela. Mês: as linhas dividem a altura, sem
  // ficar menores que 3 cartões (tela baixa rola um pouco, como antes).
  const alturaDaSemana = Math.max(320, alturaUtil ?? 520);
  const alturaDaLinha = Math.max(LINHA_MINIMA, Math.floor((alturaUtil ?? 0) / semanas.length));
  const curto = (dia: string) => `${dia.slice(8)}/${dia.slice(5, 7)}`;
  const porId = new Map(itens.map((i) => [i.id, i]));

  function trocarModo(m: Modo) {
    setModo(m);
    // Semana a partir do mês olhado (a de hoje, se hoje está nele); mês o da semana olhada.
    if (m === "semana") {
      const doMes = Number(hoje.slice(5, 7)) === doTitulo.mes && Number(hoje.slice(0, 4)) === doTitulo.ano;
      setJanela({ inicio: doMes ? inicioDaSemana(hoje) : semanas[0][0], semanas: 1 });
    } else {
      setJanela(janelaDoMes(doTitulo.ano, doTitulo.mes));
    }
  }

  function cartao(item: T) {
    const [primeira, ...outras] = item.pessoas ?? [];
    const dica = [item.antes ? `${item.antes} › ${item.titulo}` : item.titulo, item.esmaecido ? "encerrada" : null]
      .filter(Boolean)
      .join(" · ");
    // O título é texto; o botão cobre o cartão (texto dentro de botão não contorna o avatar).
    const abrir = onAbrir && (
      <button
        type="button"
        aria-label={item.antes ? `${item.antes} › ${item.titulo}` : item.titulo}
        className="absolute inset-0 cursor-pointer rounded-md border-none bg-transparent p-0"
        onClick={() => onAbrir(item)}
      />
    );
    const li = (gatilho?: object) => (
      <li
        key={item.id}
        {...gatilho}
        draggable={podeArrastar}
        onDragStart={(e) => e.dataTransfer.setData("text/plain", item.id)}
        className={`relative rounded-md border border-l-[3px] border-border bg-surface px-1.5 py-1 text-[12.5px] leading-[1.35] text-ink shadow-[0_1px_1px_rgba(16,24,40,0.04)] ${item.esmaecido ? "opacity-60" : ""} ${podeArrastar ? "cursor-grab active:cursor-grabbing" : ""}`}
        style={{ borderLeftColor: item.corDoAviso ?? item.cor ?? "var(--border)" }}
        // Com prévia, a dica do navegador apareceria por cima dela.
        title={previa ? undefined : dica}
      >
        {item.antes && <span className="block truncate text-[11px] text-ink-faint">{item.antes}</span>}
            {/* Duas linhas no mês, quatro na semana; o avatar flutua no canto e o texto contorna. */}
            <span className={`block overflow-hidden break-words font-medium ${modo === "semana" ? "max-h-[5.4em]" : "max-h-[2.7em]"}`}>
              {primeira && (
                <span aria-hidden className="float-right ml-1 inline-flex items-center">
                  <Avatar id={primeira.id} name={primeira.name} size="xs" />
                  {outras.length > 0 && <span className="ml-0.5 text-[10.5px] font-normal text-ink-faint">+{outras.length}</span>}
                </span>
              )}
              {item.esmaecido ? (
                <Check size={11} strokeWidth={3} aria-hidden className="mr-1 inline align-[-1px] text-ink-faint" />
              ) : (
                item.cor && <span aria-hidden className="mr-1 inline-block size-2 rounded-full align-middle" style={{ background: item.cor }} />
              )}
              {item.titulo}
            </span>
            {abrir}
      </li>
    );
    return previa ? (
      <ComPrevia key={item.id} previa={previa(item)}>
        {(g) => li(g)}
      </ComPrevia>
    ) : (
      li()
    );
  }

  const celula = (dia: string, doMes: boolean) => {
    const doDia = porDia.get(dia) ?? [];
    const numero = (
        <span
          className={`inline-flex items-center self-start text-xs ${
            dia === hoje
              ? "rounded-full bg-accent px-1.5 font-bold text-white"
              : doMes
                ? "text-ink-soft"
                : "text-ink-faint"
          }`}
          aria-label={dia === hoje ? `${rotuloDoDia(dia)}, hoje` : undefined}
        >
          {modo === "semana" ? `${DIAS[semanas[0].indexOf(dia)]} ${rotuloDoDia(dia)}` : rotuloDoDia(dia)}
        </span>
    );
    const mais = (quantos: number) => (
      <MaisDoDia dia={dia} quantos={quantos}>
        <ul className="m-0 flex list-none flex-col gap-1 p-0">{doDia.map((i) => cartao(i))}</ul>
      </MaisDoDia>
    );
    // No mês a célula tem altura fixa: entram os cartões que CABEM (medidos), o
    // resto vai para o "+N". Na semana e no celular a coluna rola e entram todos.
    if (modo === "mes" && !celular) {
      return (
        <div className="inset-focus flex flex-col overflow-hidden" style={{ height: alturaDaLinha - RESPIRO_DA_CELULA }}>
          {numero}
          <CartoesQueCabem itens={doDia} cartao={cartao} mais={mais} />
        </div>
      );
    }
    return (
      <>
        {numero}
        <ul className="m-0 mt-1 flex list-none flex-col gap-1 p-0">{doDia.map((i) => cartao(i))}</ul>
      </>
    );
  };

  // Função, e não componente: um componente declarado aqui nasceria outro a cada
  // render, e o botão clicado perderia o foco.
  const passo = (rotulo: string, icone: ReactNode, para: () => JanelaDoCalendario) => (
    <button
      key={rotulo}
      className="btn btn-ghost"
      style={{ padding: "2px 6px" }}
      aria-label={rotulo}
      title={rotulo}
      onClick={() => setJanela(para())}
    >
      {icone}
    </button>
  );

  const soltarAqui = (dia: string) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!podeArrastar) return;
      e.preventDefault();
      setSobre(dia);
    },
    onDragLeave: () => setSobre((s) => (s === dia ? null : s)),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setSobre(null);
      const item = porId.get(e.dataTransfer.getData("text/plain"));
      if (item) onSoltar(item, dia);
    },
  });
  const realce = (dia: string) => (sobre === dia ? "outline outline-2 -outline-offset-2 outline-accent" : "");

  return (
    // Abaixo de 1280 px o "Sem data" desce: os sete dias precisam da largura.
    <div className="flex min-w-0 gap-3 max-xl:flex-col">
      <div className="min-w-0 flex-1">
        <div className="mb-2 flex flex-wrap items-center gap-1">
          {modo === "mes" &&
            passo("Mês anterior", <ChevronsLeft size={16} aria-hidden="true" />, () =>
              andarJanela(janela, "mes", -1)
            )}
          {passo("Semana anterior", <ChevronLeft size={16} aria-hidden="true" />, () =>
            andarJanela(janela, "semana", -1)
          )}
          <h2 className="m-0 min-w-[160px] text-center text-lg font-semibold" aria-live="polite">
            {NOME_DO_MES[doTitulo.mes - 1]} de {doTitulo.ano}
            <span className="sr-only">
              , de {curto(janela.inicio)} a {curto(ultimo)}
            </span>
          </h2>
          {passo("Próxima semana", <ChevronRight size={16} aria-hidden="true" />, () =>
            andarJanela(janela, "semana", 1)
          )}
          {modo === "mes" &&
            passo("Próximo mês", <ChevronsRight size={16} aria-hidden="true" />, () =>
              andarJanela(janela, "mes", 1)
            )}
          <button className="btn btn-ghost ml-1 text-sm" onClick={() => setJanela(janelaDeHoje())}>
            Hoje
          </button>
          <span className="muted ml-2 text-xs" aria-hidden="true">
            {curto(janela.inicio)} – {curto(ultimo)}
          </span>
          {!celular && (
            <div role="group" aria-label="Período" className="ml-auto inline-flex gap-1">
              {(["mes", "semana"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={modo === m}
                  className="btn btn-ghost text-sm"
                  style={{
                    padding: "2px 10px",
                    color: modo === m ? "var(--accent)" : undefined,
                    fontWeight: modo === m ? 700 : 500,
                  }}
                  onClick={() => trocarModo(m)}
                >
                  {m === "mes" ? "Mês" : "Semana"}
                </button>
              ))}
            </div>
          )}
        </div>
        {celular ? (
          // Semana em lista: sete colunas não cabem em 375 px.
          <ul className="m-0 flex list-none flex-col p-0">
            {semanas[0].map((dia) => (
              <li key={dia} className="border-b border-border py-1.5 last:border-b-0">
                {celula(dia, true)}
              </li>
            ))}
          </ul>
        ) : (
          <table ref={grade} className="w-full table-fixed border-collapse">
            <thead>
              <tr>
                {DIAS.map((d) => (
                  <th key={d} scope="col" className="pb-1 text-left text-xs font-semibold text-ink-soft">
                    {d}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {semanas.map((semana) => (
                <tr key={semana[0]}>
                  {semana.map((dia, i) => (
                    <td
                      key={dia}
                      data-dia={dia}
                      className={`border border-border p-1.5 align-top ${
                        i === 0 || i === 6 ? "bg-surface-2/50" : ""
                      } ${realce(dia)}`}
                      style={{ height: modo === "semana" ? alturaDaSemana : alturaDaLinha }}
                      {...soltarAqui(dia)}
                    >
                      {modo === "semana" ? (
                        <div className="overflow-y-auto" style={{ maxHeight: alturaDaSemana - 15 }}>
                          {celula(dia, true)}
                        </div>
                      ) : (
                        celula(dia, Number(dia.slice(5, 7)) === doTitulo.mes)
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="muted mb-0 mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs">
          <span>
            <Check size={11} strokeWidth={3} aria-hidden className="mr-1 inline align-[-1px]" />
            encerrada
          </span>
          <span>borda colorida: perto do prazo ou atrasada</span>
        </p>
      </div>
      <aside className="flex w-[220px] shrink-0 flex-col max-xl:w-full" aria-label="Sem data">
        {acimaDoSemData}
        <h3 className="label mb-1">Sem data ({semData.length})</h3>
        {/* Ao lado da grade, a lista não dá altura à linha (absoluta): fica do
            tamanho do calendário e rola sozinha, em vez de esticar a página. */}
        <div className="relative min-h-0 flex-1">
          <ul className="inset-focus m-0 flex list-none flex-col gap-1 p-0 xl:absolute xl:inset-0 xl:overflow-y-auto xl:pr-1">
            {semData.map((i) => cartao(i))}
          </ul>
        </div>
      </aside>
    </div>
  );
}

/**
 * Os cartões de um dia do mês que cabem na altura da célula. Mede com todos na
 * tela (antes de pintar) e corta no último que cabe inteiro, guardando a linha do
 * "+N". Sem layout para medir (testes), fica o limite fixo de `LIMITE_POR_DIA`.
 */
function CartoesQueCabem<T extends { id: string }>({
  itens,
  cartao,
  mais,
}: {
  itens: readonly T[];
  cartao: (item: T) => ReactNode;
  mais: (quantos: number) => ReactNode;
}) {
  const lista = useRef<HTMLUListElement>(null);
  const [medida, setMedida] = useState<{ chave: string; cabem: number } | null>(null);
  const [tamanho, setTamanho] = useState("");
  const [fontes, setFontes] = useState(0);
  // Mede de novo quando muda o que decide a altura dos cartões: as tarefas (e o
  // que elas mostram), a largura e a altura da célula, e a fonte que carregou.
  const chave = `${JSON.stringify(itens)}|${tamanho}|${fontes}`;
  const medindo = medida?.chave !== chave;
  useLayoutEffect(() => {
    const celula = lista.current?.parentElement;
    if (!celula || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setTamanho(`${celula.clientWidth}x${celula.clientHeight}`));
    ro.observe(celula);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const fs = typeof document === "undefined" ? undefined : document.fonts;
    if (!fs) return;
    const recontar = () => setFontes((n) => n + 1);
    fs.addEventListener("loadingdone", recontar);
    return () => fs.removeEventListener("loadingdone", recontar);
  }, []);
  useLayoutEffect(() => {
    if (!medindo) return;
    const ul = lista.current;
    if (!ul) return;
    const limite = ul.clientHeight;
    if (limite === 0) {
      setMedida({ chave, cabem: Math.min(itens.length, LIMITE_POR_DIA) });
      return;
    }
    const filhos = Array.from(ul.children) as HTMLElement[];
    const fim = (f: HTMLElement) => f.offsetTop + f.offsetHeight;
    let cabem = filhos.findIndex((f) => fim(f) > limite);
    if (cabem === -1) cabem = filhos.length;
    else while (cabem > 0 && fim(filhos[cabem - 1]) > limite - LINHA_DO_MAIS) cabem--;
    setMedida({ chave, cabem });
  });
  const cabem = medindo ? itens.length : medida.cabem;
  return (
    <>
      <ul ref={lista} className="relative m-0 mt-1 flex min-h-0 flex-1 list-none flex-col gap-1 overflow-hidden p-0">
        {itens.slice(0, cabem).map((i) => cartao(i))}
      </ul>
      {!medindo && cabem < itens.length && mais(itens.length - cabem)}
    </>
  );
}

/** "+N mais": abre a lista inteira do dia num painel ancorado. */
function MaisDoDia({ dia, quantos, children }: { dia: string; quantos: number; children: ReactNode }) {
  const [aberto, setAberto] = useState(false);
  const painel = useAnchoredPanel<HTMLButtonElement>(aberto, () => setAberto(false), { larguraPainel: 280 });
  return (
    <>
      <button
        ref={painel.anchorRef}
        type="button"
        className="mt-1 cursor-pointer self-start border-none bg-transparent p-0 text-left text-xs font-semibold text-accent hover:underline"
        aria-expanded={aberto}
        aria-label={`Mais ${quantos} ${quantos === 1 ? "tarefa" : "tarefas"}`}
        onClick={() => setAberto((a) => !a)}
      >
        +{quantos}
      </button>
      {aberto && painel.box && (
        <AnchoredPanel box={painel.box} panelRef={painel.panelRef} role="dialog" aria-label={`Tarefas de ${rotuloDoDia(dia)}`} minWidth={280}>
          <div
            className="max-h-[360px] overflow-y-auto rounded-md border border-border bg-surface p-2 shadow-[var(--shadow)]"
            // Abrir uma tarefa daqui fecha a lista: o detalhe abre por cima e ela ficaria solta.
            onClick={(e) => {
              if ((e.target as HTMLElement).closest("button")) setAberto(false);
            }}
          >
            <p className="label m-0 mb-1.5">{rotuloDoDia(dia)}</p>
            {children}
          </div>
        </AnchoredPanel>
      )}
    </>
  );
}
