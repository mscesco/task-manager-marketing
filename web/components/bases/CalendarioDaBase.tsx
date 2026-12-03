"use client";
// Visão de calendário da Base: cada linha no dia da coluna de data (`date_column`);
// as sem data numa lista ao lado. Arrastar para outro dia edita a célula de data;
// a alternativa de teclado é a visão de tabela.

import Calendario from "@/components/Calendario";
import type { BaseCellValue, BaseColumn, BaseRow } from "@/lib/api";
import { textoDaCelula } from "@/lib/baseTable";
import type { ItemDoCalendario } from "@/lib/calendario";

export default function CalendarioDaBase({
  linhas,
  colunas,
  data,
  podeEditar,
  onGravar,
}: {
  linhas: BaseRow[];
  colunas: BaseColumn[];
  data: BaseColumn;
  podeEditar: boolean;
  onGravar: (linha: BaseRow, coluna: BaseColumn, valor: BaseCellValue | null) => void;
}) {
  const titulo = colunas.find((c) => c.type === "title");
  const itens: (ItemDoCalendario & { linha: BaseRow })[] = linhas.map((l) => {
    const v = l.values[data.id];
    return {
      id: l.id,
      linha: l,
      titulo: (titulo && textoDaCelula(titulo, l.values[titulo.id])) || "Sem título",
      inicio: null,
      fim: typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null,
    };
  });
  return (
    <Calendario
      itens={itens}
      podeArrastar={podeEditar}
      onSoltar={(item, dia) => onGravar(item.linha, data, dia)}
    />
  );
}
