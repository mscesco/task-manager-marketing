/**
 * O corpo que sai ao soltar a tarefa da solicitação.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { unlinkSolicitationTask } from "../api";

function corpoEnviado(): Record<string, unknown> {
  const chamada = vi.mocked(globalThis.fetch).mock.calls[0];
  const init = chamada[1] as RequestInit;
  return JSON.parse(String(init.body));
}

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => ({}),
      text: async () => "{}",
    }))
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("unlinkSolicitationTask: o corpo inteiro", () => {
  it("só `created: false`, sem texto livre", async () => {
    await unlinkSolicitationTask("s-1");
    expect(corpoEnviado()).toEqual({ created: false });
  });
});
