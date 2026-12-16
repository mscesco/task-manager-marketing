// Fechar o modal de criar tarefa: com algo digitado, pergunta antes de descartar.
//
// O Esc é escutado na `window` por um efeito montado ao abrir. Ele tem de ver o
// formulário de AGORA: com o `fechar` da abertura, achava tudo vazio e jogava
// fora o que foi digitado sem perguntar.

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import TaskModal from "@/components/TaskModal";

vi.mock("@/lib/api", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...real,
    listProjects: vi.fn(),
    listMembers: vi.fn(),
    listMembersDoTime: vi.fn(),
    getRootTeamId: vi.fn(),
    colunasDoQuadro: vi.fn(),
  };
});

const api = await import("@/lib/api");

function montar() {
  vi.mocked(api.listMembers).mockResolvedValue([]);
  vi.mocked(api.listMembersDoTime).mockResolvedValue([]);
  vi.mocked(api.getRootTeamId).mockResolvedValue("team-raiz");
  vi.mocked(api.colunasDoQuadro).mockResolvedValue([]);
  vi.mocked(api.listProjects).mockResolvedValue({ items: [], total: 0, page: 1, size: 100 });
  const onClose = vi.fn();
  render(<TaskModal open newTaskTeam={null} onClose={onClose} onSaved={() => {}} />);
  return onClose;
}

async function digitarTitulo() {
  fireEvent.change(await screen.findByLabelText("Título"), { target: { value: "Rascunho" } });
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("TaskModal -- fechar com algo digitado", () => {
  it("⚠️ o Esc pergunta antes de descartar, e Cancelar mantém o modal", async () => {
    const onClose = montar();
    await digitarTitulo();
    fireEvent.keyDown(window, { key: "Escape" });

    const caixa = await screen.findByRole("dialog", { name: "Descartar a tarefa que você estava criando?" });
    fireEvent.click(within(caixa).getByRole("button", { name: "Cancelar" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: /Descartar a tarefa/ })).toBeNull()
    );
    expect(onClose).not.toHaveBeenCalled();
    expect((screen.getByLabelText("Título") as HTMLInputElement).value).toBe("Rascunho");
  });

  it("Descartar fecha", async () => {
    const onClose = montar();
    await digitarTitulo();
    fireEvent.keyDown(window, { key: "Escape" });
    const caixa = await screen.findByRole("dialog", { name: /Descartar a tarefa/ });
    fireEvent.click(within(caixa).getByRole("button", { name: "Descartar" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("vazio, o Esc fecha sem perguntar", async () => {
    const onClose = montar();
    await screen.findByLabelText("Título");
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("dialog", { name: /Descartar a tarefa/ })).toBeNull();
  });
});
