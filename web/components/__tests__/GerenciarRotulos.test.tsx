/**
 * O gerenciador de categorias e tags: renomear, trocar a cor e apagar,
 * e o que ele manda para a API em cada gesto.
 */

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import GerenciarRotulos from "@/components/GerenciarRotulos";
import type { ProjectLabel, ProjectStatusOption } from "@/lib/api";

vi.mock("@/lib/api", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...real,
    listProjectLabels: vi.fn(),
    updateProjectLabel: vi.fn(),
    deleteProjectLabel: vi.fn(),
    listProjectStatuses: vi.fn(),
    createProjectStatus: vi.fn(),
    updateProjectStatus: vi.fn(),
    deleteProjectStatus: vi.fn(),
  };
});

const api = await import("@/lib/api");

const EVENTOS: ProjectLabel = { id: "c1", team_id: "mkt", name: "Eventos", color: "blue" };
const FEIRA: ProjectLabel = { id: "t1", team_id: "mkt", name: "Feira", color: "gray" };

const status = (id: string, name: string, position: number): ProjectStatusOption => ({
  id, team_id: "mkt", name, color: "gray", semantic: "IN_PROGRESS", position, is_default_target: false,
});
const ATIVO = status("s1", "Ativo", 0);
const REVISAO = status("s2", "Revisão", 1);

function montar(usos = new Map<string, number>()) {
  vi.mocked(api.listProjectLabels).mockImplementation(async (kind) =>
    kind === "categories" ? [EVENTOS] : [FEIRA],
  );
  vi.mocked(api.listProjectStatuses).mockResolvedValue([ATIVO, REVISAO]);
  const props = { teamId: "seo", usos, onMudou: vi.fn(), onFechar: vi.fn() };
  render(<GerenciarRotulos {...props} />);
  return props;
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("GerenciarRotulos", () => {
  it("renomeia ao apertar Enter e avisa que mudou", async () => {
    vi.mocked(api.updateProjectLabel).mockResolvedValue({ ...EVENTOS, name: "Eventos 2027" });
    const props = montar();
    const campo = await screen.findByRole("textbox", { name: "Nome da categoria Eventos" });
    fireEvent.change(campo, { target: { value: "  Eventos 2027 " } });
    fireEvent.keyDown(campo, { key: "Enter" });

    await waitFor(() =>
      expect(api.updateProjectLabel).toHaveBeenCalledWith("categories", "c1", { name: "Eventos 2027" }),
    );
    expect(props.onMudou).toHaveBeenCalled();
  });

  it("Esc desfaz a digitação sem fechar o diálogo", async () => {
    const props = montar();
    const campo = await screen.findByRole("textbox", { name: "Nome da tag Feira" });
    fireEvent.change(campo, { target: { value: "Outra" } });
    fireEvent.keyDown(campo, { key: "Escape" });

    expect((campo as HTMLInputElement).value).toBe("Feira");
    expect(props.onFechar).not.toHaveBeenCalled();
    expect(api.updateProjectLabel).not.toHaveBeenCalled();
  });

  it("troca a cor", async () => {
    vi.mocked(api.updateProjectLabel).mockResolvedValue({ ...FEIRA, color: "red" });
    montar();
    fireEvent.change(await screen.findByRole("combobox", { name: "Cor da tag Feira" }), {
      target: { value: "red" },
    });
    await waitFor(() =>
      expect(api.updateProjectLabel).toHaveBeenCalledWith("tags", "t1", { color: "red" }),
    );
  });

  it("apagar pergunta antes, dizendo quantos projetos ficam sem a categoria", async () => {
    vi.mocked(api.deleteProjectLabel).mockResolvedValue(undefined);
    montar(new Map([["c1", 3]]));
    fireEvent.click(await screen.findByRole("button", { name: "Apagar a categoria Eventos" }));

    const caixa = await screen.findByRole("dialog", { name: "Apagar a categoria “Eventos”?" });
    expect(caixa.textContent).toContain("3 projetos ficam sem categoria");
    fireEvent.click(within(caixa).getByRole("button", { name: "Apagar categoria" }));
    await waitFor(() => expect(api.deleteProjectLabel).toHaveBeenCalledWith("categories", "c1"));
    await waitFor(() =>
      expect(screen.queryByRole("textbox", { name: "Nome da categoria Eventos" })).toBeNull(),
    );
  });

  it("recusar a confirmação não apaga", async () => {
    montar();
    fireEvent.click(await screen.findByRole("button", { name: "Apagar a tag Feira" }));
    const caixa = await screen.findByRole("dialog", { name: "Apagar a tag “Feira”?" });
    fireEvent.click(within(caixa).getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Apagar a tag “Feira”?" })).toBeNull());
    expect(api.deleteProjectLabel).not.toHaveBeenCalled();
  });
});

describe("GerenciarRotulos -- status", () => {
  it("cria um status com o tipo escolhido", async () => {
    vi.mocked(api.createProjectStatus).mockResolvedValue(status("s3", "Entregue", 2));
    montar();
    fireEvent.change(await screen.findByRole("textbox", { name: "Nome do novo status" }), {
      target: { value: " Entregue " },
    });
    fireEvent.change(screen.getByRole("combobox", { name: "Tipo do novo status" }), {
      target: { value: "DONE" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Criar" }));

    await waitFor(() =>
      expect(api.createProjectStatus).toHaveBeenCalledWith({
        team_id: "seo", name: "Entregue", color: "gray", semantic: "DONE",
      }),
    );
  });

  it("status em uso pergunta para onde vão os projetos antes de apagar", async () => {
    vi.mocked(api.deleteProjectStatus).mockResolvedValue();
    montar(new Map([["s2", 3]]));
    fireEvent.click(await screen.findByRole("button", { name: "Apagar o status Revisão" }));

    expect(api.deleteProjectStatus).not.toHaveBeenCalled();
    expect(screen.getByLabelText("3 projetos vão para")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Apagar" }));

    await waitFor(() => expect(api.deleteProjectStatus).toHaveBeenCalledWith("s2", "s1"));
  });

  it("subir troca a posição pelo servidor", async () => {
    vi.mocked(api.updateProjectStatus).mockResolvedValue({ ...REVISAO, position: 0 });
    montar();
    fireEvent.click(await screen.findByRole("button", { name: "Subir o status Revisão" }));
    await waitFor(() => expect(api.updateProjectStatus).toHaveBeenCalledWith("s2", { position: 0 }));
    expect(screen.getByRole("button", { name: "Subir o status Ativo" })).toHaveProperty("disabled", true);
  });
});
