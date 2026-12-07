"use client";
// Troca da visualização da tela (Kanban, Lista, Calendário, Cronograma).

import { CalendarDays, ChartGantt, Columns3, List, type LucideIcon } from "lucide-react";

import MenuDeEscolha from "@/components/MenuDeEscolha";
import { ROTULO_DA_VISTA, type Vista } from "@/lib/vista";

const ICONE: Record<Vista, LucideIcon> = {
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
  compacto?: boolean;
}) {
  return (
    <MenuDeEscolha
      nome="Visualização"
      opcoes={vistas.map((v) => ({ valor: v, rotulo: ROTULO_DA_VISTA[v], Icone: ICONE[v] }))}
      valor={valor}
      onChange={onChange}
      compacto={compacto}
    />
  );
}
