"use client";
// "Exportar" da tela inicial: PDF é a impressão do navegador (o `@media print`
// do `globals.css` ajusta a tela); a planilha vem de `GET /dashboard/export`
// com os mesmos filtros da tela; "Tarefas…" abre a tela de exportação
// personalizada (`/inicio/exportar`, Spec 070).

import { useCallback, useState } from "react";
import { ChevronDown, Download, FileSpreadsheet, FileText, ListChecks } from "lucide-react";
import AnchoredPanel, { useAnchoredPanel } from "@/components/AnchoredPanel";
import { useAvisar } from "@/components/Toasts";
import type { ApiError } from "@/lib/api";

export default function ExportMenu({
  onSpreadsheet,
  tasksHref,
}: {
  onSpreadsheet: () => Promise<void>;
  /** A tela de exportação personalizada, já com os filtros do painel. */
  tasksHref: string;
}) {
  const avisar = useAvisar();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const panel = useAnchoredPanel<HTMLButtonElement>(open, () => close(), { larguraPainel: 240 });
  const anchor = panel.anchorRef;
  const close = useCallback(() => {
    setOpen(false);
    anchor.current?.focus();
  }, [anchor]);

  async function spreadsheet() {
    close();
    setBusy(true);
    try {
      await onSpreadsheet();
    } catch (e) {
      avisar((e as ApiError).message || "Não consegui gerar a planilha.");
    } finally {
      setBusy(false);
    }
  }

  function pdf() {
    close();
    // Depois de fechar: o painel aberto sairia no PDF.
    window.setTimeout(() => window.print(), 50);
  }

  return (
    <>
      <button
        ref={panel.anchorRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={busy}
        onClick={() => (open ? close() : setOpen(true))}
        className="flex h-9 items-center gap-2 rounded-[10px] border border-border bg-surface px-3 text-base font-semibold transition-[border-color] duration-150 hover:border-accent disabled:opacity-60"
      >
        <Download size={14} className="text-ink-faint" aria-hidden="true" />
        {busy ? "Gerando…" : "Exportar"}
        <ChevronDown size={14} className="text-ink-faint" aria-hidden="true" />
      </button>
      {open && panel.box && (
        <AnchoredPanel box={panel.box} panelRef={panel.panelRef} role="dialog" aria-label="Exportar" minWidth={240}>
          <ul className="m-0 list-none overflow-hidden rounded-md border border-border p-0">
            <li>
              <button
                type="button"
                onClick={pdf}
                className="flex w-full items-center gap-2.5 border-0 bg-transparent px-3 py-2 text-left text-md hover:bg-surface-2"
              >
                <FileText size={16} className="text-ink-faint" aria-hidden="true" />
                <span className="flex flex-col">
                  PDF
                  <span className="text-xs text-ink-faint">o painel como está na tela</span>
                </span>
              </button>
            </li>
            <li className="border-t border-border">
              <button
                type="button"
                onClick={() => void spreadsheet()}
                className="flex w-full items-center gap-2.5 border-0 bg-transparent px-3 py-2 text-left text-md hover:bg-surface-2"
              >
                <FileSpreadsheet size={16} className="text-ink-faint" aria-hidden="true" />
                <span className="flex flex-col">
                  Planilha (Excel)
                  <span className="text-xs text-ink-faint">números e tarefas, para mexer</span>
                </span>
              </button>
            </li>
            <li className="border-t border-border">
              <a
                href={tasksHref}
                className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-md text-ink no-underline hover:bg-surface-2"
              >
                <ListChecks size={16} className="text-ink-faint" aria-hidden="true" />
                <span className="flex flex-col">
                  Tarefas…
                  <span className="text-xs text-ink-faint">escolha as tarefas e os campos</span>
                </span>
              </a>
            </li>
          </ul>
        </AnchoredPanel>
      )}
    </>
  );
}
