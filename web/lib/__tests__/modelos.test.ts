import { describe, expect, it } from "vitest";
import {
  adicionarFilha, aninhar, atualizar, desaninhar, mover, noVazio, paraEnvioDoModelo,
  paraRascunho, problemaDoModelo, remover, type NoDoModelo,
} from "@/lib/modelos";

const titulos = (no: NoDoModelo): unknown => ({ t: no.title, c: no.children.map(titulos) });

function arvore() {
  return paraRascunho({
    title: "Raiz", description: "", start_offset: null, due_offset: 5, assignee_ids: [], links: [],
    children: ["A", "B", "C"].map((t) => ({
      title: t, description: "", start_offset: null, due_offset: null, assignee_ids: [], links: [], children: [],
    })),
  });
}

describe("operações da árvore", () => {
  it("mover troca com a irmã e para nas pontas", () => {
    expect(titulos(mover(arvore(), [1], -1))).toEqual({ t: "Raiz", c: [{ t: "B", c: [] }, { t: "A", c: [] }, { t: "C", c: [] }] });
    expect(titulos(mover(arvore(), [0], -1))).toEqual(titulos(arvore()));
  });
  it("aninhar vira filha da irmã de cima; desaninhar volta logo depois da mãe", () => {
    const aninhada = aninhar(arvore(), [1]);
    expect(titulos(aninhada)).toEqual({ t: "Raiz", c: [{ t: "A", c: [{ t: "B", c: [] }] }, { t: "C", c: [] }] });
    expect(titulos(desaninhar(aninhada, [0, 0]))).toEqual(titulos(arvore()));
    expect(titulos(aninhar(arvore(), [0]))).toEqual(titulos(arvore()));
  });
  it("adicionar, atualizar e remover", () => {
    let r = adicionarFilha(arvore(), [2]);
    r = atualizar(r, [2, 0], { title: "C1" });
    r = remover(r, [0]);
    expect(titulos(r)).toEqual({ t: "Raiz", c: [{ t: "B", c: [] }, { t: "C", c: [{ t: "C1", c: [] }] }] });
  });
});

describe("problemaDoModelo", () => {
  it("pede nome, título e início antes do prazo", () => {
    expect(problemaDoModelo("", arvore())).toBe("Dê um nome ao modelo.");
    expect(problemaDoModelo("M", atualizar(arvore(), [0], { title: " " }))).toBe("Toda tarefa do modelo precisa de título.");
    expect(problemaDoModelo("M", atualizar(arvore(), [1], { start_offset: 3, due_offset: 2 }))).toBe(
      "Em “B”, o início vem depois do prazo.",
    );
    expect(problemaDoModelo("M", arvore())).toBeNull();
  });
  it("barra mais de cinco níveis", () => {
    let raiz = noVazio("1");
    let caminho: number[] = [];
    for (let n = 2; n <= 6; n++) {
      raiz = adicionarFilha(raiz, caminho);
      caminho = [...caminho, 0];
      raiz = atualizar(raiz, caminho, { title: String(n) });
    }
    expect(problemaDoModelo("M", raiz)).toBe("Um modelo tem no máximo 5 níveis de subtarefa.");
  });
});

it("ida e volta pelo servidor preserva a árvore", () => {
  const envio = paraEnvioDoModelo(arvore());
  expect(paraEnvioDoModelo(paraRascunho(envio))).toEqual(envio);
});
