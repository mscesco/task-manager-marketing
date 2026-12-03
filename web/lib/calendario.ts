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
  /** Cor do título (ex.: o aviso de prazo), um token `var(--x)` de texto. */
  corDoTexto?: string;
};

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

/** Onde o chip do item fica dentro da faixa: o canto arredondado só nas pontas. */
export function pontaDaFaixa(item: ItemDoCalendario, dia: string): "unico" | "inicio" | "meio" | "fim" {
  const de = item.inicio && item.fim && item.inicio < item.fim ? item.inicio : item.fim;
  if (de === item.fim) return "unico";
  if (dia === de) return "inicio";
  if (dia === item.fim) return "fim";
  return "meio";
}
