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

/**
 * Como o `MenuDeEscolha`, mas marca várias opções: o menu fica aberto a cada
 * clique, e a última marcada não desmarca (nada marcado esvaziaria a tela).
 */
export function MenuDeVarias<T extends string>({
  nome,
  opcoes,
  valores,
  onChange,
  resumo,
  compacto = false,
}: {
  nome: string;
  opcoes: readonly OpcaoDoMenu<T>[];
  valores: ReadonlySet<T>;
  onChange: (v: Set<T>) => void;
  /** O texto do botão para as marcadas (ex.: "Responsável, Sigo"). */
  resumo: string;
  compacto?: boolean;
}) {
  const [aberto, setAberto] = useState(false);
  const painel = useAnchoredPanel<HTMLButtonElement>(aberto, () => fechar(), { larguraPainel: 220 });
  const gatilho = painel.anchorRef;
  const fechar = useCallback(() => {
    setAberto(false);
    gatilho.current?.focus();
  }, [gatilho]);

  return (
    <>
      <button
        ref={painel.anchorRef}
        type="button"
        className="btn"
        style={{ fontSize: 13, padding: compacto ? "6px 10px" : "7px 12px", fontWeight: 600 }}
        aria-label={`${nome}: ${resumo}`}
        aria-haspopup="menu"
        aria-expanded={aberto}
        onClick={() => (aberto ? fechar() : setAberto(true))}
      >
        {resumo}
        <ChevronDown size={14} aria-hidden className="text-ink-faint" />
      </button>
      {aberto && painel.box && (
        <AnchoredPanel box={painel.box} panelRef={painel.panelRef} role="menu" aria-label={nome} minWidth={220}>
          <ul className="m-0 list-none overflow-hidden rounded-md border border-border p-0">
            {opcoes.map(({ valor: v, rotulo }) => {
              const marcada = valores.has(v);
              const unica = marcada && valores.size === 1;
              return (
                <li key={v}>
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={marcada}
                    aria-disabled={unica || undefined}
                    className="flex w-full items-center gap-2.5 border-0 bg-transparent px-3 py-2 text-left text-md text-ink hover:bg-surface-2"
                    onClick={() => {
                      if (unica) return;
                      const prox = new Set(valores);
                      if (marcada) prox.delete(v);
                      else prox.add(v);
                      onChange(prox);
                    }}
                  >
                    <span
                      aria-hidden
                      className={`inline-flex size-4 shrink-0 items-center justify-center rounded border ${
                        marcada ? "border-accent bg-accent text-white" : "border-border"
                      }`}
                    >
                      {marcada && <Check size={12} strokeWidth={3} />}
                    </span>
                    <span className="flex-1">{rotulo}</span>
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
