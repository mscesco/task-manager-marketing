"use client";
// A visualização em calendário do quadro: cada tarefa no dia do prazo, ou na faixa
// do início ao prazo. Arrastar muda o prazo; clicar abre a tarefa.

import { useEffect, useState } from "react";
import Calendario from "@/components/Calendario";
import { PreviaDaTarefa } from "@/components/PreviaDaTarefa";
import { useAvisar } from "@/components/Toasts";
import { listMembers, listarDescendentes, updateTask, type ApiError, type Task } from "@/lib/api";
import { dataParaTela } from "@/lib/baseTable";
import type { ItemDoCalendario } from "@/lib/calendario";
import { deadlineTonePorColuna, semanticaTerminal, type Coluna } from "@/lib/coluna";
import { DEADLINE_COLOR } from "@/lib/status";

type Item = ItemDoCalendario & { task: Task };

/** "O prazo vai para `dia`": `null` se pode, o motivo se não pode. */
export function recusaDoPrazo(task: Pick<Task, "start_date">, dia: string): string | null {
  if (task.start_date && dia < task.start_date) {
    return `O prazo não pode ficar antes do início (${dataParaTela(task.start_date)}).`;
  }
  return null;
}

export default function CalendarioDeTarefas({
  tarefas,
  colunas,
  onAbrir,
  onAtualizada,
  nomesDosProjetos,
}: {
  /** As da tela, já filtradas como no kanban. */
  tarefas: Task[];
  colunas: Coluna[];
  onAbrir: (t: Task) => void;
  /** Uma tarefa de `tarefas` salva: a tela atualiza a lista dela. */
  onAtualizada: (t: Task) => void;
  /** Para a prévia dizer o projeto. */
  nomesDosProjetos?: ReadonlyMap<string, string>;
}) {
  const avisar = useAvisar();
  // `null` = desligado.
  const [subtarefas, setSubtarefas] = useState<Task[] | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [nomes, setNomes] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    listMembers()
      .then((ms) => setNomes(new Map(ms.map((m) => [m.id, m.name]))))
      .catch(() => {});
  }, []);
  const colunaPorId = new Map(colunas.map((c) => [c.id, c]));
  const porId = new Map([...tarefas, ...(subtarefas ?? [])].map((t) => [t.id, t]));

  function caminho(t: Task): string | undefined {
    const nomes: string[] = [];
    for (let p = t.parent_task_id; p; p = porId.get(p)?.parent_task_id ?? null) {
      nomes.unshift(porId.get(p)?.title ?? "…");
    }
    return nomes.length ? nomes.join(" › ") : undefined;
  }

  const itens: Item[] = [...tarefas, ...(subtarefas ?? [])].map((t) => {
    const coluna = colunaPorId.get(t.column_id);
    // O mesmo aviso de prazo do card: atrasada ou perto do prazo.
    const tom = coluna ? deadlineTonePorColuna(coluna, t.due_date, t.is_archived, t.due_time) : null;
    return {
      id: t.id,
      task: t,
      titulo: t.title,
      inicio: t.start_date,
      fim: t.due_date,
      cor: coluna?.color,
      antes: caminho(t),
      corDoAviso: tom ? DEADLINE_COLOR[tom] : undefined,
      pessoas: (t.assignee_ids ?? []).map((id) => ({ id, name: nomes.get(id) ?? "" })),
      esmaecido: !!coluna && semanticaTerminal(coluna.semantic),
    };
  });

  async function alternarSubtarefas() {
    if (subtarefas) return setSubtarefas(null);
    setCarregando(true);
    try {
      const ja = new Set(tarefas.map((t) => t.id));
      // Em Minhas tarefas a lista já pode trazer subtarefas: não repetir.
      setSubtarefas((await listarDescendentes(tarefas)).filter((t) => !ja.has(t.id)));
    } catch (e) {
      avisar((e as ApiError).message || "Não consegui carregar as subtarefas.");
    } finally {
      setCarregando(false);
    }
  }

  async function soltar({ task }: Item, dia: string) {
    if (dia === task.due_date) return;
    const recusa = recusaDoPrazo(task, dia);
    if (recusa) return avisar(recusa);
    try {
      const salva = await updateTask(task.id, { due_date: dia });
      if (!tarefas.some((t) => t.id === task.id)) {
        setSubtarefas((s) => s && s.map((x) => (x.id === salva.id ? { ...x, ...salva } : x)));
      } else {
        // O PATCH não devolve os contadores da listagem: preserva os da tarefa.
        onAtualizada({ ...task, ...salva });
      }
    } catch (e) {
      avisar((e as ApiError).message || "Não consegui mudar o prazo.");
    }
  }

  return (
    <Calendario
      itens={itens}
      podeArrastar
      onSoltar={soltar}
      onAbrir={(i) => onAbrir(i.task)}
      previa={(i) => (
        <PreviaDaTarefa task={i.task} ctx={{ colunaPorId, nomesDasPessoas: nomes, nomesDosProjetos }} />
      )}
      acimaDoSemData={
        <button
          type="button"
          className="btn mb-3 w-full text-sm"
          aria-pressed={subtarefas !== null}
          disabled={carregando}
          onClick={alternarSubtarefas}
        >
          {carregando ? "Carregando…" : "Mostrar subtarefas"}
        </button>
      }
    />
  );
}
