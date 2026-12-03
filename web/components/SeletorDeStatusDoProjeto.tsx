"use client";
// O status de um projeto, entre os do time raiz dele.

import { useEffect, useState } from "react";
import { listProjectStatuses, type ProjectStatusOption } from "@/lib/api";

export default function SeletorDeStatusDoProjeto({
  teamId,
  valor,
  onChange,
  desabilitado,
}: {
  /** O time do projeto (pode ser subtime): os status são os da raiz dele. */
  teamId: string;
  /** `null` = ainda não escolhido: recebe o padrão de "A fazer" quando a lista chega. */
  valor: string | null;
  onChange: (id: string) => void;
  desabilitado?: boolean;
}) {
  const [opcoes, setOpcoes] = useState<ProjectStatusOption[] | null>(null);

  useEffect(() => {
    let vivo = true;
    listProjectStatuses(teamId)
      .then((lista) => {
        if (!vivo) return;
        setOpcoes(lista);
        const padrao = lista.find((o) => o.semantic === "OPEN" && o.is_default_target);
        if (valor === null && padrao) onChange(padrao.id);
      })
      .catch(() => vivo && setOpcoes([]));
    return () => {
      vivo = false;
    };
  }, [teamId]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <select
      className="input"
      aria-label="Status do projeto"
      value={valor ?? ""}
      disabled={desabilitado || !opcoes}
      onChange={(e) => onChange(e.target.value)}
    >
      {!opcoes && <option value="">Carregando…</option>}
      {opcoes?.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
    </select>
  );
}
