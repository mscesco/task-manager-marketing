import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import EditorDeModelo from "@/components/EditorDeModelo";
import type { TemplateNode } from "@/lib/api";

vi.mock("@/lib/api", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/api")>();
  return { ...real, listMembers: vi.fn(async () => []), createTaskTemplate: vi.fn(), updateTaskTemplate: vi.fn() };
});
const api = await import("@/lib/api");

const VAZIA: TemplateNode = {
  title: "", description: "", start_offset: null, due_offset: null, assignee_ids: [], links: [], children: [],
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("EditorDeModelo", () => {
  it("cria o modelo com a subtarefa e os prazos em dias", async () => {
    vi.mocked(api.createTaskTemplate).mockImplementation(async (input) => ({
      id: "m1", team_id: input.team_id, name: input.name, tree: input.tree, created_by: "u",
      created_at: "", updated_at: "", can_update: true,
    }));
    const onSalvo = vi.fn();
    render(<EditorDeModelo teamId="raiz" inicial={{ name: "", tree: VAZIA }} onSalvo={onSalvo} onCancelar={vi.fn()} />);

    fireEvent.change(screen.getByLabelText("Nome do modelo"), { target: { value: "Vestibular" } });
    fireEvent.change(screen.getByLabelText("Título da tarefa"), { target: { value: "Post" } });
    fireEvent.change(screen.getByLabelText("Prazo em dias, Tarefa principal"), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Adicionar subtarefa em Tarefa principal" }));
    fireEvent.change(screen.getByLabelText("Título da subtarefa"), { target: { value: "Arte" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar modelo" }));

    await waitFor(() => expect(onSalvo).toHaveBeenCalled());
    expect(api.createTaskTemplate).toHaveBeenCalledWith({
      team_id: "raiz",
      name: "Vestibular",
      tree: {
        ...VAZIA, title: "Post", due_offset: 5,
        children: [{ ...VAZIA, title: "Arte" }],
      },
    });
  });

  it("não salva subtarefa sem título, e diz por quê", () => {
    render(<EditorDeModelo teamId="raiz" inicial={{ name: "M", tree: { ...VAZIA, title: "Post" } }} onSalvo={vi.fn()} onCancelar={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Adicionar subtarefa em Tarefa principal" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar modelo" }));
    expect(screen.getByRole("alert").textContent).toBe("Toda tarefa do modelo precisa de título.");
    expect(api.createTaskTemplate).not.toHaveBeenCalled();
  });
});
