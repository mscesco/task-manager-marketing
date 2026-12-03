// Roda antes de cada arquivo de teste.
// O `useEditor` do Tiptap agenda a destruição do editor num `setTimeout` de 1 ms;
// no último teste de um arquivo o timer pode disparar depois de o jsdom sair
// ("document is not defined"). Esperar 10 ms ao fim de cada arquivo deixa esses
// timers rodarem antes. Não destruir o editor na hora no componente: o StrictMode
// do `next dev` desmonta e remonta, e ele voltaria quebrado.
import { afterAll, afterEach } from "vitest";

afterAll(async () => {
  await new Promise((pronto) => setTimeout(pronto, 10));
});

// A visualização escolhida fica no localStorage do jsdom, que dura o arquivo inteiro:
// sem isto, um teste que troca para o kanban faz o seguinte abrir no kanban.
afterEach(() => {
  if (typeof localStorage === "undefined") return;
  for (const chave of Object.keys(localStorage)) {
    if (chave.startsWith("tm_vista:")) localStorage.removeItem(chave);
  }
});
