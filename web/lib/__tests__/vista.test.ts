import { afterEach, describe, expect, it } from "vitest";
import { guardarVista, lerVista } from "@/lib/vista";

afterEach(() => localStorage.clear());

describe("lerVista", () => {
  it("sem nada guardado, a primeira permitida", () => {
    expect(lerVista("quadro:x", ["kanban", "lista"])).toBe("kanban");
  });

  it("devolve a guardada, por tela", () => {
    guardarVista("quadro:x", "lista");
    expect(lerVista("quadro:x", ["kanban", "lista"])).toBe("lista");
    expect(lerVista("quadro:y", ["kanban", "lista"])).toBe("kanban");
  });

  it("guardada que a tela não oferece volta ao padrão", () => {
    guardarVista("minhas-tarefas", "cronograma");
    expect(lerVista("minhas-tarefas", ["lista", "kanban"])).toBe("lista");
  });
});
