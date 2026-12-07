"use client";
// Criar ou editar um modelo de tarefa: nome, a tarefa principal e a árvore de
// subtarefas, com prazos em dias a partir do dia de partida. As regras da árvore
// moram em `lib/modelos.ts`; aqui é só desenho e o salvar.

import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ChevronRight, IndentDecrease, IndentIncrease, Plus, Trash2 } from "lucide-react";

import EditorDeDescricao from "@/components/EditorDeDescricaoAdiado";
import EditorDeLinks from "@/components/EditorDeLinks";
import SeletorDePessoas from "@/components/SeletorDePessoas";
import {
  createTaskTemplate,
  listMembers,
  updateTaskTemplate,
  type ApiError,
  type Member,
  type TaskTemplate,
  type TemplateNode,
} from "@/lib/api";
import { dataParaTela } from "@/lib/baseTable";
import {
  adicionarFilha,
  aninhar,
  atualizar,
  dataDoDia,
  desaninhar,
  mover,
  paraEnvioDoModelo,
  paraRascunho,
  problemaDoModelo,
  remover,
  type Caminho,
  type NoDoModelo,
} from "@/lib/modelos";
import { agoraNoWorkspace } from "@/lib/prazo";
import { pessoasOferecidas } from "@/lib/seguidores";

export default function EditorDeModelo({
  teamId,
  inicial,
  onSalvo,
  onCancelar,
}: {
  /** Time raiz dono do catálogo. */
  teamId: string;
  /** Sem `id` = modelo novo (do zero ou do "Salvar como modelo"). */
  inicial: { id?: string; name: string; tree: TemplateNode };
  onSalvo: (t: TaskTemplate) => void;
  onCancelar: () => void;
}) {
  const [nome, setNome] = useState(inicial.name);
  const [raiz, setRaiz] = useState<NoDoModelo>(() => paraRascunho(inicial.tree));
  const [membros, setMembros] = useState<Member[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [tentou, setTentou] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const hoje = agoraNoWorkspace().data;

  useEffect(() => {
    listMembers()
      .then(setMembros)
      .catch(() => setMembros([]));
  }, []);

  // Só quem alcança o time raiz; o servidor tira os outros em silêncio.
  const doTime = useMemo(
    () => membros.filter((m) => m.is_active && (m.org_role === "ADMIN" || m.root_team_ids?.includes(teamId))),
    [membros, teamId],
  );
  const nomes = useMemo(() => new Map(membros.map((m) => [m.id, { name: m.name }])), [membros]);
  const foraDoTime = useMemo(
    () => new Set(membros.filter((m) => !doTime.includes(m)).map((m) => m.id)),
    [membros, doTime],
  );

  async function salvar() {
    setTentou(true);
    const problema = problemaDoModelo(nome, raiz);
    if (problema) return setErro(problema);
    setSalvando(true);
    setErro(null);
    try {
      const tree = paraEnvioDoModelo(raiz);
      const salvo = inicial.id
        ? await updateTaskTemplate(inicial.id, { name: nome.trim(), tree })
        : await createTaskTemplate({ team_id: teamId, name: nome.trim(), tree });
      onSalvo(salvo);
    } catch (e) {
      setErro((e as ApiError).message || "Não consegui salvar o modelo.");
    } finally {
      setSalvando(false);
    }
  }

  const props = { raiz, setRaiz, hoje, nomes, doTime, foraDoTime, tentou };

  return (
    <div className="flex flex-col gap-4">
      <label className="flex max-w-[480px] flex-col gap-1">
        <span className="label">Nome do modelo</span>
        <input
          className="input"
          value={nome}
          maxLength={120}
          placeholder="Ex.: Post de vestibular"
          onChange={(e) => setNome(e.target.value)}
        />
      </label>
      <p className="muted m-0 text-xs">
        Início e prazo são dias corridos contados do dia em que a tarefa é criada. As datas ao lado mostram
        como ficaria se fosse criada hoje.
      </p>
      <LinhaDoNo {...props} caminho={[]} irmas={1} />

      {erro && (
        <div role="alert" className="error-box">
          {erro}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-primary" disabled={salvando} onClick={salvar}>
          {salvando ? "Salvando…" : "Salvar modelo"}
        </button>
        <button type="button" className="btn btn-ghost" disabled={salvando} onClick={onCancelar}>
          Cancelar
        </button>
      </div>
    </div>
  );
}

function LinhaDoNo({
  raiz,
  setRaiz,
  caminho,
  irmas,
  hoje,
  nomes,
  doTime,
  foraDoTime,
  tentou,
}: {
  raiz: NoDoModelo;
  setRaiz: (f: (r: NoDoModelo) => NoDoModelo) => void;
  caminho: Caminho;
  irmas: number;
  hoje: string;
  nomes: ReadonlyMap<string, { name: string }>;
  doTime: Member[];
  foraDoTime: ReadonlySet<string>;
  tentou: boolean;
}) {
  const no = caminho.reduce((n, i) => n.children[i], raiz);
  const [detalhes, setDetalhes] = useState(false);
  const [busca, setBusca] = useState("");
  const principal = caminho.length === 0;
  const i = caminho[caminho.length - 1] ?? 0;
  const muda = (patch: Partial<NoDoModelo>) => setRaiz((r) => atualizar(r, caminho, patch));
  const rotulo = principal ? "Tarefa principal" : `Subtarefa “${no.title || "sem título"}”`;

  const dias = (valor: string) => (valor === "" ? null : Math.min(365, Math.max(0, Math.round(Number(valor)))));
  const previa = (d: number | null) => {
    const data = dataDoDia(hoje, d);
    return data ? dataParaTela(data).slice(0, 5) : "—";
  };

  const oferecidas = pessoasOferecidas({
    membros: doTime,
    busca,
    inativos: new Set(),
    foraDoEscopo: foraDoTime,
    marcados: no.assignee_ids,
  });

  return (
    <div
      className={principal ? "rounded-xl border border-border bg-surface p-3" : "border-l-2 border-border pl-3"}
      role="group"
      aria-label={rotulo}
    >
      <div className="flex flex-wrap items-center gap-2">
        <input
          className="input min-w-[200px] flex-1"
          aria-label={principal ? "Título da tarefa" : "Título da subtarefa"}
          placeholder={principal ? "Título da tarefa" : "Título da subtarefa"}
          value={no.title}
          maxLength={255}
          aria-invalid={tentou && !no.title.trim()}
          onChange={(e) => muda({ title: e.target.value })}
        />
        <label className="flex items-center gap-1 text-xs">
          Início
          <input
            className="input w-[64px]"
            type="number"
            min={0}
            max={365}
            inputMode="numeric"
            aria-label={`Início em dias, ${rotulo}`}
            value={no.start_offset ?? ""}
            onChange={(e) => muda({ start_offset: dias(e.target.value) })}
          />
          <span className="muted w-[38px]">{previa(no.start_offset)}</span>
        </label>
        <label className="flex items-center gap-1 text-xs">
          Prazo
          <input
            className="input w-[64px]"
            type="number"
            min={0}
            max={365}
            inputMode="numeric"
            aria-label={`Prazo em dias, ${rotulo}`}
            value={no.due_offset ?? ""}
            onChange={(e) => muda({ due_offset: dias(e.target.value) })}
          />
          <span className="muted w-[38px]">{previa(no.due_offset)}</span>
        </label>
        {!principal && (
          <span className="inline-flex">
            <BotaoIcone rotulo="Subir" disabled={i === 0} onClick={() => setRaiz((r) => mover(r, caminho, -1))}>
              <ArrowUp size={15} aria-hidden />
            </BotaoIcone>
            <BotaoIcone rotulo="Descer" disabled={i === irmas - 1} onClick={() => setRaiz((r) => mover(r, caminho, 1))}>
              <ArrowDown size={15} aria-hidden />
            </BotaoIcone>
            <BotaoIcone rotulo="Virar subtarefa da de cima" disabled={i === 0} onClick={() => setRaiz((r) => aninhar(r, caminho))}>
              <IndentIncrease size={15} aria-hidden />
            </BotaoIcone>
            <BotaoIcone rotulo="Subir um nível" disabled={caminho.length < 2} onClick={() => setRaiz((r) => desaninhar(r, caminho))}>
              <IndentDecrease size={15} aria-hidden />
            </BotaoIcone>
            <BotaoIcone rotulo="Remover subtarefa" onClick={() => setRaiz((r) => remover(r, caminho))}>
              <Trash2 size={15} aria-hidden />
            </BotaoIcone>
          </span>
        )}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-3">
        <SeletorDePessoas
          rotulo="Responsáveis padrão"
          marcados={no.assignee_ids}
          nomes={nomes}
          inativos={new Set()}
          oferecidas={oferecidas}
          busca={busca}
          onBusca={setBusca}
          onAlternar={(id) =>
            muda({
              assignee_ids: no.assignee_ids.includes(id)
                ? no.assignee_ids.filter((x) => x !== id)
                : [...no.assignee_ids, id],
            })
          }
          podeAbrir
          textoVazio="Quem criar a tarefa"
          rotuloDoBotao={`Escolher responsáveis padrão, ${rotulo}`}
        />
        <button
          type="button"
          className="btn btn-ghost text-xs"
          aria-expanded={detalhes}
          onClick={() => setDetalhes((d) => !d)}
        >
          <ChevronRight size={14} aria-hidden style={{ transform: detalhes ? "rotate(90deg)" : undefined }} />
          Descrição e links
          {(no.description || no.links.length > 0) && !detalhes ? " •" : ""}
        </button>
      </div>

      {detalhes && (
        <div className="mt-2 flex flex-col gap-2">
          <EditorDeDescricao valor={no.description} onChange={(description) => muda({ description })} rows={3} />
          <EditorDeLinks valor={no.links} onChange={(links) => muda({ links })} mostrarErros={tentou} />
        </div>
      )}

      {no.children.length > 0 && (
        <div className="mt-3 flex flex-col gap-3">
          {no.children.map((filho, j) => (
            <LinhaDoNo
              key={filho.chave}
              raiz={raiz}
              setRaiz={setRaiz}
              caminho={[...caminho, j]}
              irmas={no.children.length}
              hoje={hoje}
              nomes={nomes}
              doTime={doTime}
              foraDoTime={foraDoTime}
              tentou={tentou}
            />
          ))}
        </div>
      )}
      <button
        type="button"
        className="btn btn-ghost mt-2 text-xs"
        aria-label={`Adicionar subtarefa em ${principal ? "Tarefa principal" : `“${no.title || "sem título"}”`}`}
        onClick={() => setRaiz((r) => adicionarFilha(r, caminho))}
      >
        <Plus size={14} aria-hidden /> Subtarefa
      </button>
    </div>
  );
}

function BotaoIcone({
  rotulo,
  disabled,
  onClick,
  children,
}: {
  rotulo: string;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      className="btn btn-ghost"
      style={{ padding: "4px 6px" }}
      aria-label={rotulo}
      title={rotulo}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
