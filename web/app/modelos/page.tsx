"use client";
// /modelos: o catálogo de modelos de tarefa do time raiz do time ativo.

import { useEffect, useMemo, useState } from "react";

import AppShell from "@/components/AppShell";
import EditorDeModelo from "@/components/EditorDeModelo";
import EmptyState from "@/components/EmptyState";
import Loading from "@/components/Loading";
import PageHeader from "@/components/PageHeader";
import {
  deleteTaskTemplate,
  listTaskTemplates,
  listTeamsAll,
  type ApiError,
  type TaskTemplate,
  type Team,
  type TemplateNode,
} from "@/lib/api";
import { todos, paraRascunho } from "@/lib/modelos";
import { plural } from "@/lib/plural";
import { rootTeamOf } from "@/lib/rootTeams";
import { useActiveTeam, useActiveTeamId } from "@/lib/useActiveTeam";

const ARVORE_VAZIA: TemplateNode = {
  title: "", description: "", start_offset: null, due_offset: null, assignee_ids: [], links: [], children: [],
};

export default function ModelosPage() {
  return (
    <AppShell>
      <Modelos />
    </AppShell>
  );
}

function Modelos() {
  const { active } = useActiveTeam();
  const timeAtivo = useActiveTeamId();
  const [times, setTimes] = useState<Team[]>([]);
  const [itens, setItens] = useState<TaskTemplate[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [editando, setEditando] = useState<TaskTemplate | "novo" | null>(null);

  const raiz = timeAtivo ? rootTeamOf(timeAtivo, times) : null;
  const doTime = times.find((t) => t.id === raiz);
  const podeCriar = doTime?.can_manage_templates ?? false;

  useEffect(() => {
    listTeamsAll().then(setTimes).catch(() => setTimes([]));
  }, []);

  useEffect(() => {
    // Espera a barra resolver (`null` = ainda não sei), como em /formularios.
    if (active === null) return;
    listTaskTemplates(timeAtivo)
      .then(setItens)
      .catch((e: ApiError) => setErro(e.message));
  }, [timeAtivo, active === null]); // eslint-disable-line react-hooks/exhaustive-deps

  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return (itens ?? []).filter((m) => !q || m.name.toLowerCase().includes(q));
  }, [itens, busca]);

  async function apagar(m: TaskTemplate) {
    const ok = window.confirm(
      `Apagar o modelo “${m.name}”?\n\nAs tarefas já criadas com ele não mudam. ` +
        "Um formulário que usava este modelo volta a criar tarefa simples.",
    );
    if (!ok) return;
    setErro(null);
    try {
      await deleteTaskTemplate(m.id);
      setItens((prev) => (prev ?? []).filter((x) => x.id !== m.id));
    } catch (e) {
      setErro((e as ApiError).message || "Não consegui apagar o modelo.");
    }
  }

  function salvo(t: TaskTemplate) {
    setItens((prev) => {
      const lista = prev ?? [];
      const existe = lista.some((x) => x.id === t.id);
      return (existe ? lista.map((x) => (x.id === t.id ? t : x)) : [...lista, t]).sort((a, b) =>
        a.name.localeCompare(b.name, "pt-BR"),
      );
    });
    setEditando(null);
  }

  if (erro && itens === null) return <div className="error-box" style={{ maxWidth: 480 }}>{erro}</div>;
  if (itens === null) return <Loading />;

  if (editando) {
    const novo = editando === "novo";
    return (
      <div className="max-w-[960px]">
        <PageHeader title={novo ? "Novo modelo" : `Editar “${editando.name}”`} />
        <EditorDeModelo
          teamId={novo ? raiz! : editando.team_id}
          inicial={novo ? { name: "", tree: ARVORE_VAZIA } : editando}
          onSalvo={salvo}
          onCancelar={() => setEditando(null)}
        />
      </div>
    );
  }

  return (
    <div className="max-w-[960px]">
      <PageHeader
        title="Modelos"
        count={plural(itens.length, "modelo", "modelos")}
        actions={
          podeCriar && (
            <button type="button" className="btn btn-primary ml-auto" onClick={() => setEditando("novo")}>
              + Novo modelo
            </button>
          )
        }
      />
      {erro && (
        <div className="error-box mb-3" role="alert">
          {erro}
        </div>
      )}
      {itens.length === 0 ? (
        <EmptyState
          title="Nenhum modelo ainda"
          description={
            podeCriar
              ? "Um modelo guarda uma tarefa com subtarefas, responsáveis e prazos, para criar de novo com um clique."
              : "Quem cuida do time ainda não criou modelos."
          }
        />
      ) : (
        <>
          <input
            className="input mb-3 w-full max-w-[360px]"
            type="search"
            aria-label="Buscar modelos"
            placeholder="Buscar por nome"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {filtrados.map((m) => (
              <li
                key={m.id}
                className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-surface px-4 py-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold">{m.name}</div>
                  <div className="muted truncate text-xs">{resumo(m.tree)}</div>
                </div>
                {m.can_update && (
                  <span className="flex gap-1">
                    <button type="button" className="btn btn-ghost text-sm" onClick={() => setEditando(m)}>
                      Editar
                    </button>
                    <button type="button" className="btn btn-ghost text-sm" onClick={() => apagar(m)}>
                      Apagar
                    </button>
                  </span>
                )}
              </li>
            ))}
          </ul>
          {filtrados.length === 0 && (
            <p className="muted text-sm" role="status">
              Nenhum modelo encontrado para “{busca.trim()}”.
            </p>
          )}
        </>
      )}
    </div>
  );
}

function resumo(tree: TemplateNode): string {
  const subtarefas = todos(paraRascunho(tree)).length - 1;
  const partes = [tree.title, plural(subtarefas, "subtarefa", "subtarefas")];
  if (tree.due_offset !== null) partes.push(`prazo em ${plural(tree.due_offset, "dia", "dias")}`);
  return partes.join(" · ");
}
