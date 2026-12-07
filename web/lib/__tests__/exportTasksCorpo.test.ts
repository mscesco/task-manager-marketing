/**
 * A URL que sai na exportação de tarefas (Spec 070): parâmetro montado campo a
 * campo, e o servidor descarta em silêncio o que não conhece.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { exportTasks } from "../api";
import { DEFAULT_CHOICES, readChoices } from "../exportarTarefas";

function urlEnviada(): { path: string; params: Record<string, string[]> } {
  const url = new URL(String(vi.mocked(globalThis.fetch).mock.calls[0][0]), "http://x");
  const params: Record<string, string[]> = {};
  url.searchParams.forEach((v, k) => (params[k] ??= []).push(v));
  return { path: url.pathname, params };
}

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: new Headers({ "Content-Disposition": 'attachment; filename="t.csv"' }),
      blob: async () => new Blob(["x"]),
    }))
  );
  URL.createObjectURL = vi.fn(() => "blob:x");
  URL.revokeObjectURL = vi.fn();
  // O download e um clique num <a>: no jsdom viraria "navigation" no console.
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

const period = { start: "2026-12-01", end: "2026-12-07" };

describe("exportação de tarefas: a URL inteira", () => {
  it("por período leva datas, campo de data, concluídas, campos e o endereço da tela", async () => {
    await exportTasks(
      { teamId: "t1", assigneeId: "p1", period },
      {
        scope: "period",
        dateField: "created",
        subtasks: false,
        done: false,
        fields: ["id", "link"],
        comments: "all",
        format: "csv",
      }
    );
    expect(urlEnviada()).toEqual({
      path: "/api/v1/dashboard/export/tasks",
      params: {
        under_team_id: ["t1"],
        assignee_id: ["p1"],
        scope: ["period"],
        start: ["2026-12-01"],
        end: ["2026-12-07"],
        date_field: ["created"],
        done: ["false"],
        subtasks: ["false"],
        fields: ["id", "link"],
        comments: ["all"],
        format: ["csv"],
        origin: [window.location.origin],
      },
    });
  });

  it("todas em aberto ignora o período e, sem link, não manda o endereço", async () => {
    await exportTasks(
      { teamId: null, assigneeId: null, period },
      { ...DEFAULT_CHOICES, fields: ["title"] }
    );
    expect(urlEnviada().params).toEqual({
      scope: ["open"],
      subtasks: ["true"],
      fields: ["title"],
      comments: ["last"],
      format: ["xlsx"],
    });
  });
});

describe("escolhas guardadas", () => {
  it("valor corrompido ou campo desconhecido cai no padrão", () => {
    localStorage.setItem("tm_export_tasks", "{nao e json");
    expect(readChoices()).toEqual(DEFAULT_CHOICES);
    localStorage.setItem(
      "tm_export_tasks",
      JSON.stringify({ scope: "x", fields: ["senha", "title"], format: "csv" })
    );
    expect(readChoices()).toEqual({ ...DEFAULT_CHOICES, fields: ["title"], format: "csv" });
  });
});
