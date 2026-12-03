"use client";
// Botões de trocar a visualização da tela (Kanban, Lista, Calendário, Cronograma).

import { ROTULO_DA_VISTA, type Vista } from "@/lib/vista";

export default function TrocaDeVista({
  vistas,
  valor,
  onChange,
}: {
  vistas: readonly Vista[];
  valor: Vista;
  onChange: (v: Vista) => void;
}) {
  return (
    <div role="group" aria-label="Visualização" style={{ display: "inline-flex", gap: 4 }}>
      {vistas.map((v) => (
        <button
          key={v}
          type="button"
          onClick={() => onChange(v)}
          aria-pressed={valor === v}
          className="tappable"
          style={{
            padding: "5px 12px", borderRadius: 999, fontSize: 12,
            fontWeight: 600, cursor: "pointer", lineHeight: 1,
            border: "1px solid var(--border)",
            background: valor === v ? "var(--accent-soft)" : "var(--surface-2)",
            color: valor === v ? "var(--accent)" : "var(--text-faint)",
          }}
        >
          {ROTULO_DA_VISTA[v]}
        </button>
      ))}
    </div>
  );
}
