import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import CronogramaDeTarefas from "@/components/CronogramaDeTarefas";
import type { Task } from "@/lib/api";
import type { Coluna } from "@/lib/coluna";
import { inicioDaSemana, somarDias } from "@/lib/baseViews";
import { dataParaTela } from "@/lib/baseTable";
import { agoraNoWorkspace } from "@/lib/prazo";

vi.mock("@/lib/api", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/api")>();
  return { ...real, updateTask: vi.fn(), listarDescendentes: vi.fn() };
});
const avisar = vi.fn();
vi.mock("@/components/Toasts", () => ({ useAvisar: () => avisar }));
let faixa = "computador";
vi.mock("@/lib/useFaixaDeTela", () => ({ useFaixaDeTela: () => faixa }));
const api = await import("@/lib/api");

const HOJE = agoraNoWorkspace().data;
const COL: Coluna = {
  id: "c1", name: "A fazer", color: "var(--status-backlog-dot)", position: 0, semantic: "OPEN",
  notify_deadline: true, is_default_target: true, is_status_bridge: false,
};

function task(over: Partial<Task> & { id: string; title: string }): Task {
  return {
    project_id: null, parent_task_id: null, team_id: "t", description: "", status: "BACKLOG",
    priority: "MEDIUM", position: 0, depth: 0, path: over.id, board_id: "b", column_id: COL.id,
    can_delete: true, start_date: null, due_date: null, due_time: null, completed_at: null,
    terminal_since: null, created_by: "u", is_archived: false, created_at: "2026-12-01T12:00:00Z",
    updated_at: "2026-12-01T12:00:00Z", assignee_ids: [], ...over,
  };
}

const montar = (tarefas: Task[]) =>
  render(<CronogramaDeTarefas tarefas={tarefas} colunas={[COL]} onAbrir={vi.fn()} onAtualizada={vi.fn()} />);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  faixa = "computador";
});

describe("CronogramaDeTarefas", () => {
  it("barra do início ao prazo, marco só com prazo, e Sem data à parte", () => {
    montar([
      task({ id: "1", title: "Campanha", start_date: HOJE, due_date: somarDias(HOJE, 3) }),
      task({ id: "2", title: "Entrega", due_date: HOJE }),
      task({ id: "3", title: "Ideia" }),
    ]);
    expect(
      screen.getByRole("button", { name: `Campanha, de ${dataParaTela(HOJE)} a ${dataParaTela(somarDias(HOJE, 3))}` }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: `Entrega, ${dataParaTela(HOJE)}` })).toBeTruthy();
    expect(screen.getByRole("complementary", { name: "Sem data" }).textContent).toContain("Ideia");
  });

  it("arrastar a barra dois dias move início e prazo juntos", async () => {
    const t = task({ id: "1", title: "Campanha", start_date: HOJE, due_date: somarDias(HOJE, 3) });
    vi.mocked(api.updateTask).mockImplementation(async (_id, input) => ({ ...t, ...input }) as Task);
    montar([t]);
    const barra = screen.getByRole("button", { name: /^Campanha, de/ });

    // Zoom de semanas: 40 px por dia.
    fireEvent.pointerDown(barra, { button: 0, clientX: 100 });
    fireEvent.pointerMove(barra, { clientX: 181 });
    fireEvent.pointerUp(barra, { clientX: 181 });

    await waitFor(() =>
      expect(api.updateTask).toHaveBeenCalledWith("1", {
        start_date: somarDias(HOJE, 2),
        due_date: somarDias(HOJE, 5),
      }),
    );
  });

  it("clicar sem arrastar abre a tarefa", () => {
    const onAbrir = vi.fn();
    const t = task({ id: "1", title: "Campanha", due_date: HOJE });
    render(<CronogramaDeTarefas tarefas={[t]} colunas={[COL]} onAbrir={onAbrir} onAtualizada={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /^Campanha, / }));
    expect(onAbrir).toHaveBeenCalledWith(t);
    expect(api.updateTask).not.toHaveBeenCalled();
  });

  it("rolar de lado anda a janela dia a dia; rolar para baixo não", () => {
    const { container } = montar([]);
    const inicial = somarDias(inicioDaSemana(HOJE), -7);
    const area = container.querySelector(".overflow-x-clip")!;
    expect(screen.getByText(new RegExp(`^${dataParaTela(inicial)} –`))).toBeTruthy();
    // ~36 px por dia: 108 px de lado = 3 dias.
    fireEvent.wheel(area, { deltaX: 108, deltaY: 0 });
    expect(screen.getByText(new RegExp(`^${dataParaTela(somarDias(inicial, 3))} –`))).toBeTruthy();
    fireEvent.wheel(area, { deltaX: 0, deltaY: 300 });
    expect(screen.getByText(new RegExp(`^${dataParaTela(somarDias(inicial, 3))} –`))).toBeTruthy();
    // Firefox com roda de mouse manda linhas (deltaMode 1), ~3 por passo: um passo ≈ 1 dia.
    fireEvent.wheel(area, { deltaY: 3, deltaMode: 1, shiftKey: true });
    expect(screen.getByText(new RegExp(`^${dataParaTela(somarDias(inicial, 4))} –`))).toBeTruthy();
  });

  it("no celular pede uma tela maior", () => {
    faixa = "celular";
    montar([task({ id: "1", title: "Campanha", due_date: HOJE })]);
    expect(screen.getByText("Abra no computador")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Campanha/ })).toBeNull();
  });
});

describe("CronogramaDeTarefas -- agrupar", () => {
  it("agrupar por coluna mostra a faixa do grupo, que recolhe e é lembrada", () => {
    const t = task({ id: "1", title: "Campanha", due_date: HOJE });
    const { unmount } = render(
      <CronogramaDeTarefas tarefas={[t]} colunas={[COL]} onAbrir={vi.fn()} onAtualizada={vi.fn()} chave="x" />,
    );
    fireEvent.change(screen.getByLabelText("Agrupar por"), { target: { value: "coluna" } });
    const grupo = screen.getByRole("button", { name: /A fazer/ });
    expect(grupo.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(grupo);
    expect(screen.queryByRole("button", { name: /^Campanha, / })).toBeNull();
    unmount();
    render(<CronogramaDeTarefas tarefas={[t]} colunas={[COL]} onAbrir={vi.fn()} onAtualizada={vi.fn()} chave="x" />);
    expect((screen.getByLabelText("Agrupar por") as HTMLSelectElement).value).toBe("coluna");
    expect(screen.getByRole("button", { name: /A fazer/ }).getAttribute("aria-expanded")).toBe("false");
    localStorage.clear();
  });
});
