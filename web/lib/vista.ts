// A visualização escolhida em cada tela (quadro, projeto, Minhas tarefas), guardada no navegador.

import { useEffect, useState } from "react";

export type Vista = "kanban" | "lista" | "calendario" | "cronograma";

export const ROTULO_DA_VISTA: Record<Vista, string> = {
  kanban: "Kanban",
  lista: "Lista",
  calendario: "Calendário",
  cronograma: "Cronograma",
};

const PREFIXO = "tm_vista:";

/** A vista guardada para `chave`, se ainda for uma das `permitidas`; senão a primeira delas. */
export function lerVista(chave: string, permitidas: readonly Vista[]): Vista {
  try {
    const salva = localStorage.getItem(PREFIXO + chave) as Vista | null;
    if (salva && permitidas.includes(salva)) return salva;
  } catch {
    // Sem localStorage (modo privado restrito): fica no padrão.
  }
  return permitidas[0];
}

export function guardarVista(chave: string, vista: Vista): void {
  try {
    localStorage.setItem(PREFIXO + chave, vista);
  } catch {
    // Idem: não guardar não impede trocar.
  }
}

/** Estado da vista de uma tela; começa na primeira permitida e lê o navegador depois de montar. */
export function useVistaGuardada(
  chave: string,
  permitidas: readonly Vista[],
): [Vista, (v: Vista) => void] {
  const [vista, setVista] = useState<Vista>(permitidas[0]);
  // Ler no efeito, não no `useState`: no servidor não há localStorage e a hidratação divergiria.
  useEffect(() => {
    setVista(lerVista(chave, permitidas));
  }, [chave]); // eslint-disable-line react-hooks/exhaustive-deps
  return [
    vista,
    (v) => {
      setVista(v);
      guardarVista(chave, v);
    },
  ];
}
