"use client";
// Botão com a opção atual que abre um menu das opções, no lugar do <select>
// nativo (cuja lista aberta é a do sistema e destoa da tela). Usado na troca de
// visualização e no seletor de time.

import { useCallback, useState } from "react";
import { Check, ChevronDown, type LucideIcon } from "lucide-react";

import AnchoredPanel, { useAnchoredPanel } from "@/components/AnchoredPanel";

export type OpcaoDoMenu<T extends string> = { valor: T; rotulo: string; Icone?: LucideIcon };

export default function MenuDeEscolha<T extends string>({
  nome,
  opcoes,
  valor,
  onChange,
  compacto = false,
}: {
  /** O que se escolhe ("Visualização", "Time"): nome do botão e do menu. */
  nome: string;
  opcoes: readonly OpcaoDoMenu<T>[];
  valor: T;
  onChange: (v: T) => void;
  /** Na altura dos campos menores de Minhas tarefas. */
  compacto?: boolean;
}) {
  const [aberto, setAberto] = useState(false);
  const painel = useAnchoredPanel<HTMLButtonElement>(aberto, () => fechar(), { larguraPainel: 200 });
  const gatilho = painel.anchorRef;
  const fechar = useCallback(() => {
    setAberto(false);
    gatilho.current?.focus();
  }, [gatilho]);
  const atual = opcoes.find((o) => o.valor === valor);
  const Atual = atual?.Icone;

  return (
    <>
      <button
        ref={painel.anchorRef}
        type="button"
        className="btn"
        // `.btn` vence o Tailwind: fonte e padding inline, como o "Filtros".
        style={{ fontSize: 13, padding: compacto ? "6px 10px" : "7px 12px", fontWeight: 600 }}
        aria-label={`${nome}: ${atual?.rotulo ?? ""}`}
        aria-haspopup="menu"
        aria-expanded={aberto}
        onClick={() => (aberto ? fechar() : setAberto(true))}
      >
        {Atual && <Atual size={14} aria-hidden />}
        {atual?.rotulo}
        <ChevronDown size={14} aria-hidden className="text-ink-faint" />
      </button>
      {aberto && painel.box && (
        <AnchoredPanel box={painel.box} panelRef={painel.panelRef} role="menu" aria-label={nome} minWidth={200}>
          <ul className="m-0 list-none overflow-hidden rounded-md border border-border p-0">
            {opcoes.map(({ valor: v, rotulo, Icone }) => (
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
                  {Icone && <Icone size={15} aria-hidden className={valor === v ? "" : "text-ink-faint"} />}
                  <span className="flex-1">{rotulo}</span>
                  {valor === v && <Check size={14} aria-hidden />}
                </button>
              </li>
            ))}
          </ul>
        </AnchoredPanel>
      )}
    </>
  );
}
