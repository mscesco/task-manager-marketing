"use client";
// Troca da visualização da tela (Kanban, Lista, Calendário, Cronograma): um botão
// com a vista atual que abre o menu das outras, como o "Filtros" ao lado.

import { useCallback, useState } from "react";
import { CalendarDays, ChartGantt, Check, ChevronDown, Columns3, List } from "lucide-react";

import AnchoredPanel, { useAnchoredPanel } from "@/components/AnchoredPanel";
import { ROTULO_DA_VISTA, type Vista } from "@/lib/vista";

const ICONE: Record<Vista, typeof List> = {
  kanban: Columns3,
  lista: List,
  calendario: CalendarDays,
  cronograma: ChartGantt,
};

export default function TrocaDeVista({
  vistas,
  valor,
  onChange,
  compacto = false,
}: {
  vistas: readonly Vista[];
  valor: Vista;
  onChange: (v: Vista) => void;
  /** Na altura dos campos menores de Minhas tarefas. */
  compacto?: boolean;
}) {
  const [aberto, setAberto] = useState(false);
  const painel = useAnchoredPanel<HTMLButtonElement>(aberto, () => fechar(), { larguraPainel: 190 });
  const gatilho = painel.anchorRef;
  const fechar = useCallback(() => {
    setAberto(false);
    gatilho.current?.focus();
  }, [gatilho]);
  const Atual = ICONE[valor];

  return (
    <>
      <button
        ref={painel.anchorRef}
        type="button"
        className="btn"
        // `.btn` vence o Tailwind: fonte e padding inline, como o "Filtros".
        style={{ fontSize: 13, padding: compacto ? "6px 10px" : "7px 12px", fontWeight: 600 }}
        aria-label={`Visualização: ${ROTULO_DA_VISTA[valor]}`}
        aria-haspopup="menu"
        aria-expanded={aberto}
        onClick={() => (aberto ? fechar() : setAberto(true))}
      >
        <Atual size={14} aria-hidden />
        {ROTULO_DA_VISTA[valor]}
        <ChevronDown size={14} aria-hidden className="text-ink-faint" />
      </button>
      {aberto && painel.box && (
        <AnchoredPanel box={painel.box} panelRef={painel.panelRef} role="menu" aria-label="Visualização" minWidth={190}>
          <ul className="m-0 list-none overflow-hidden rounded-md border border-border p-0">
            {vistas.map((v) => {
              const Icone = ICONE[v];
              return (
                <li key={v}>
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={valor === v}
                    className={`flex w-full items-center gap-2.5 border-0 bg-transparent px-3 py-2 text-left text-md hover:bg-surface-2 ${
                      valor === v ? "font-semibold text-accent" : "text-ink"
                    }`}
                    onClick={() => {
                      fechar();
                      onChange(v);
                    }}
                  >
                    <Icone size={15} aria-hidden className={valor === v ? "" : "text-ink-faint"} />
                    <span className="flex-1">{ROTULO_DA_VISTA[v]}</span>
                    {valor === v && <Check size={14} aria-hidden />}
                  </button>
                </li>
              );
            })}
          </ul>
        </AnchoredPanel>
      )}
    </>
  );
}
