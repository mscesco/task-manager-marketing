// A tela de Modelos: apagar pede confirmação num diálogo da casa (não o
// `window.confirm` do navegador) e só apaga no "Apagar modelo".

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import ModelosPage from "@/app/modelos/page";
import type { TaskTemplate } from "@/lib/api";
import { ActiveTeamProvider, type ActiveTeamContext } from "@/lib/useActiveTeam";

// O `AppShell` de verdade fornece o time ativo; sem ele a tela espera para sempre.
const CONTEXTO: ActiveTeamContext = {
  active: { kind: "team", teamId: "raiz", fromUrl: true },
  search: "?time=raiz",
  teamName: "Marketing",
  teams: [],
};
vi.mock("@/components/AppShell", () => ({
  default: ({ children }: { children: React.ReactNode }) => (
    <ActiveTeamProvider value={CONTEXTO}>{children}</ActiveTeamProvider>
  ),
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/api")>();
  return { ...real, listTaskTemplates: vi.fn(), deleteTaskTemplate: vi.fn(), listTeamsAll: vi.fn(async () => []) };
});
const api = await import("@/lib/api");

const MODELO: TaskTemplate = {
  id: "m1", team_id: "raiz", name: "Post de vestibular", created_by: "u", created_at: "", updated_at: "",
  can_update: true,
  tree: { title: "Post", description: "", start_offset: null, due_offset: 5, assignee_ids: [], links: [], children: [] },
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("apagar modelo", () => {
  it("⚠️ confirma num diálogo da tela e só apaga no botão de apagar", async () => {
    vi.mocked(api.listTaskTemplates).mockResolvedValue([MODELO]);
    vi.mocked(api.deleteTaskTemplate).mockResolvedValue(undefined);
    const nativo = vi.spyOn(window, "confirm");
    render(<ModelosPage />);

    fireEvent.click(await screen.findByRole("button", { name: "Apagar" }));
    expect(screen.getByRole("heading", { name: "Apagar o modelo “Post de vestibular”?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(api.deleteTaskTemplate).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Apagar" }));
    fireEvent.click(screen.getByRole("button", { name: "Apagar modelo" }));
    await waitFor(() => expect(api.deleteTaskTemplate).toHaveBeenCalledWith("m1"));
    await waitFor(() => expect(screen.queryByText("Post de vestibular")).toBeNull());
    expect(nativo).not.toHaveBeenCalled();
  });
});
