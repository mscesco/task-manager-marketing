"use client";
// Triagem de pedido cujo formulário tem modelo: a árvore do modelo para revisar
// (subtarefas, datas, responsáveis) antes de criar a tarefa. Título e descrição
// da principal vêm do pedido, no servidor.

import { useEffect, useMemo, useState } from "react";

import CaixaDeDialogo from "@/components/CaixaDeDialogo";
import Loading from "@/components/Loading";
import RevisaoDoModelo from "@/components/RevisaoDoModelo";
import {
  criarTarefaDaSolicitacao,
  getTaskTemplate,
  listMembers,
  listMembersDoTime,
  type ApiError,
  type Member,
} from "@/lib/api";
import { envioDaRevisao, problemaDaRevisao, revisaoDe, type NoRevisado } from "@/lib/modelos";
import { agoraNoWorkspace } from "@/lib/prazo";

export default function CriarTarefaDoModelo({
  solicitacaoId,
  titulo,
  templateId,
  timeId,
  onCriada,
  onFechar,
}: {
  solicitacaoId: string;
  /** O título que a tarefa vai ter (o do pedido). */
  titulo: string;
  templateId: string;
  /** O time onde a tarefa nasce: a revisão só traz e oferece quem o enxerga. */
  timeId: string | null;
  onCriada: (taskId: string) => void;
  onFechar: () => void;
}) {
  const [raiz, setRaiz] = useState<NoRevisado | null>(null);
  const [timeRaiz, setTimeRaiz] = useState<string | null>(null);
  // Quem enxerga o time da tarefa; `null` = sem time conhecido (fica a regra da raiz).
  const [alcancam, setAlcancam] = useState<Set<string> | null>(null);
  const [base, setBase] = useState(() => agoraNoWorkspace().data);
  const [membros, setMembros] = useState<Member[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [criando, setCriando] = useState(false);

  useEffect(() => {
    // Falhar a busca do alcance não trava a revisão: o servidor continua sendo a trava.
    const alcance = timeId
      ? listMembersDoTime(timeId).then((ms) => new Set(ms.map((m) => m.id)), () => null)
      : Promise.resolve(null);
    Promise.all([getTaskTemplate(templateId), alcance])
      .then(([m, quem]) => {
        setTimeRaiz(m.team_id);
        setAlcancam(quem);
        // Padrão que não enxerga o time some calado (D5), como na Nova tarefa.
        setRaiz(revisaoDe(m.tree, agoraNoWorkspace().data, quem));
      })
      .catch((e: ApiError) => setErro(e.message || "Não consegui abrir o modelo."));
    listMembers()
      .then((ms) => setMembros(ms.filter((m) => m.is_active)))
      .catch(() => setMembros([]));
  }, [templateId, timeId]);

  const nomes = useMemo(() => new Map(membros.map((m) => [m.id, { name: m.name }])), [membros]);
  // Quem não enxerga o time da tarefa nem é oferecido; o servidor é a trava.
  const fora = useMemo(
    () =>
      new Set(
        membros
          .filter((m) =>
            alcancam ? !alcancam.has(m.id) : m.org_role !== "ADMIN" && !m.root_team_ids?.includes(timeRaiz ?? ""),
          )
          .map((m) => m.id),
      ),
    [membros, timeRaiz, alcancam],
  );

  async function criar() {
    if (!raiz) return;
    const problema = problemaDaRevisao({ ...raiz, title: titulo }, base);
    if (problema) return setErro(problema);
    setCriando(true);
    setErro(null);
    try {
      const nova = await criarTarefaDaSolicitacao(solicitacaoId, null, envioDaRevisao(raiz, base));
      onCriada(nova.task_id);
    } catch (e) {
      setErro((e as ApiError).message || "Não consegui criar a tarefa.");
      setCriando(false);
    }
  }

  return (
    <CaixaDeDialogo ariaLabel="Criar tarefa do modelo" largura={760} onEsc={criando ? undefined : onFechar}>
      <h2 className="mb-3 mt-0 text-lg">Criar tarefa do modelo</h2>
      {erro && (
        <div className="error-box mb-3" role="alert">
          {erro}
        </div>
      )}
      {!raiz ? (
        !erro && <Loading />
      ) : (
        <RevisaoDoModelo
          raiz={raiz}
          onChange={setRaiz}
          base={base}
          onBase={setBase}
          tituloFixo={titulo}
          desabilitado={criando}
          membros={membros}
          nomes={nomes}
          foraDoEscopo={fora}
        />
      )}
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" className="btn btn-ghost" disabled={criando} onClick={onFechar}>
          Cancelar
        </button>
        <button type="button" className="btn btn-primary" disabled={criando || !raiz} onClick={criar}>
          {criando ? "Criando…" : "Criar tarefa"}
        </button>
      </div>
    </CaixaDeDialogo>
  );
}
