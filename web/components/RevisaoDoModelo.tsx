"use client";
// A árvore de um modelo no modal de Nova tarefa: o dia de partida, e cada tarefa
// com título, datas e responsáveis para trocar. Subtarefa desmarcada não nasce.
// Controlado; as regras moram em `lib/modelos.ts`.

import { useState } from "react";

import SeletorDePessoas from "@/components/SeletorDePessoas";
import type { Member } from "@/lib/api";
import { diasEntre } from "@/lib/cronograma";
import { deslocar, type NoRevisado } from "@/lib/modelos";
import { pessoasOferecidas } from "@/lib/seguidores";

type Pessoas = {
  membros: Member[];
  nomes: ReadonlyMap<string, { name: string }>;
  /** Quem não alcança o time da tarefa nova. */
  foraDoEscopo: ReadonlySet<string>;
};

export default function RevisaoDoModelo({
  raiz,
  onChange,
  base,
  onBase,
  desabilitado,
  tituloFixo,
  ...pessoas
}: Pessoas & {
  /** O título da principal vem de fora (o do pedido, na triagem): mostra sem deixar mudar. */
  tituloFixo?: string;
  raiz: NoRevisado;
  onChange: (r: NoRevisado) => void;
  base: string;
  onBase: (dia: string) => void;
  desabilitado: boolean;
}) {
  return (
    <div className="flex flex-col gap-3">
      <label className="field" style={{ maxWidth: 220 }}>
        <span className="label">Dia de partida</span>
        <input
          className="input"
          type="date"
          value={base}
          disabled={desabilitado}
          onChange={(e) => {
            const dia = e.target.value;
            if (!dia) return;
            onChange(deslocar(raiz, diasEntre(base, dia)));
            onBase(dia);
          }}
        />
      </label>
      <p className="muted m-0 text-xs">
        As datas do modelo contam deste dia; trocá-lo leva todas junto. Sem responsável, fica quem cria.
      </p>
      <No
        no={tituloFixo === undefined ? raiz : { ...raiz, title: tituloFixo }}
        principal
        tituloFixo={tituloFixo !== undefined}
        desabilitado={desabilitado}
        onNo={(n) => onChange(tituloFixo === undefined ? n : { ...n, title: raiz.title })}
        {...pessoas}
      />
    </div>
  );
}

function No({
  no,
  principal = false,
  tituloFixo = false,
  desabilitado,
  onNo,
  membros,
  nomes,
  foraDoEscopo,
}: Pessoas & {
  no: NoRevisado;
  principal?: boolean;
  tituloFixo?: boolean;
  desabilitado: boolean;
  onNo: (n: NoRevisado) => void;
}) {
  const [busca, setBusca] = useState("");
  const muda = (patch: Partial<NoRevisado>) => onNo({ ...no, ...patch });
  const nome = principal ? "tarefa principal" : `“${no.title || "sem título"}”`;
  const apagada = !no.incluir;

  return (
    <div
      role="group"
      aria-label={principal ? "Tarefa principal" : `Subtarefa ${nome}`}
      className={principal ? "flex flex-col gap-2" : "flex flex-col gap-2 border-l-2 border-border pl-3"}
    >
      <div className="flex flex-wrap items-center gap-2">
        {!principal && (
          <input
            type="checkbox"
            checked={no.incluir}
            disabled={desabilitado}
            aria-label={`Criar a subtarefa ${nome}`}
            onChange={(e) => muda({ incluir: e.target.checked })}
          />
        )}
        <input
          className="input min-w-[180px] flex-1"
          value={no.title}
          maxLength={255}
          disabled={desabilitado || apagada}
          readOnly={tituloFixo}
          aria-label={principal ? "Título" : `Título da subtarefa ${nome}`}
          onChange={(e) => muda({ title: e.target.value })}
        />
        <label className="flex items-center gap-1 text-xs">
          Início
          <input
            className="input"
            type="date"
            value={no.start ?? ""}
            disabled={desabilitado || apagada}
            aria-label={`Início, ${nome}`}
            onChange={(e) => muda({ start: e.target.value || null })}
          />
        </label>
        <label className="flex items-center gap-1 text-xs">
          Prazo
          <input
            className="input"
            type="date"
            value={no.due ?? ""}
            disabled={desabilitado || apagada}
            aria-label={`Prazo, ${nome}`}
            onChange={(e) => muda({ due: e.target.value || null })}
          />
        </label>
      </div>
      {!apagada && (
        <SeletorDePessoas
          rotulo="Responsáveis"
          marcados={no.assignee_ids}
          nomes={nomes}
          inativos={new Set()}
          oferecidas={pessoasOferecidas({
            membros,
            busca,
            inativos: new Set(),
            foraDoEscopo,
            marcados: no.assignee_ids,
          })}
          busca={busca}
          onBusca={setBusca}
          onAlternar={(id) =>
            muda({
              assignee_ids: no.assignee_ids.includes(id)
                ? no.assignee_ids.filter((x) => x !== id)
                : [...no.assignee_ids, id],
            })
          }
          podeAbrir={!desabilitado}
          textoVazio="Quem criar a tarefa"
          rotuloDoBotao={`Escolher responsáveis, ${nome}`}
        />
      )}
      {!apagada &&
        no.children.map((filho, i) => (
          <No
            key={filho.chave}
            no={filho}
            desabilitado={desabilitado}
            onNo={(novo) => muda({ children: no.children.map((c, j) => (j === i ? novo : c)) })}
            membros={membros}
            nomes={nomes}
            foraDoEscopo={foraDoEscopo}
          />
        ))}
    </div>
  );
}
