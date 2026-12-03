import { describe, expect, it } from "vitest";
import { agrupar, aplicarArraste, barraNaJanela, diasEntre, extensao, fimDeSemana, janelaQueCabe } from "@/lib/cronograma";

const t = (start_date: string | null, due_date: string | null) => ({ start_date, due_date });

describe("diasEntre", () => {
  it("atravessa mês e ano", () => {
    expect(diasEntre("2026-12-30", "2027-01-02")).toBe(3);
    expect(diasEntre("2026-03-01", "2026-02-27")).toBe(-2);
  });
});

describe("extensao", () => {
  it("só prazo, ou só início, é marco de um dia", () => {
    expect(extensao(t(null, "2026-12-10"))).toEqual({ de: "2026-12-10", ate: "2026-12-10", marco: true });
    expect(extensao(t("2026-12-10", null))).toEqual({ de: "2026-12-10", ate: "2026-12-10", marco: true });
    expect(extensao(t(null, null))).toBeNull();
  });
  it("início depois do prazo vira marco no prazo", () => {
    expect(extensao(t("2026-12-12", "2026-12-10"))).toEqual({ de: "2026-12-10", ate: "2026-12-10", marco: true });
  });
});

describe("barraNaJanela", () => {
  it("recorta nas bordas e diz que continua", () => {
    expect(barraNaJanela(t("2026-11-28", "2026-12-03"), "2026-12-01", 7)).toEqual({
      primeira: 0, ultima: 2, corteEsq: true, corteDir: false, marco: false,
    });
    expect(barraNaJanela(t("2026-12-05", "2026-12-20"), "2026-12-01", 7)).toEqual({
      primeira: 4, ultima: 6, corteEsq: false, corteDir: true, marco: false,
    });
  });
  it("fora da janela não desenha", () => {
    expect(barraNaJanela(t("2026-11-01", "2026-11-05"), "2026-12-01", 7)).toBeNull();
    expect(barraNaJanela(t("2026-12-08", "2026-12-09"), "2026-12-01", 7)).toBeNull();
  });
});

describe("aplicarArraste", () => {
  it("mover leva as duas datas, e só as que existem", () => {
    expect(aplicarArraste(t("2026-12-01", "2026-12-03"), "mover", 2)).toEqual({
      start_date: "2026-12-03", due_date: "2026-12-05",
    });
    expect(aplicarArraste(t(null, "2026-12-03"), "mover", -1)).toEqual({ start_date: null, due_date: "2026-12-02" });
  });
  it("puxar uma ponta muda só ela, e não deixa cruzar a outra", () => {
    expect(aplicarArraste(t("2026-12-01", "2026-12-03"), "fim", 4)).toEqual({
      start_date: "2026-12-01", due_date: "2026-12-07",
    });
    expect(aplicarArraste(t("2026-12-01", "2026-12-03"), "fim", -3)).toEqual({
      erro: "O prazo não pode ficar antes do início (01/12/2026).",
    });
    expect(aplicarArraste(t("2026-12-01", "2026-12-03"), "inicio", 3)).toEqual({
      erro: "O início não pode passar do prazo (03/12/2026).",
    });
  });
});

describe("janelaQueCabe", () => {
  it("enche a largura exatamente e respeita o mínimo", () => {
    expect(janelaQueCabe(1440, "semana")).toEqual({ dias: 40, w: 36 });
    // Estreita: fica nas 4 semanas e os dias encolhem, sem passar da largura.
    const estreita = janelaQueCabe(560, "semana");
    expect([estreita.dias, estreita.dias * estreita.w]).toEqual([28, 560]);
    expect(janelaQueCabe(1200, "mes").dias).toBe(100);
  });
  it("sábado e domingo", () => {
    expect([fimDeSemana("2026-12-05"), fimDeSemana("2026-12-06"), fimDeSemana("2026-12-07")]).toEqual([true, true, false]);
  });
});

describe("agrupar", () => {
  const tarefas = [
    { id: "1", column_id: "c2", assignee_ids: ["ana", "bia"], project_id: "p1" },
    { id: "2", column_id: "c1", assignee_ids: [], project_id: null },
    { id: "3", column_id: "c1", assignee_ids: ["bia"], project_id: "p1" },
  ];
  const nomes = {
    colunas: [{ id: "c1", name: "A fazer" }, { id: "c2", name: "Fazendo" }, { id: "c3", name: "Feito" }],
    pessoas: new Map([["ana", "Ana"], ["bia", "Bia"]]),
    projetos: new Map([["p1", "Vestibular"]]),
  };
  const resumo = (gs: { titulo: string | null; tarefas: { id: string }[] }[]) => gs.map((g) => [g.titulo, g.tarefas.map((t) => t.id)]);

  it("por coluna, na ordem das colunas e sem grupo vazio", () => {
    expect(resumo(agrupar(tarefas, "coluna", nomes))).toEqual([["A fazer", ["2", "3"]], ["Fazendo", ["1"]]]);
  });
  it("por responsável, a tarefa repete em cada um; sem responsável por último", () => {
    expect(resumo(agrupar(tarefas, "responsavel", nomes))).toEqual([
      ["Ana", ["1"]], ["Bia", ["1", "3"]], ["Sem responsável", ["2"]],
    ]);
  });
  it("por projeto, sem projeto por último; nenhum = um grupo sem título", () => {
    expect(resumo(agrupar(tarefas, "projeto", nomes))).toEqual([["Vestibular", ["1", "3"]], ["Sem projeto", ["2"]]]);
    expect(resumo(agrupar(tarefas, "nenhum", nomes))).toEqual([[null, ["1", "2", "3"]]]);
  });
});
