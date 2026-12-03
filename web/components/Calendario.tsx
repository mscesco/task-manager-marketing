"use client";
// Calendário de semanas inteiras: cada item no seu dia (ou em todos os dias do início
// ao fim), e os sem dia numa lista ao lado. Mês ou semana; no celular, a semana em lista.
// Arrastar para outro dia chama `onSoltar`; a alternativa de teclado é abrir o item
// (`onAbrir`) e mudar a data por lá.

import { useEffect, useState, type ReactNode } from "react";
import { ArrowRight, Check, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";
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
import { LIMITE_POR_DIA, itensPorDia, ordenarDoDia, pesoNoDia, type ItemDoCalendario } from "@/lib/calendario";
import { agoraNoWorkspace } from "@/lib/prazo";
import { useFaixaDeTela } from "@/lib/useFaixaDeTela";

const DIAS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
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

  const semanas = diasDaJanela(janela);
  const { porDia, semData } = itensPorDia(itens, semanas.flat());
  const doTitulo = mesDaJanela(janela);
  const ultimo = semanas[semanas.length - 1][6];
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

  /** `dia` = o cartão está num dia do mês; nos dias em que só passa, vira uma linha. */
  function cartao(item: T, dia?: string) {
    const [primeira, ...outras] = item.pessoas ?? [];
    const umaLinha = modo === "mes" && !celular && !!dia && pesoNoDia(item, dia) === 2;
    const curtoDe = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}`;
    const dica = [
      item.antes ? `${item.antes} › ${item.titulo}` : item.titulo,
      umaLinha && item.inicio && item.fim ? `de ${curtoDe(item.inicio)} a ${curtoDe(item.fim)}` : null,
      item.esmaecido ? "encerrada" : null,
    ]
      .filter(Boolean)
      .join(" · ");
    // Os dois sinais que explicam o cartão diferente: ✓ encerrada, → continua de outro dia.
    const sinal = item.esmaecido ? (
      <Check size={11} strokeWidth={3} aria-hidden className="mr-1 inline align-[-1px] text-ink-faint" />
    ) : umaLinha ? (
      <ArrowRight size={11} strokeWidth={2.5} aria-hidden className="mr-1 inline align-[-1px] text-ink-faint" />
    ) : null;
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
        className={`relative rounded-md border border-l-[3px] border-border px-1.5 text-ink ${
          umaLinha ? "truncate bg-surface py-0.5 text-[11.5px] text-ink-soft" : "bg-surface py-1 text-[12.5px] leading-[1.35] shadow-[0_1px_1px_rgba(16,24,40,0.04)]"
        } ${item.esmaecido ? "opacity-60" : ""} ${podeArrastar ? "cursor-grab active:cursor-grabbing" : ""}`}
        style={{ borderLeftColor: item.corDoAviso ?? item.cor ?? "var(--border)" }}
        title={dica}
      >
        {umaLinha ? (
          <>
            {sinal}
            {item.titulo}
            {abrir}
          </>
        ) : (
          <>
            {item.antes && <span className="block truncate text-[11px] text-ink-faint">{item.antes}</span>}
            {/* Duas linhas no mês, quatro na semana; o avatar flutua no canto e o texto contorna. */}
            <span className={`block overflow-hidden break-words font-medium ${modo === "semana" ? "max-h-[5.4em]" : "max-h-[2.7em]"}`}>
              {primeira && (
                <span aria-hidden className="float-right ml-1 inline-flex items-center">
                  <Avatar id={primeira.id} name={primeira.name} size="xs" />
                  {outras.length > 0 && <span className="ml-0.5 text-[10.5px] font-normal text-ink-faint">+{outras.length}</span>}
                </span>
              )}
              {sinal ?? (item.cor && <span aria-hidden className="mr-1 inline-block size-2 rounded-full align-middle" style={{ background: item.cor }} />)}
              {item.titulo}
            </span>
            {abrir}
          </>
        )}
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
    const doDia = ordenarDoDia(porDia.get(dia) ?? [], dia);
    // Só o mês tem limite: na semana a coluna é alta e rola.
    const cabem = modo === "mes" && !celular ? LIMITE_POR_DIA : doDia.length;
    return (
      <>
        <span
          className={`inline-flex items-center text-xs ${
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
        <ul className="m-0 mt-1 flex list-none flex-col gap-1 p-0">{doDia.slice(0, cabem).map((i) => cartao(i, dia))}</ul>
        {doDia.length > cabem && (
          <MaisDoDia dia={dia} quantos={doDia.length - cabem}>
            <ul className="m-0 flex list-none flex-col gap-1 p-0">{doDia.map((i) => cartao(i))}</ul>
          </MaisDoDia>
        )}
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
          <table className="w-full table-fixed border-collapse">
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
                        modo === "semana" ? "h-[520px]" : "h-36"
                      } ${i === 0 || i === 6 ? "bg-surface-2/50" : ""} ${realce(dia)}`}
                      {...soltarAqui(dia)}
                    >
                      {modo === "semana" ? (
                        <div className="max-h-[505px] overflow-y-auto">{celula(dia, true)}</div>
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
            <ArrowRight size={11} strokeWidth={2.5} aria-hidden className="mr-1 inline align-[-1px]" />
            continua de outro dia (do início ao prazo)
          </span>
          <span>
            <Check size={11} strokeWidth={3} aria-hidden className="mr-1 inline align-[-1px]" />
            encerrada
          </span>
          <span>borda colorida: perto do prazo ou atrasada</span>
        </p>
      </div>
      <aside className="w-[220px] shrink-0 max-xl:w-full" aria-label="Sem data">
        {acimaDoSemData}
        <h3 className="label mb-1">Sem data ({semData.length})</h3>
        <ul className="m-0 flex list-none flex-col gap-1 p-0">{semData.map((i) => cartao(i))}</ul>
      </aside>
    </div>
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
        className="mt-1 cursor-pointer border-none bg-transparent p-0 text-xs font-semibold text-accent hover:underline"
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
