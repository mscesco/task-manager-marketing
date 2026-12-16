"use client";
// Confirmação na própria tela, no lugar do `window.confirm` do navegador.
// `const [confirm, confirmDialog] = useConfirm()`; renderize `confirmDialog` e
// pergunte com `if (!(await confirm({ ... }))) return;`.
// Esc e Cancelar respondem `false`. O foco começa no Cancelar (o destrutivo não
// é o padrão), fica preso nos dois botões e volta para onde estava ao fechar.

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";

import CaixaDeDialogo from "@/components/CaixaDeDialogo";

export interface ConfirmOptions {
  title: string;
  /** Uma ou mais frases abaixo do título; cada item vira um parágrafo. */
  body?: string | string[];
  /** Rótulo do botão que confirma ("Excluir projeto", "Descartar"). */
  confirmLabel: string;
  /** `false` para confirmar algo que não destrói nada (botão primário). */
  danger?: boolean;
}

interface Pending extends ConfirmOptions {
  resolve: (ok: boolean) => void;
}

export function useConfirm(): readonly [(options: ConfirmOptions) => Promise<boolean>, ReactNode] {
  const [pending, setPending] = useState<Pending | null>(null);

  const confirm = useCallback(
    (options: ConfirmOptions) => new Promise<boolean>((resolve) => setPending({ ...options, resolve })),
    []
  );

  const dialog = pending ? (
    <ConfirmDialog
      {...pending}
      onAnswer={(ok) => {
        pending.resolve(ok);
        setPending(null);
      }}
    />
  ) : null;

  return [confirm, dialog] as const;
}

function ConfirmDialog({
  title,
  body,
  confirmLabel,
  danger = true,
  onAnswer,
}: ConfirmOptions & { onAnswer: (ok: boolean) => void }) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const bodyId = useId();

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    cancelRef.current?.focus();
    return () => before?.focus?.();
  }, []);

  const paragraphs = body === undefined ? [] : Array.isArray(body) ? body : [body];

  return (
    <CaixaDeDialogo
      ariaLabel={title}
      ariaDescribedBy={paragraphs.length > 0 ? bodyId : undefined}
      largura={440}
      onEsc={() => onAnswer(false)}
    >
      <div
        onKeyDown={(e) => {
          // O Esc é desta caixa: quem escuta na `window` (a janela de baixo) ignora.
          if (e.key === "Escape") e.preventDefault();
          if (e.key !== "Tab") return;
          // Só dois botões: o Tab vai e volta entre eles, e não chega a um
          // diálogo de fora que também prenda o Tab.
          e.preventDefault();
          e.stopPropagation();
          const next = document.activeElement === cancelRef.current ? confirmRef : cancelRef;
          next.current?.focus();
        }}
      >
        <h2 className="mb-2 mt-0 text-lg">{title}</h2>
        <div id={bodyId}>
          {paragraphs.map((p) => (
            <p key={p} className="muted mb-2 mt-0 text-sm">
              {p}
            </p>
          ))}
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button ref={cancelRef} type="button" className="btn btn-ghost" onClick={() => onAnswer(false)}>
            Cancelar
          </button>
          <button
            ref={confirmRef}
            type="button"
            className={danger ? "btn btn-danger" : "btn btn-primary"}
            onClick={() => onAnswer(true)}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </CaixaDeDialogo>
  );
}
