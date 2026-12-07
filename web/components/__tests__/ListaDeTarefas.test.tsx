import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import ListaDeTarefas, { compararTarefas } from "@/components/ListaDeTarefas";
import type { Task } from "@/lib/api";
import type { Coluna } from "@/lib/coluna";

vi.mock("@/lib/api", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/api")>();
  return { ...real, listarFilhas: vi.fn() };
});
const api = await import("@/lib/api");

const coluna = (id: string, name: string, position: number): Coluna => ({
  id, name, position, color: "var(--status-backlog-dot)", semantic: "OPEN",
  notify_deadline: true, is_default_target: position === 0, is_status_bridge: false,
});
const FAZER = coluna("c-fazer", "A fazer", 0);
const FEITO = { ...coluna("c-feito", "Feito", 1), semantic: "DONE" as const };

function task(over: Partial<Task> & { id: string; title: string }): Task {
  return {
    project_id: null, parent_task_id: null, team_id: "t", description: "", status: "BACKLOG",
    priority: "MEDIUM", position: 0, depth: 0, path: over.id, board_id: "b", column_id: FAZER.id,
    can_delete: true, start_date: null, due_date: null, due_time: null, completed_at: null,
    terminal_since: null, created_by: "u", is_archived: false, created_at: "2026-12-01T12:00:00Z",
    updated_at: "2026-12-01T12:00:00Z", assignee_ids: [], ...over,
  };
}

const vazio = new Map<string, string>();
const porId = new Map([FAZER, FEITO].map((c) => [c.id, c]));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("compararTarefas", () => {
  const cedo = task({ id: "a", title: "A", due_date: "2026-12-01" });
  const tarde = task({ id: "b", title: "B", due_date: "2026-12-20" });
  const sem = task({ id: "c", title: "C" });

  it("sem prazo fica por último, nos dois sentidos", () => {
    const ordenar = (desc: boolean) =>
      [sem, tarde, cedo]
        .sort((x, y) => compararTarefas(x, y, "prazo", desc, porId, vazio))
        .map((t) => t.id);
    expect(ordenar(false)).toEqual(["a", "b", "c"]);
    expect(ordenar(true)).toEqual(["b", "a", "c"]);
  });
});

describe("ListaDeTarefas", () => {
  const props = {
    colunas: [FAZER, FEITO],
    members: new Map([["u1", { name: "Ana Souza" }]]),
    projectNames: new Map([["p1", "Vestibular"]]),
    onAbrir: vi.fn(),
  };

  it("agrupa por coluna, e desligar o grupo junta tudo numa tabela só", () => {
    render(
      <ListaDeTarefas
        {...props}
        tarefas={[
          task({ id: "1", title: "Post", project_id: "p1" }),
          task({ id: "2", title: "Relatório", column_id: FEITO.id }),
        ]}
      />,
    );
    expect(screen.getByRole("columnheader", { name: /A fazer/ })).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: /Feito/ })).toBeTruthy();
    expect(screen.getByText("Vestibular")).toBeTruthy();

    fireEvent.click(screen.getByLabelText("Agrupar por coluna"));
    expect(screen.queryByRole("columnheader", { name: /A fazer/ })).toBeNull();
    expect(screen.getAllByRole("row")).toHaveLength(3);
  });

  it("clicar no título abre a tarefa", () => {
    const t = task({ id: "1", title: "Post" });
    render(<ListaDeTarefas {...props} tarefas={[t]} />);
    fireEvent.click(screen.getByRole("button", { name: "Post" }));
    expect(props.onAbrir).toHaveBeenCalledWith(t);
  });

  it("⚠️ clicar em qualquer lugar da linha abre a tarefa, uma vez; a seta das subtarefas não", () => {
    const t = task({ id: "1", title: "Post", project_id: "p1", subtask_total: 1 });
    vi.mocked(api.listarFilhas).mockResolvedValue([]);
    render(<ListaDeTarefas {...props} tarefas={[t]} />);
    fireEvent.click(screen.getByText("Vestibular"));
    expect(props.onAbrir).toHaveBeenCalledTimes(1);
    expect(props.onAbrir).toHaveBeenCalledWith(t);
    fireEvent.click(screen.getByRole("button", { name: "Post" }));
    expect(props.onAbrir).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole("button", { name: "Abrir as subtarefas de Post" }));
    expect(props.onAbrir).toHaveBeenCalledTimes(2);
  });

  it("abre as subtarefas pedindo as filhas da tarefa", async () => {
    vi.mocked(api.listarFilhas).mockResolvedValue([
      task({ id: "f1", title: "Arte do post", parent_task_id: "1", depth: 1 }),
    ]);
    render(<ListaDeTarefas {...props} tarefas={[task({ id: "1", title: "Post", subtask_total: 1 })]} />);
    fireEvent.click(screen.getByRole("button", { name: "Abrir as subtarefas de Post" }));

    await waitFor(() => expect(screen.getByRole("button", { name: "Arte do post" })).toBeTruthy());
    expect(api.listarFilhas).toHaveBeenCalledWith("1");
    expect(screen.getByRole("button", { name: "Fechar as subtarefas de Post" })).toBeTruthy();
  });

  it("tarefa sem subtarefa não ganha o botão de abrir", () => {
    render(<ListaDeTarefas {...props} tarefas={[task({ id: "1", title: "Post" })]} />);
    const linha = screen.getByRole("button", { name: "Post" }).closest("tr")!;
    expect(within(linha).queryByRole("button", { name: /subtarefas/ })).toBeNull();
  });
});
