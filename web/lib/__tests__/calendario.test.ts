import { describe, expect, it } from "vitest";
import { itensPorDia, pontaDaFaixa, type ItemDoCalendario } from "@/lib/calendario";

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

describe("pontaDaFaixa", () => {
  const faixa = item("f", "2026-12-07", "2026-12-09");
  it("arredonda só as pontas", () => {
    expect(pontaDaFaixa(faixa, "2026-12-07")).toBe("inicio");
    expect(pontaDaFaixa(faixa, "2026-12-08")).toBe("meio");
    expect(pontaDaFaixa(faixa, "2026-12-09")).toBe("fim");
    expect(pontaDaFaixa(item("u", null, "2026-12-09"), "2026-12-09")).toBe("unico");
  });
});
