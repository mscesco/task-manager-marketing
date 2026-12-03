// Onde cada item cai no calendário. Datas são "AAAA-MM-DD" e se comparam como texto
// (mesmo tamanho); nunca `Date`, que leria o dia à meia-noite UTC.

export type ItemDoCalendario = {
  id: string;
  titulo: string;
  /** Com `inicio` antes de `fim`, o item ocupa todos os dias entre os dois (faixa). */
  inicio: string | null;
  /** O dia do item; sem ele, o item vai para "Sem data". */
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

/** Os itens de cada dia de `dias`, na ordem recebida, e os que não têm dia. */
export function itensPorDia<T extends ItemDoCalendario>(
  itens: readonly T[],
  dias: readonly string[],
): { porDia: Map<string, T[]>; semData: T[] } {
  const porDia = new Map<string, T[]>(dias.map((d) => [d, []]));
  const semData: T[] = [];
  const primeiro = dias[0];
  const ultimo = dias[dias.length - 1];
  for (const item of itens) {
    if (!item.fim) {
      semData.push(item);
      continue;
    }
    const de = item.inicio && item.inicio < item.fim ? item.inicio : item.fim;
    // Fora da janela não precisa andar dia a dia.
    if (item.fim < primeiro || de > ultimo) continue;
    for (const d of dias) if (d >= de && d <= item.fim) porDia.get(d)!.push(item);
  }
  return { porDia, semData };
}

/**
 * O que o item é neste dia: 0 = vence nele, 1 = começa nele, 2 = só passa por ele.
 * O dia mostra primeiro o que vence; quem só passa vira cartão de uma linha.
 */
export function pesoNoDia(item: ItemDoCalendario, dia: string): 0 | 1 | 2 {
  if (item.fim === dia) return 0;
  if (item.inicio === dia) return 1;
  return 2;
}

export function ordenarDoDia<T extends ItemDoCalendario>(itens: readonly T[], dia: string): T[] {
  return [...itens].sort((a, b) => pesoNoDia(a, dia) - pesoNoDia(b, dia));
}
