// Regras do cronograma: onde a barra fica na janela e o que um arraste grava.
// Dias são "AAAA-MM-DD", sem `Date`.

import { dataParaTela } from "@/lib/baseTable";
import { diaDaSemana, diasDesdeEpoca, somarDias } from "@/lib/baseViews";

/** Quantos dias de `de` até `ate` (negativo se `ate` vem antes). */
export function diasEntre(de: string, ate: string): number {
  const n = (d: string) => diasDesdeEpoca(Number(d.slice(0, 4)), Number(d.slice(5, 7)), Number(d.slice(8)));
  return n(ate) - n(de);
}

type ComDatas = { start_date: string | null; due_date: string | null };

/** O começo e o fim que a tarefa ocupa; só uma das datas = marco de um dia. */
export function extensao(t: ComDatas): { de: string; ate: string; marco: boolean } | null {
  const de = t.start_date ?? t.due_date;
  const ate = t.due_date ?? t.start_date;
  if (!de || !ate) return null;
  // Início depois do prazo (dado torto) vira marco no prazo, como no calendário.
  if (de > ate) return { de: ate, ate, marco: true };
  return { de, ate, marco: !t.start_date || !t.due_date };
}

/**
 * A barra em colunas da janela (`inicio`, `dias` dias): índice da primeira e da
 * última, recortadas nas bordas, e se ela continua para fora de cada lado.
 * `null` = fora da janela ou sem data.
 */
export function barraNaJanela(
  t: ComDatas,
  inicio: string,
  dias: number,
): { primeira: number; ultima: number; corteEsq: boolean; corteDir: boolean; marco: boolean } | null {
  const e = extensao(t);
  if (!e) return null;
  const a = diasEntre(inicio, e.de);
  const b = diasEntre(inicio, e.ate);
  if (b < 0 || a > dias - 1) return null;
  return {
    primeira: Math.max(a, 0),
    ultima: Math.min(b, dias - 1),
    corteEsq: a < 0,
    corteDir: b > dias - 1,
    marco: e.marco,
  };
}

export type ModoDoArraste = "mover" | "inicio" | "fim";

/**
 * As datas depois de arrastar `delta` dias. Mover leva as duas datas que existem;
 * puxar uma ponta muda só ela. Ponta que passa da outra é recusada com o motivo.
 */
export function aplicarArraste(
  t: ComDatas,
  modo: ModoDoArraste,
  delta: number,
): { start_date: string | null; due_date: string | null } | { erro: string } {
  const mais = (d: string | null) => (d ? somarDias(d, delta) : null);
  if (modo === "mover") return { start_date: mais(t.start_date), due_date: mais(t.due_date) };
  if (modo === "inicio") {
    const novo = mais(t.start_date);
    if (novo && t.due_date && novo > t.due_date) {
      return { erro: `O início não pode passar do prazo (${dataParaTela(t.due_date)}).` };
    }
    return { start_date: novo, due_date: t.due_date };
  }
  const novo = mais(t.due_date);
  if (novo && t.start_date && novo < t.start_date) {
    return { erro: `O prazo não pode ficar antes do início (${dataParaTela(t.start_date)}).` };
  }
  return { start_date: t.start_date, due_date: novo };
}

export type Zoom = "semana" | "mes";
const ALVO: Record<Zoom, number> = { semana: 36, mes: 12 };
const MINIMO: Record<Zoom, number> = { semana: 28, mes: 84 };

/**
 * Quantos dias a janela mostra e quantos px cada um ocupa, para encher `largura`
 * exatamente (sem rolar de lado). Nunca menos que 4 semanas (ou 12, nos meses):
 * na tela estreita os dias encolhem.
 */
export function janelaQueCabe(largura: number, zoom: Zoom): { dias: number; w: number } {
  const dias = Math.max(MINIMO[zoom], Math.floor(largura / ALVO[zoom]));
  return { dias, w: largura / dias };
}

export function fimDeSemana(d: string): boolean {
  const dow = diaDaSemana(Number(d.slice(0, 4)), Number(d.slice(5, 7)), Number(d.slice(8)));
  return dow === 0 || dow === 6;
}

export type Agrupamento = "nenhum" | "coluna" | "responsavel" | "projeto";

type ComGrupo = { column_id: string; assignee_ids?: string[]; project_id: string | null };

/**
 * As tarefas em grupos, na ordem do agrupamento. Por responsável, a tarefa entra
 * em cada um dos dela. "Sem responsável" e "Sem projeto" vão por último; o grupo
 * vazio não aparece. `nenhum` = um grupo só, sem título.
 */
export function agrupar<T extends ComGrupo>(
  tarefas: readonly T[],
  por: Agrupamento,
  nomes: {
    colunas: readonly { id: string; name: string }[];
    pessoas: ReadonlyMap<string, string>;
    projetos?: ReadonlyMap<string, string>;
  },
): { chave: string; titulo: string | null; tarefas: T[] }[] {
  if (por === "nenhum") return [{ chave: "todas", titulo: null, tarefas: [...tarefas] }];
  if (por === "coluna") {
    return nomes.colunas
      .map((c) => ({ chave: c.id, titulo: c.name, tarefas: tarefas.filter((t) => t.column_id === c.id) }))
      .filter((g) => g.tarefas.length > 0);
  }
  const chavesDe = (t: T): string[] =>
    por === "responsavel" ? (t.assignee_ids?.length ? t.assignee_ids : [""]) : [t.project_id ?? ""];
  const nomeDe = (k: string) =>
    por === "responsavel"
      ? k ? (nomes.pessoas.get(k) ?? "Pessoa") : "Sem responsável"
      : k ? (nomes.projetos?.get(k) ?? "Projeto") : "Sem projeto";
  const grupos = new Map<string, T[]>();
  for (const t of tarefas) for (const k of chavesDe(t)) grupos.set(k, [...(grupos.get(k) ?? []), t]);
  return [...grupos.entries()]
    .map(([k, ts]) => ({ chave: k || "sem", titulo: nomeDe(k), tarefas: ts }))
    .sort((a, b) =>
      a.chave === "sem" ? 1 : b.chave === "sem" ? -1 : a.titulo.localeCompare(b.titulo, "pt-BR"),
    );
}
