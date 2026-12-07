import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import CalendarioDeTarefas, { recusaDoPrazo } from "@/components/CalendarioDeTarefas";
import type { Task } from "@/lib/api";
import type { Coluna } from "@/lib/coluna";
import { somarDias } from "@/lib/baseViews";
import { agoraNoWorkspace } from "@/lib/prazo";

vi.mock("@/lib/api", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/api")>();
  return { ...real, updateTask: vi.fn(), listarDescendentes: vi.fn() };
});
const avisar = vi.fn();
vi.mock("@/components/Toasts", () => ({ useAvisar: () => avisar }));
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

/** Solta o chip da tarefa na célula do dia `dia` (o jsdom não tem DataTransfer). */
function soltar(id: string, dia: string) {
  const celula = document.querySelector(`td[data-dia="${dia}"]`)!;
  fireEvent.drop(celula, { dataTransfer: { getData: () => id } });
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("recusaDoPrazo", () => {
  it("prazo antes do início é recusado com o motivo", () => {
    expect(recusaDoPrazo({ start_date: "2026-12-10" }, "2026-12-09")).toMatch(/antes do início \(10\/12\/2026\)/);
    expect(recusaDoPrazo({ start_date: "2026-12-10" }, "2026-12-10")).toBeNull();
    expect(recusaDoPrazo({ start_date: null }, "2026-01-01")).toBeNull();
  });
});

describe("CalendarioDeTarefas", () => {
  it("mostra a tarefa no dia do prazo e a sem prazo em Sem data", () => {
    render(
      <CalendarioDeTarefas
        tarefas={[task({ id: "1", title: "Post", due_date: HOJE }), task({ id: "2", title: "Ideia" })]}
        colunas={[COL]}
        onAbrir={vi.fn()}
        onAtualizada={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "Post" }).closest("td")).toBeTruthy();
    expect(screen.getByRole("complementary", { name: "Sem data" }).textContent).toContain("Ideia");
  });

  it("soltar em outro dia grava o prazo novo", async () => {
    const t = task({ id: "1", title: "Post", due_date: HOJE, subtask_total: 2 });
    // A resposta do PATCH não traz os contadores da listagem.
    vi.mocked(api.updateTask).mockImplementation(async (_id, input) => {
      const { subtask_total: _fora, ...resto } = t;
      return { ...resto, due_date: input.due_date ?? null };
    });
    const onAtualizada = vi.fn();
    render(<CalendarioDeTarefas tarefas={[t]} colunas={[COL]} onAbrir={vi.fn()} onAtualizada={onAtualizada} />);
    // Um dos vizinhos de hoje sempre está na janela do mês.
    const destino = [somarDias(HOJE, 1), somarDias(HOJE, -1)].find((d) =>
      document.querySelector(`td[data-dia="${d}"]`),
    )!;

    soltar("1", destino);
    await waitFor(() => expect(api.updateTask).toHaveBeenCalledWith("1", { due_date: destino }));
    // Os contadores da listagem continuam.
    expect(onAtualizada).toHaveBeenCalledWith(expect.objectContaining({ due_date: destino, subtask_total: 2 }));
  });

  it("soltar antes do início avisa e não grava", () => {
    // Hoje está sempre na janela; o início fica amanhã.
    const t = task({ id: "1", title: "Post", start_date: somarDias(HOJE, 1), due_date: somarDias(HOJE, 2) });
    render(<CalendarioDeTarefas tarefas={[t]} colunas={[COL]} onAbrir={vi.fn()} onAtualizada={vi.fn()} />);
    soltar("1", HOJE);
    expect(avisar).toHaveBeenCalledWith(expect.stringMatching(/antes do início/));
    expect(api.updateTask).not.toHaveBeenCalled();
  });

  it("Mostrar subtarefas busca as filhas e mostra o caminho", async () => {
    vi.mocked(api.listarDescendentes).mockResolvedValue([
      task({ id: "f", title: "Arte", parent_task_id: "1", depth: 1, due_date: HOJE }),
    ]);
    render(
      <CalendarioDeTarefas
        tarefas={[task({ id: "1", title: "Campanha", subtask_total: 1 })]}
        colunas={[COL]}
        onAbrir={vi.fn()}
        onAtualizada={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Mostrar subtarefas" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Campanha › Arte" })).toBeTruthy());
    // ⚠️ O texto diz o estado: com as subtarefas à vista, o botão é para ocultar.
    expect(screen.queryByRole("button", { name: "Mostrar subtarefas" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Ocultar subtarefas" }));
    expect(screen.queryByRole("button", { name: "Campanha › Arte" })).toBeNull();
  });
});

describe("CalendarioDeTarefas -- dia cheio e semana", () => {
  const cinco = ["A", "B", "C", "D", "E"].map((t, i) => task({ id: String(i), title: `Post ${t}`, due_date: HOJE }));

  it("no mês, 3 cartões por dia e o resto em +N mais", () => {
    render(<CalendarioDeTarefas tarefas={cinco} colunas={[COL]} onAbrir={vi.fn()} onAtualizada={vi.fn()} />);
    const celula = document.querySelector(`td[data-dia="${HOJE}"]`)!;
    expect(celula.querySelectorAll("li")).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: "Mais 2 tarefas" }));
    expect(screen.getByRole("dialog").querySelectorAll("li")).toHaveLength(5);
    // Abrir uma tarefa da lista fecha a lista (o detalhe abre por cima).
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Post E" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("na semana, todos os cartões do dia aparecem", () => {
    render(<CalendarioDeTarefas tarefas={cinco} colunas={[COL]} onAbrir={vi.fn()} onAtualizada={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Semana" }));
    expect(document.querySelectorAll("tbody tr")).toHaveLength(1);
    expect(document.querySelector(`td[data-dia="${HOJE}"]`)!.querySelectorAll("li")).toHaveLength(5);
    expect(screen.queryByRole("button", { name: /^Mais \d/ })).toBeNull();
  });
});

describe("CalendarioDeTarefas -- prévia", () => {
  it("parar o mouse mostra a prévia; sair esconde", () => {
    vi.useFakeTimers();
    try {
      const t = task({ id: "1", title: "Campanha", due_date: HOJE, subtask_total: 4, subtask_done: 1 });
      render(<CalendarioDeTarefas tarefas={[t]} colunas={[COL]} onAbrir={vi.fn()} onAtualizada={vi.fn()} />);
      const cartao = screen.getByRole("button", { name: "Campanha" }).closest("li")!;
      // ⚠️ Sem `title`: a dica preta do navegador aparecia por cima da prévia.
      expect(cartao.hasAttribute("title")).toBe(false);
      fireEvent.pointerEnter(cartao, { pointerType: "mouse" });
      expect(screen.queryByRole("tooltip")).toBeNull();
      act(() => vi.advanceTimersByTime(450));
      const balao = screen.getByRole("tooltip");
      expect(balao.textContent).toContain("1 de 4 subtarefas");
      expect(balao.textContent).toContain("A fazer");
      fireEvent.pointerLeave(cartao);
      expect(screen.queryByRole("tooltip")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
