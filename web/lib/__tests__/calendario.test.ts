import { describe, expect, it } from "vitest";
import { itensPorDia, type ItemDoCalendario } from "@/lib/calendario";

const item = (id: string, fim: string | null): ItemDoCalendario => ({ id, titulo: id, fim });
const SEMANA = ["2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12"];

describe("itensPorDia", () => {
  it("cai só no dia do prazo; sem prazo, vai para Sem data", () => {
    const { porDia, semData } = itensPorDia([item("a", "2026-12-08"), item("b", null)], SEMANA);
    expect(SEMANA.filter((d) => porDia.get(d)!.length > 0)).toEqual(["2026-12-08"]);
    expect(semData.map((i) => i.id)).toEqual(["b"]);
  });

  it("fora da janela não aparece", () => {
    const { porDia, semData } = itensPorDia([item("x", "2027-01-20")], SEMANA);
    expect([...porDia.values()].flat()).toEqual([]);
    expect(semData).toEqual([]);
  });
});
