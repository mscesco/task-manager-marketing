/**
 * Reativar devolve a tarefa à coluna aberta padrão do quadro dela, e só depois desarquiva.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { reactivateTask } from "../api";

const coluna = (id: string, semantic: string, is_default_target: boolean) => ({
  id, name: id, color: "var(--status-backlog-dot)", position: 0, semantic,
  notify_deadline: true, is_default_target, is_status_bridge: false,
});

let colunas: ReturnType<typeof coluna>[] = [];

function resposta(corpo: unknown) {
  return {
    ok: true,
    status: 200,
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => corpo,
    text: async () => JSON.stringify(corpo),
  };
}

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      resposta(String(url).includes("/boards/") ? { id: "q", name: "Q", colunas } : {})
    )
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function chamadas(): { url: string; metodo: string; corpo: unknown }[] {
  return vi.mocked(globalThis.fetch).mock.calls.map(([url, init]) => ({
    url: String(url),
    metodo: (init as RequestInit | undefined)?.method ?? "GET",
    corpo: (init as RequestInit | undefined)?.body
      ? JSON.parse(String((init as RequestInit).body))
      : undefined,
  }));
}

describe("reactivateTask", () => {
  it("move para a aberta padrão (não a primeira aberta) e depois desarquiva", async () => {
    colunas = [
      coluna("ideias", "OPEN", false),
      coluna("a-fazer", "OPEN", true),
      coluna("feito", "DONE", true),
    ];
    await reactivateTask({ id: "t-1", board_id: "q-1" });
    const [quadro, patch, desarquivar] = chamadas();
    expect(quadro.url).toContain("/api/v1/boards/q-1");
    expect(patch).toMatchObject({ metodo: "PATCH", corpo: { column_id: "a-fazer" } });
    expect(patch.url).toContain("/api/v1/tasks/t-1");
    expect(desarquivar.url).toContain("/api/v1/tasks/t-1/unarchive");
  });

  it("quadro sem coluna aberta: recusa sem mexer na tarefa", async () => {
    colunas = [coluna("feito", "DONE", true)];
    await expect(reactivateTask({ id: "t-1", board_id: "q-1" })).rejects.toThrow(/coluna aberta/);
    expect(chamadas()).toHaveLength(1);
  });
});
