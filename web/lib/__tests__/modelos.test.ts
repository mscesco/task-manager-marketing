import { describe, expect, it } from "vitest";
import {
  adicionarFilha, aninhar, atualizar, deslocar, desaninhar, envioDaRevisao, mover, noVazio,
  paraEnvioDoModelo, paraRascunho, problemaDaRevisao, problemaDoModelo, remover, revisaoDe,
  type NoDoModelo,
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

describe("revisão no modal", () => {
  const modelo = {
    title: "Post", description: "", start_offset: null, due_offset: 5, assignee_ids: ["ana", "fora"], links: [],
    children: [{ title: "Arte", description: "", start_offset: 1, due_offset: 2, assignee_ids: [], links: [], children: [] }],
  };

  it("conta as datas do dia de partida e tira quem não alcança", () => {
    const r = revisaoDe(modelo, "2026-12-28", new Set(["ana"]));
    expect([r.due, r.children[0].start, r.children[0].due]).toEqual(["2027-01-02", "2026-12-29", "2026-12-30"]);
    expect(r.assignee_ids).toEqual(["ana"]);
  });

  it("trocar o dia de partida leva as datas junto", () => {
    const r = deslocar(revisaoDe(modelo, "2026-12-28", null), 3);
    expect([r.due, r.children[0].due]).toEqual(["2027-01-05", "2027-01-02"]);
  });

  it("envio volta a dias, sem as desmarcadas; data antes da base vira a base", () => {
    let r = revisaoDe(modelo, "2026-12-10", null);
    r = { ...r, children: [{ ...r.children[0], start: "2026-12-08" }] };
    expect(envioDaRevisao(r, "2026-12-10")).toEqual({
      base_date: "2026-12-08",
      tree: { ...modelo, start_offset: null, due_offset: 7, children: [{ ...modelo.children[0], start_offset: 0, due_offset: 4 }] },
    });
    const sem = { ...r, children: [{ ...r.children[0], incluir: false }] };
    expect(envioDaRevisao(sem, "2026-12-10").tree.children).toEqual([]);
  });

  it("problema: título vazio ou início depois do prazo, só nas incluídas", () => {
    const r = revisaoDe(modelo, "2026-12-10", null);
    const torta = { ...r, children: [{ ...r.children[0], start: "2026-12-20" }] };
    expect(problemaDaRevisao(torta, "2026-12-10")).toBe("Em “Arte”, o início vem depois do prazo.");
    expect(problemaDaRevisao({ ...torta, children: [{ ...torta.children[0], incluir: false }] }, "2026-12-10")).toBeNull();
    // Data levada para longe: o servidor recusaria (dias de 0 a 365 contados da mais cedo).
    const longe = { ...torta, children: [{ ...torta.children[0], incluir: false }], due: "2027-12-20" };
    expect(problemaDaRevisao(longe, "2026-12-10")).toMatch(/no máximo 365 dias/);
  });
});
