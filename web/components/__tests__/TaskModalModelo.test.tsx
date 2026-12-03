// "Usar modelo" no modal de criar tarefa: a árvore revisada vai no `createTaskFromTemplate`.

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import TaskModal from "@/components/TaskModal";
import type { Member, Task, TaskTemplate } from "@/lib/api";
import { somarDias } from "@/lib/baseViews";
import { agoraNoWorkspace } from "@/lib/prazo";

vi.mock("@/lib/api", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...real,
    createTask: vi.fn(),
    createTaskFromTemplate: vi.fn(),
    listTaskTemplates: vi.fn(),
    listProjects: vi.fn(),
    listMembers: vi.fn(),
    listMembersDoTime: vi.fn(),
    getRootTeamId: vi.fn(),
    colunasDoQuadro: vi.fn(),
  };
});

const api = await import("@/lib/api");

const RAIZ = "team-raiz";
const ANA = "u-ana";
const HOJE = agoraNoWorkspace().data;

const ana: Member = { id: ANA, workspace_id: "ws", name: "Ana", email: "a@x.com", is_active: true, team_ids: [RAIZ] };

function task(over: Partial<Task> = {}): Task {
  // Literal completo, SEM `as` -- fixture com `as` cala o `tsc` sobre campo
  // que não existe.
  return {
    id: "t1",
    title: "Tarefa",
    description: "",
    status: "BACKLOG",
    priority: "MEDIUM",
    start_date: null,
    due_date: null,
    due_time: null,
    project_id: null,
    parent_task_id: null,
    team_id: RAIZ,
    path: "t1",
    depth: 0,
    position: 0,
    completed_at: null,
    terminal_since: null,
    is_archived: false,
    created_by: ANA,
    created_at: "2026-08-01T12:00:00Z",
    updated_at: "2026-08-01T12:00:00Z",
    assignee_ids: [],
    board_id: "board-geral",
    column_id: "col-backlog",
    // O cadeado vem do servidor, em toda resposta.
    can_delete: true,
    ...over,
  };
}

const MODELO: TaskTemplate = {
  id: "m1", team_id: RAIZ, name: "Vestibular", created_by: ANA, created_at: "", updated_at: "", can_update: true,
  tree: {
    title: "Post", description: "Briefing", start_offset: null, due_offset: 5, assignee_ids: [ANA], links: [],
    children: [
      { title: "Arte", description: "", start_offset: 1, due_offset: 2, assignee_ids: [], links: [], children: [] },
      { title: "Legenda", description: "", start_offset: null, due_offset: 3, assignee_ids: [], links: [], children: [] },
    ],
  },
};

function mocks() {
  vi.mocked(api.listMembers).mockResolvedValue([ana]);
  vi.mocked(api.listMembersDoTime).mockResolvedValue([ana]);
  vi.mocked(api.getRootTeamId).mockResolvedValue(RAIZ);
  vi.mocked(api.colunasDoQuadro).mockResolvedValue([]);
  vi.mocked(api.listProjects).mockResolvedValue({ items: [], total: 0, page: 1, size: 100 });
  vi.mocked(api.listTaskTemplates).mockResolvedValue([MODELO]);
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("TaskModal -- usar modelo", () => {
  it("cria a árvore revisada: subtarefa desmarcada fica de fora, datas contam do dia de partida", async () => {
    mocks();
    vi.mocked(api.createTaskFromTemplate).mockResolvedValue(task({ id: "t-nova" }));
    const onSaved = vi.fn();
    render(<TaskModal open newTaskTeam={null} onClose={() => {}} onSaved={onSaved} />);

    fireEvent.change(await screen.findByLabelText("Usar modelo"), { target: { value: "m1" } });
    fireEvent.click(screen.getByLabelText("Criar a subtarefa “Legenda”"));
    fireEvent.change(screen.getByLabelText("Título"), { target: { value: "Post de janeiro" } });
    fireEvent.click(screen.getByText("Criar tarefa"));

    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(api.createTask).not.toHaveBeenCalled();
    expect(api.createTaskFromTemplate).toHaveBeenCalledWith({
      template_id: "m1",
      team_id: RAIZ,
      board_id: null,
      project_id: null,
      base_date: HOJE,
      tree: {
        ...MODELO.tree,
        title: "Post de janeiro",
        children: [MODELO.tree.children[0]],
      },
    });
  });

  it("trocar o dia de partida leva as datas junto", async () => {
    mocks();
    render(<TaskModal open newTaskTeam={null} onClose={() => {}} onSaved={() => {}} />);
    fireEvent.change(await screen.findByLabelText("Usar modelo"), { target: { value: "m1" } });
    fireEvent.change(screen.getByLabelText("Dia de partida"), { target: { value: somarDias(HOJE, 10) } });
    expect((screen.getByLabelText("Prazo, tarefa principal") as HTMLInputElement).value).toBe(somarDias(HOJE, 15));
  });

  it("sem modelos, o seletor nem aparece", async () => {
    mocks();
    vi.mocked(api.listTaskTemplates).mockResolvedValue([]);
    render(<TaskModal open newTaskTeam={null} onClose={() => {}} onSaved={() => {}} />);
    await screen.findByLabelText("Título");
    expect(screen.queryByLabelText("Usar modelo")).toBeNull();
  });
});
