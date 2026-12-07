// Exportar o painel: PDF pela impressão, planilha pelo servidor.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import ExportMenu from "@/components/ExportMenu";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ExportMenu", () => {
  it("PDF abre a impressão do navegador, depois de fechar o painel", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    render(<ExportMenu onSpreadsheet={async () => {}} tasksHref="/inicio/exportar" />);
    fireEvent.click(screen.getByRole("button", { name: /Exportar/ }));
    fireEvent.click(screen.getByRole("button", { name: /PDF/ }));
    expect(screen.queryByRole("dialog", { name: "Exportar" })).toBeNull();
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
  });

  it("planilha chama o servidor", async () => {
    const onSpreadsheet = vi.fn(async () => {});
    render(<ExportMenu onSpreadsheet={onSpreadsheet} tasksHref="/inicio/exportar" />);
    fireEvent.click(screen.getByRole("button", { name: /Exportar/ }));
    fireEvent.click(screen.getByRole("button", { name: /Planilha/ }));
    await waitFor(() => expect(onSpreadsheet).toHaveBeenCalledTimes(1));
  });

  it("Tarefas… é um link para a tela de exportação, com os filtros", () => {
    render(<ExportMenu onSpreadsheet={async () => {}} tasksHref="/inicio/exportar?time=t1&de=2026-12-01" />);
    fireEvent.click(screen.getByRole("button", { name: /Exportar/ }));
    expect(screen.getByRole("link", { name: /Tarefas/ }).getAttribute("href")).toBe(
      "/inicio/exportar?time=t1&de=2026-12-01"
    );
  });
});
