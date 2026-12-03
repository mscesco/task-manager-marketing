"use client";
// "Salvar como modelo", do menu da tarefa: o rascunho do servidor (datas viram
// dias) abre no editor do catálogo, para revisar antes de gravar.

import { useEffect, useState } from "react";

import CaixaDeDialogo from "@/components/CaixaDeDialogo";
import EditorDeModelo from "@/components/EditorDeModelo";
import Loading from "@/components/Loading";
import { useAvisar } from "@/components/Toasts";
import { draftTemplateFromTask, type ApiError, type TemplateNode } from "@/lib/api";

export default function SalvarComoModelo({
  taskId,
  rootTeamId,
  onFechar,
}: {
  taskId: string;
  /** Time raiz da tarefa: o catálogo onde o modelo entra. */
  rootTeamId: string;
  onFechar: () => void;
}) {
  const avisar = useAvisar();
  const [rascunho, setRascunho] = useState<{ name: string; tree: TemplateNode } | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    draftTemplateFromTask(taskId)
      .then(setRascunho)
      .catch((e: ApiError) => setErro(e.message || "Não consegui montar o modelo."));
  }, [taskId]);

  return (
    <CaixaDeDialogo ariaLabel="Salvar como modelo" largura={900} onEsc={onFechar}>
      <h2 className="mb-3 mt-0 text-lg">Salvar como modelo</h2>
      {erro ? (
        <div className="error-box" role="alert">
          {erro}
        </div>
      ) : !rascunho ? (
        <Loading />
      ) : (
        <EditorDeModelo
          teamId={rootTeamId}
          inicial={rascunho}
          onSalvo={(m) => {
            avisar(`Modelo “${m.name}” salvo. Use em Nova tarefa → Usar modelo.`);
            onFechar();
          }}
          onCancelar={onFechar}
        />
      )}
    </CaixaDeDialogo>
  );
}
