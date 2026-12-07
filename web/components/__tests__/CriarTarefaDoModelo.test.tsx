import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import CriarTarefaDoModelo from "@/components/CriarTarefaDoModelo";
import type { TaskTemplate } from "@/lib/api";
import { agoraNoWorkspace } from "@/lib/prazo";

vi.mock("@/lib/api", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/api")>();
  return { ...real, getTaskTemplate: vi.fn(), listMembers: vi.fn(async () => []), listMembersDoTime: vi.fn(), criarTarefaDaSolicitacao: vi.fn() };
});
const api = await import("@/lib/api");

const MODELO: TaskTemplate = {
  id: "m1", team_id: "raiz", name: "Arte", created_by: "u", created_at: "", updated_at: "", can_update: true,
  tree: {
    title: "Arte", description: "Checklist", start_offset: null, due_offset: 4, assignee_ids: [], links: [],
    children: [
      { title: "Rascunho", description: "", start_offset: null, due_offset: 1, assignee_ids: [], links: [], children: [] },
      { title: "Impressão", description: "", start_offset: null, due_offset: 3, assignee_ids: [], links: [], children: [] },
    ],
  },
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("CriarTarefaDoModelo", () => {
  it("mostra o título do pedido e cria só as subtarefas marcadas", async () => {
    vi.mocked(api.getTaskTemplate).mockResolvedValue(MODELO);
    vi.mocked(api.criarTarefaDaSolicitacao).mockResolvedValue({ task_id: "t1", task_title: "x" });
    const onCriada = vi.fn();
    render(
      <CriarTarefaDoModelo solicitacaoId="s1" titulo="[Arte] Banner" templateId="m1" timeId={null} onCriada={onCriada} onFechar={vi.fn()} />,
    );
    const titulo = (await screen.findByLabelText("Título")) as HTMLInputElement;
    expect(titulo.value).toBe("[Arte] Banner");
    expect(titulo.readOnly).toBe(true);

    fireEvent.click(screen.getByLabelText("Criar a subtarefa “Impressão”"));
    fireEvent.click(screen.getByRole("button", { name: "Criar tarefa" }));

    await waitFor(() => expect(onCriada).toHaveBeenCalledWith("t1"));
    expect(api.criarTarefaDaSolicitacao).toHaveBeenCalledWith("s1", null, {
      base_date: agoraNoWorkspace().data,
      tree: { ...MODELO.tree, children: [MODELO.tree.children[0]] },
    });
  });

  it("⚠️ responsável padrão que não enxerga o time do formulário sai calado", async () => {
    // Formulário de subtime: o servidor recusaria a árvore com quem não vê o time.
    const comPessoas: TaskTemplate = {
      ...MODELO,
      tree: { ...MODELO.tree, children: [{ ...MODELO.tree.children[0], assignee_ids: ["dentro", "fora"] }] },
    };
    vi.mocked(api.getTaskTemplate).mockResolvedValue(comPessoas);
    vi.mocked(api.listMembersDoTime).mockResolvedValue([{ id: "dentro", name: "Ana" } as never]);
    vi.mocked(api.criarTarefaDaSolicitacao).mockResolvedValue({ task_id: "t1", task_title: "x" });
    const onCriada = vi.fn();
    render(
      <CriarTarefaDoModelo solicitacaoId="s1" titulo="[Arte] Banner" templateId="m1" timeId="sub" onCriada={onCriada} onFechar={vi.fn()} />,
    );
    await screen.findByLabelText("Título");
    fireEvent.click(screen.getByRole("button", { name: "Criar tarefa" }));
    await waitFor(() => expect(onCriada).toHaveBeenCalledWith("t1"));
    expect(api.listMembersDoTime).toHaveBeenCalledWith("sub");
    const enviado = vi.mocked(api.criarTarefaDaSolicitacao).mock.calls[0][2]!;
    expect(enviado.tree.children[0].assignee_ids).toEqual(["dentro"]);
  });
});
