// Rascunho de um modelo de tarefa no editor: a árvore com chaves estáveis e as
// operações dela. Puro; quem grava é a tela.

import type { TemplateNode } from "@/lib/api";
import { somarDias } from "@/lib/baseViews";
import { diasEntre } from "@/lib/cronograma";
import { errosDosLinks, paraEnvio, rascunhoDe, temErro, type RascunhoLink } from "@/lib/links";

export const MAX_TAREFAS = 100;
export const MAX_NIVEIS = 5;

export type NoDoModelo = Omit<TemplateNode, "links" | "children"> & {
  chave: string;
  links: RascunhoLink[];
  children: NoDoModelo[];
};

/** Posição do nó: índices dos filhos desde a raiz (`[]` = a tarefa principal). */
export type Caminho = readonly number[];

let contador = 0;
const novaChave = () => `no-${++contador}`;

export function noVazio(title = ""): NoDoModelo {
  return {
    chave: novaChave(), title, description: "", start_offset: null, due_offset: null,
    assignee_ids: [], links: [], children: [],
  };
}

export function paraRascunho(no: TemplateNode): NoDoModelo {
  return {
    ...no,
    chave: novaChave(),
    links: rascunhoDe(no.links ?? []),
    children: (no.children ?? []).map(paraRascunho),
  };
}

export function paraEnvioDoModelo(no: NoDoModelo): TemplateNode {
  return {
    title: no.title.trim(),
    description: no.description,
    start_offset: no.start_offset,
    due_offset: no.due_offset,
    assignee_ids: no.assignee_ids,
    links: paraEnvio(no.links),
    children: no.children.map(paraEnvioDoModelo),
  };
}

export function todos(no: NoDoModelo, nivel = 1): { no: NoDoModelo; nivel: number }[] {
  return [{ no, nivel }, ...no.children.flatMap((c) => todos(c, nivel + 1))];
}

/** O primeiro problema que impede salvar, ou `null`. Espelha a regra do servidor. */
export function problemaDoModelo(nome: string, raiz: NoDoModelo): string | null {
  if (!nome.trim()) return "Dê um nome ao modelo.";
  const lista = todos(raiz);
  if (lista.length > MAX_TAREFAS) return `Um modelo tem no máximo ${MAX_TAREFAS} tarefas, contando as subtarefas.`;
  if (Math.max(...lista.map((x) => x.nivel)) > MAX_NIVEIS) return `Um modelo tem no máximo ${MAX_NIVEIS} níveis de subtarefa.`;
  for (const { no } of lista) {
    if (!no.title.trim()) return "Toda tarefa do modelo precisa de título.";
    if (no.start_offset !== null && no.due_offset !== null && no.start_offset > no.due_offset) {
      return `Em “${no.title.trim()}”, o início vem depois do prazo.`;
    }
    if (temErro(errosDosLinks(no.links))) return `Confira os links de “${no.title.trim()}”.`;
  }
  return null;
}

function mapear(raiz: NoDoModelo, caminho: Caminho, f: (no: NoDoModelo) => NoDoModelo): NoDoModelo {
  if (caminho.length === 0) return f(raiz);
  const [i, ...resto] = caminho;
  return { ...raiz, children: raiz.children.map((c, j) => (j === i ? mapear(c, resto, f) : c)) };
}

export function atualizar(raiz: NoDoModelo, caminho: Caminho, patch: Partial<NoDoModelo>): NoDoModelo {
  return mapear(raiz, caminho, (no) => ({ ...no, ...patch }));
}

export function adicionarFilha(raiz: NoDoModelo, caminho: Caminho): NoDoModelo {
  return mapear(raiz, caminho, (no) => ({ ...no, children: [...no.children, noVazio()] }));
}

const pai = (c: Caminho) => c.slice(0, -1);
const ultimo = (c: Caminho) => c[c.length - 1];

function noEm(raiz: NoDoModelo, caminho: Caminho): NoDoModelo {
  return caminho.reduce((no, i) => no.children[i], raiz);
}

export function remover(raiz: NoDoModelo, caminho: Caminho): NoDoModelo {
  const i = ultimo(caminho);
  return mapear(raiz, pai(caminho), (no) => ({ ...no, children: no.children.filter((_, j) => j !== i) }));
}

/** Troca de lugar com a irmã de cima (-1) ou de baixo (+1). */
export function mover(raiz: NoDoModelo, caminho: Caminho, delta: -1 | 1): NoDoModelo {
  const i = ultimo(caminho);
  return mapear(raiz, pai(caminho), (no) => {
    const j = i + delta;
    if (j < 0 || j >= no.children.length) return no;
    const filhos = [...no.children];
    [filhos[i], filhos[j]] = [filhos[j], filhos[i]];
    return { ...no, children: filhos };
  });
}

/** Vira a última subtarefa da irmã de cima. Sem irmã de cima, nada muda. */
export function aninhar(raiz: NoDoModelo, caminho: Caminho): NoDoModelo {
  const i = ultimo(caminho);
  if (i === 0) return raiz;
  const no = noEm(raiz, caminho);
  return mapear(raiz, pai(caminho), (p) => ({
    ...p,
    children: p.children
      .map((c, j) => (j === i - 1 ? { ...c, children: [...c.children, no] } : c))
      .filter((_, j) => j !== i),
  }));
}

/** Sobe um nível: vira a irmã logo abaixo da mãe. Filha direta da principal não sobe. */
export function desaninhar(raiz: NoDoModelo, caminho: Caminho): NoDoModelo {
  if (caminho.length < 2) return raiz;
  const no = noEm(raiz, caminho);
  const semEle = remover(raiz, caminho);
  const mae = ultimo(pai(caminho));
  return mapear(semEle, pai(pai(caminho)), (avo) => ({
    ...avo,
    children: [...avo.children.slice(0, mae + 1), no, ...avo.children.slice(mae + 1)],
  }));
}

/** A data de um prazo relativo, contada de `base` ("AAAA-MM-DD"). */
export function dataDoDia(base: string, dias: number | null): string | null {
  return dias === null ? null : somarDias(base, dias);
}

// ---- Revisão no modal de Nova tarefa: datas de verdade, que a pessoa pode mudar.

export type NoRevisado = {
  chave: string;
  incluir: boolean;
  title: string;
  description: string;
  links: { title: string; url: string }[];
  start: string | null;
  due: string | null;
  assignee_ids: string[];
  children: NoRevisado[];
};

/** A árvore do modelo com as datas contadas de `base`. `alcanca` tira os padrões que não enxergam o time. */
export function revisaoDe(no: TemplateNode, base: string, alcanca: ReadonlySet<string> | null): NoRevisado {
  return {
    chave: novaChave(),
    incluir: true,
    title: no.title,
    description: no.description,
    links: no.links,
    start: dataDoDia(base, no.start_offset),
    due: dataDoDia(base, no.due_offset),
    assignee_ids: alcanca ? no.assignee_ids.filter((id) => alcanca.has(id)) : no.assignee_ids,
    children: no.children.map((c) => revisaoDe(c, base, alcanca)),
  };
}

/** Troca do dia de partida: todas as datas andam junto, inclusive as já mexidas. */
export function deslocar(no: NoRevisado, dias: number): NoRevisado {
  const mais = (d: string | null) => (d ? somarDias(d, dias) : null);
  return { ...no, start: mais(no.start), due: mais(no.due), children: no.children.map((c) => deslocar(c, dias)) };
}

export function revisados(no: NoRevisado): NoRevisado[] {
  return no.incluir ? [no, ...no.children.flatMap(revisados)] : [];
}

/** Espelha o servidor: cada data fica a até 365 dias da mais cedo (contando o dia de partida). */
export const MAX_DIAS = 365;

export function problemaDaRevisao(raiz: NoRevisado, base: string): string | null {
  for (const no of revisados(raiz)) {
    if (!no.title.trim()) return "Toda tarefa precisa de título.";
    if (no.start && no.due && no.start > no.due) return `Em “${no.title.trim()}”, o início vem depois do prazo.`;
  }
  const datas = [base, ...revisados(raiz).flatMap((n) => [n.start, n.due]).filter((d): d is string => !!d)].sort();
  if (diasEntre(datas[0], datas[datas.length - 1]) > MAX_DIAS) {
    return `As datas ficam a no máximo ${MAX_DIAS} dias umas das outras; confira as que você mudou.`;
  }
  return null;
}

/**
 * O corpo do `from-template`: o servidor só aceita dias a partir da base, então a
 * base vira a data mais cedo da árvore (uma data mexida para antes do dia de partida vale).
 */
export function envioDaRevisao(raiz: NoRevisado, base: string): { base_date: string; tree: TemplateNode } {
  const datas = revisados(raiz).flatMap((n) => [n.start, n.due]).filter((d): d is string => !!d);
  const ancora = [base, ...datas].sort()[0];
  const dias = (d: string | null) => (d ? diasEntre(ancora, d) : null);
  const tree = (no: NoRevisado): TemplateNode => ({
    title: no.title.trim(),
    description: no.description,
    start_offset: dias(no.start),
    due_offset: dias(no.due),
    assignee_ids: no.assignee_ids,
    links: no.links,
    children: no.children.filter((c) => c.incluir).map(tree),
  });
  return { base_date: ancora, tree: tree(raiz) };
}
