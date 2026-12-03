"use client";
// Calendário de semanas inteiras: cada item no seu dia (ou na faixa do início ao fim),
// e os sem dia numa lista ao lado. No celular a janela é de uma semana.
// Arrastar para outro dia chama `onSoltar`; a alternativa de teclado é abrir o item
// (`onAbrir`) e mudar a data por lá.

import { useEffect, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";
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
import { itensPorDia, pontaDaFaixa, type ItemDoCalendario } from "@/lib/calendario";
import { agoraNoWorkspace } from "@/lib/prazo";
import { useFaixaDeTela } from "@/lib/useFaixaDeTela";

const DIAS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

const CANTOS = {
  unico: "rounded-sm",
  inicio: "rounded-l-sm",
  meio: "",
  fim: "rounded-r-sm",
} as const;

export default function Calendario<T extends ItemDoCalendario>({
  itens,
  podeArrastar,
  onSoltar,
  onAbrir,
  acimaDoSemData,
}: {
  itens: readonly T[];
  podeArrastar: boolean;
  onSoltar: (item: T, dia: string) => void;
  /** Sem ele o chip é só texto. */
  onAbrir?: (item: T) => void;
  /** Controles no topo do painel "Sem data" (ex.: mostrar subtarefas). */
  acimaDoSemData?: ReactNode;
}) {
  const hoje = agoraNoWorkspace().data;
  const celular = useFaixaDeTela() === "celular";
  const janelaDeHoje = (): JanelaDoCalendario =>
    celular
      ? { inicio: inicioDaSemana(hoje), semanas: 1 }
      : janelaDoMes(Number(hoje.slice(0, 4)), Number(hoje.slice(5, 7)));
  const [janela, setJanela] = useState<JanelaDoCalendario>(janelaDeHoje);
  // Girar o aparelho troca mês por semana.
  useEffect(() => setJanela(janelaDeHoje()), [celular]); // eslint-disable-line react-hooks/exhaustive-deps
  const [sobre, setSobre] = useState<string | null>(null);

  const semanas = diasDaJanela(janela);
  const { porDia, semData } = itensPorDia(itens, semanas.flat());
  const doTitulo = mesDaJanela(janela);
  const ultimo = semanas[semanas.length - 1][6];
  const curto = (dia: string) => `${dia.slice(8)}/${dia.slice(5, 7)}`;
  const porId = new Map(itens.map((i) => [i.id, i]));

  function chip(item: T, dia: string | null) {
    const ponta = dia ? pontaDaFaixa(item, dia) : "unico";
    const conteudo = (
      <>
        {item.cor && (
          <span aria-hidden className="mr-1 inline-block size-1.5 shrink-0 rounded-full align-middle" style={{ background: item.cor }} />
        )}
        {item.antes && <span className="text-ink-faint">{item.antes} › </span>}
        {item.titulo}
      </>
    );
    return (
      <li
        key={item.id}
        draggable={podeArrastar}
        onDragStart={(e) => e.dataTransfer.setData("text/plain", item.id)}
        className={`truncate bg-accent-soft px-1 text-xs text-ink ${CANTOS[ponta]}`}
        style={item.corDoTexto ? { color: item.corDoTexto } : undefined}
        title={item.antes ? `${item.antes} › ${item.titulo}` : item.titulo}
      >
        {onAbrir ? (
          <button
            type="button"
            className="w-full cursor-pointer truncate border-none bg-transparent p-0 text-left text-inherit"
            onClick={() => onAbrir(item)}
          >
            {conteudo}
          </button>
        ) : (
          conteudo
        )}
      </li>
    );
  }

  const celula = (dia: string, doMes: boolean) => (
    <>
      <span
        className={`text-xs ${dia === hoje ? "font-bold text-accent" : doMes ? "text-ink-soft" : "text-ink-faint"}`}
        aria-label={dia === hoje ? `${rotuloDoDia(dia)}, hoje` : undefined}
      >
        {celular ? `${DIAS[semanas[0].indexOf(dia)]} ${rotuloDoDia(dia)}` : rotuloDoDia(dia)}
      </span>
      <ul className="m-0 mt-1 flex list-none flex-col gap-0.5 p-0">
        {(porDia.get(dia) ?? []).map((i) => chip(i, dia))}
      </ul>
    </>
  );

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

  return (
    <div className="flex min-w-0 gap-3 max-md:flex-col">
      <div className="min-w-0 flex-1">
        <div className="mb-2 flex flex-wrap items-center gap-1">
          {!celular &&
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
          {!celular &&
            passo("Próximo mês", <ChevronsRight size={16} aria-hidden="true" />, () =>
              andarJanela(janela, "mes", 1)
            )}
          <button className="btn btn-ghost ml-1 text-sm" onClick={() => setJanela(janelaDeHoje())}>
            Hoje
          </button>
          <span className="muted ml-2 text-xs" aria-hidden="true">
            {curto(janela.inicio)} – {curto(ultimo)}
          </span>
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
                  {semana.map((dia) => (
                    <td
                      key={dia}
                      data-dia={dia}
                      className={`h-24 border border-border p-1 align-top ${
                        sobre === dia ? "outline outline-2 -outline-offset-2 outline-accent" : ""
                      }`}
                      onDragOver={(e) => {
                        if (!podeArrastar) return;
                        e.preventDefault();
                        setSobre(dia);
                      }}
                      onDragLeave={() => setSobre((s) => (s === dia ? null : s))}
                      onDrop={(e) => {
                        e.preventDefault();
                        setSobre(null);
                        const item = porId.get(e.dataTransfer.getData("text/plain"));
                        if (item) onSoltar(item, dia);
                      }}
                    >
                      {celula(dia, Number(dia.slice(5, 7)) === doTitulo.mes)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <aside className="w-[200px] shrink-0 max-md:w-full" aria-label="Sem data">
        {acimaDoSemData}
        <h3 className="label mb-1">Sem data ({semData.length})</h3>
        <ul className="m-0 flex list-none flex-col gap-1 p-0">{semData.map((i) => chip(i, null))}</ul>
      </aside>
    </div>
  );
}
