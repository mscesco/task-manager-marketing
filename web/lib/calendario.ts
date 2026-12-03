// Onde cada item cai no calendário. Datas são "AAAA-MM-DD" e se comparam como texto
// (mesmo tamanho); nunca `Date`, que leria o dia à meia-noite UTC.

export type ItemDoCalendario = {
  id: string;
  titulo: string;
  /** O dia do item (o prazo); sem ele, o item vai para "Sem data". */
  fim: string | null;
  /** Cor da bolinha (um token `var(--x)`); sem ela, o chip fica neutro. */
  cor?: string;
  /** Texto pequeno antes do título (ex.: o caminho da subtarefa). */
  antes?: string;
  /** Cor da borda esquerda do cartão (ex.: o aviso de prazo), um token `var(--x)`. */
  corDoAviso?: string;
  /** Quem está no item; o cartão mostra o primeiro e "+N". */
  pessoas?: { id: string; name: string }[];
  /** Item encerrado (concluído, cancelado): o cartão fica apagado. */
  esmaecido?: boolean;
};

/** Quantos cartões cabem num dia do mês antes do "+N mais". */
export const LIMITE_POR_DIA = 3;

/** Os itens de cada dia de `dias` (cada um só no seu dia), na ordem recebida, e os que não têm dia. */
export function itensPorDia<T extends ItemDoCalendario>(
  itens: readonly T[],
  dias: readonly string[],
): { porDia: Map<string, T[]>; semData: T[] } {
  const porDia = new Map<string, T[]>(dias.map((d) => [d, []]));
  const semData: T[] = [];
  for (const item of itens) {
    if (!item.fim) semData.push(item);
    else porDia.get(item.fim)?.push(item);
  }
  return { porDia, semData };
}
