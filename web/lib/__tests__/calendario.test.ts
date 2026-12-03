import { describe, expect, it } from "vitest";
import { itensPorDia, ordenarDoDia, pesoNoDia, type ItemDoCalendario } from "@/lib/calendario";

const item = (id: string, inicio: string | null, fim: string | null): ItemDoCalendario => ({
  id, titulo: id, inicio, fim,
});
const SEMANA = ["2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12"];

describe("itensPorDia", () => {
  it("só com prazo, cai no dia do prazo; sem prazo, vai para Sem data", () => {
    const { porDia, semData } = itensPorDia([item("a", null, "2026-12-08"), item("b", "2026-12-07", null)], SEMANA);
    expect(porDia.get("2026-12-08")!.map((i) => i.id)).toEqual(["a"]);
    expect(semData.map((i) => i.id)).toEqual(["b"]);
  });

  it("com início antes do prazo, ocupa a faixa, cortada pela janela", () => {
    const { porDia } = itensPorDia([item("f", "2026-12-01", "2026-12-08")], SEMANA);
    const dias = SEMANA.filter((d) => porDia.get(d)!.length > 0);
    expect(dias).toEqual(["2026-12-06", "2026-12-07", "2026-12-08"]);
  });

  it("início depois do prazo (dado torto) não vira faixa ao contrário", () => {
    const { porDia } = itensPorDia([item("t", "2026-12-11", "2026-12-08")], SEMANA);
    expect(SEMANA.filter((d) => porDia.get(d)!.length > 0)).toEqual(["2026-12-08"]);
  });

  it("fora da janela não aparece", () => {
    const { porDia, semData } = itensPorDia([item("x", null, "2027-01-20")], SEMANA);
    expect([...porDia.values()].flat()).toEqual([]);
    expect(semData).toEqual([]);
  });
});

describe("ordem do dia", () => {
  it("o que vence vem antes do que começa, e o que só passa por último", () => {
    const passa = { id: "p", titulo: "P", inicio: "2026-12-01", fim: "2026-12-20" };
    const comeca = { id: "c", titulo: "C", inicio: "2026-12-10", fim: "2026-12-12" };
    const vence = { id: "v", titulo: "V", inicio: null, fim: "2026-12-10" };
    expect(ordenarDoDia([passa, comeca, vence], "2026-12-10").map((i) => i.id)).toEqual(["v", "c", "p"]);
    expect(pesoNoDia(passa, "2026-12-10")).toBe(2);
  });
});
