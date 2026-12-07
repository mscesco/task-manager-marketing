"use client";
// Exportar tarefas (Spec 070): quais tarefas, quais campos e o formato. Os
// filtros do painel (time, `?subtime=`, `?pessoa=`, `?de=`/`?ate=`) chegam pela
// URL e valem aqui; o resto fica guardado no navegador (`lib/exportarTarefas`).

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Download } from "lucide-react";
import AppShell from "@/components/AppShell";
import PageHeader from "@/components/PageHeader";
import PeriodPicker from "@/components/PeriodPicker";
import { ApiError, exportTasks, listMembersDoTime, listTeamsAll } from "@/lib/api";
import { navHref } from "@/lib/activeTeam";
import {
  ALL_EXPORT_FIELDS,
  EXPORT_FIELD_GROUPS,
  readChoices,
  writeChoices,
  type ExportChoices,
  type ExportField,
} from "@/lib/exportarTarefas";
import { agoraNoWorkspace } from "@/lib/prazo";
import { isIsoDay, presetPeriod, type Period } from "@/lib/teamDashboard";
import { useActiveTeam, useActiveTeamId } from "@/lib/useActiveTeam";

export default function ExportTasksPage() {
  return (
    <AppShell>
      <ExportTasks />
    </AppShell>
  );
}

const SCOPES = [
  { id: "open", label: "Todas em aberto", hint: "com qualquer prazo, inclusive sem prazo" },
  { id: "period", label: "Por período", hint: "você escolhe as datas" },
  { id: "panel", label: "As do painel", hint: "as mesmas da planilha do Início" },
] as const;

const COMMENTS = [
  { id: "none", label: "Nenhum" },
  { id: "last", label: "O último (texto, autor e data)" },
  { id: "all", label: "Todos" },
] as const;

function ExportTasks() {
  const { active, teamName } = useActiveTeam();
  const teamId = useActiveTeamId();
  const today = agoraNoWorkspace().data;

  const [c, setC] = useState<ExportChoices | null>(null);
  const [subteamId, setSubteamId] = useState<string | null>(null);
  const [personId, setPersonId] = useState<string | null>(null);
  const [period, setPeriod] = useState<Period | null>(null);
  const [names, setNames] = useState<{ subteam?: string; person?: string }>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setC(readChoices());
    const q = new URLSearchParams(window.location.search);
    setSubteamId(q.get("subtime"));
    setPersonId(q.get("pessoa"));
    const de = q.get("de");
    const ate = q.get("ate");
    if (isIsoDay(de) && isIsoDay(ate) && de <= ate) setPeriod({ start: de, end: ate });
  }, []);

  // Trocar o time na barra zera subtime e pessoa: eram da outra árvore.
  const lastTeam = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (active === null) return;
    if (lastTeam.current !== undefined && lastTeam.current !== teamId) {
      setSubteamId(null);
      setPersonId(null);
    }
    lastTeam.current = teamId;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teamId, active === null]);

  // Os nomes do subtime e da pessoa, só para mostrar o recorte.
  useEffect(() => {
    if (!teamId || (!subteamId && !personId)) return setNames({});
    let alive = true;
    Promise.all([listTeamsAll(), listMembersDoTime(teamId)])
      .then(([teams, members]) => {
        if (!alive) return;
        setNames({
          subteam: teams.find((t) => t.id === subteamId)?.name,
          person: members.find((m) => m.id === personId)?.name,
        });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [teamId, subteamId, personId]);

  function change(patch: Partial<ExportChoices>) {
    if (!c) return;
    const next = { ...c, ...patch };
    setC(next);
    writeChoices(next);
  }

  function toggleField(f: ExportField, on: boolean) {
    if (!c) return;
    const set = new Set(c.fields);
    if (on) set.add(f);
    else set.delete(f);
    change({ fields: ALL_EXPORT_FIELDS.filter((x) => set.has(x)) });
  }

  // "Por período" sempre tem datas: sem período escolhido, esta semana.
  const effectivePeriod =
    c?.scope === "period" ? (period ?? presetPeriod("thisWeek", today)) : period;

  async function download() {
    if (!c) return;
    if (c.fields.length === 0) {
      setError("Marque pelo menos um campo.");
      document.getElementById("export-fields")?.focus();
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await exportTasks(
        { teamId: subteamId ?? teamId, assigneeId: personId, period: effectivePeriod },
        c
      );
    } catch (e) {
      setError((e as ApiError).message || "Não consegui gerar o arquivo.");
    } finally {
      setBusy(false);
    }
  }

  const recorte = [
    teamName ?? "Todos os times",
    names.subteam && `subtime ${names.subteam}`,
    names.person && `de ${names.person}`,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="mx-auto flex w-full max-w-[860px] flex-col gap-4">
      <a
        href={navHref("/inicio", active)}
        className="flex w-fit items-center gap-1.5 text-sm text-ink-soft no-underline hover:text-accent"
      >
        <ArrowLeft size={14} aria-hidden="true" />
        Início
      </a>
      <PageHeader title="Exportar tarefas" className="mb-0" />
      <p className="m-0 text-sm text-ink-soft">
        Recorte do painel: <span className="font-semibold text-ink">{recorte}</span>. Uma linha por
        tarefa; só entram as tarefas que você consegue abrir.
      </p>

      {c && (
        // Sem <form>: o PeriodPicker tem o dele, e form dentro de form é HTML inválido.
        <div className="flex flex-col gap-4">
          <Section title="Quais tarefas">
            <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
              <legend className="sr-only">Quais tarefas</legend>
              {SCOPES.map((s) => (
                <label key={s.id} className="flex min-h-6 cursor-pointer items-start gap-2 text-md">
                  <input
                    type="radio"
                    name="export-scope"
                    className="mt-1"
                    checked={c.scope === s.id}
                    onChange={() => change({ scope: s.id })}
                  />
                  <span className="flex flex-col">
                    {s.label}
                    <span className="text-xs text-ink-faint">{s.hint}</span>
                  </span>
                </label>
              ))}
            </fieldset>

            {c.scope !== "open" && (
              <div className="flex flex-wrap items-center gap-3 border-t border-border pt-3">
                <PeriodPicker value={effectivePeriod} today={today} onChange={setPeriod} />
                {c.scope === "period" && (
                  <>
                    <label className="flex items-center gap-2 text-sm text-ink-soft">
                      pela data de
                      <select
                        className="input w-auto"
                        value={c.dateField}
                        onChange={(e) =>
                          change({ dateField: e.target.value as ExportChoices["dateField"] })
                        }
                      >
                        <option value="due">prazo</option>
                        <option value="created">criação</option>
                        <option value="updated">última atualização</option>
                      </select>
                    </label>
                    <Check
                      label="Incluir concluídas"
                      checked={c.done}
                      onChange={(v) => change({ done: v })}
                    />
                  </>
                )}
              </div>
            )}

            <div className="border-t border-border pt-3">
              <Check
                label="Incluir subtarefas"
                checked={c.subtasks}
                onChange={(v) => change({ subtasks: v })}
              />
            </div>
          </Section>

          <Section
            title="Campos"
            id="export-fields"
            action={
              <button
                type="button"
                className="btn btn-ghost text-sm"
                onClick={() =>
                  change({
                    fields: c.fields.length === ALL_EXPORT_FIELDS.length ? [] : ALL_EXPORT_FIELDS,
                  })
                }
              >
                {c.fields.length === ALL_EXPORT_FIELDS.length ? "Desmarcar todos" : "Marcar todos"}
              </button>
            }
          >
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {EXPORT_FIELD_GROUPS.map((g) => (
                <fieldset key={g.label} className="m-0 flex flex-col gap-1.5 border-0 p-0">
                  <legend className="label mb-1">{g.label}</legend>
                  {g.fields.map(([key, label]) => (
                    <Check
                      key={key}
                      label={label}
                      checked={c.fields.includes(key)}
                      onChange={(v) => toggleField(key, v)}
                    />
                  ))}
                </fieldset>
              ))}
              <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
                <legend className="label mb-1">Comentários</legend>
                {COMMENTS.map((o) => (
                  <label key={o.id} className="flex min-h-6 cursor-pointer items-center gap-2 text-md">
                    <input
                      type="radio"
                      name="export-comments"
                      checked={c.comments === o.id}
                      onChange={() => change({ comments: o.id })}
                    />
                    {o.label}
                  </label>
                ))}
                {c.comments === "all" && (
                  <span className="text-xs text-ink-faint">
                    {c.format === "xlsx"
                      ? "Em Excel, vão numa aba à parte, ligada pelo ID da tarefa."
                      : "Em CSV, ficam juntos numa célula, um por linha."}
                  </span>
                )}
              </fieldset>
            </div>
          </Section>

          <Section title="Formato">
            <fieldset className="m-0 flex flex-wrap gap-x-6 gap-y-2 border-0 p-0">
              <legend className="sr-only">Formato</legend>
              {(
                [
                  ["xlsx", "Excel (.xlsx)"],
                  ["csv", "CSV (abre no Excel)"],
                ] as const
              ).map(([id, label]) => (
                <label key={id} className="flex min-h-6 cursor-pointer items-center gap-2 text-md">
                  <input
                    type="radio"
                    name="export-format"
                    checked={c.format === id}
                    onChange={() => change({ format: id })}
                  />
                  {label}
                </label>
              ))}
            </fieldset>
          </Section>

          {error && (
            <div className="error-box" role="alert">
              {error}
            </div>
          )}
          <div>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() => void download()}
            >
              <Download size={14} aria-hidden="true" className={busy ? "animate-pulse" : ""} />
              {busy ? "Gerando…" : "Baixar arquivo"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Section({
  title,
  id,
  action,
  children,
}: {
  title: string;
  id?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section
      id={id}
      tabIndex={id ? -1 : undefined}
      aria-label={title}
      className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-[18px]"
    >
      <div className="flex items-center gap-2">
        <h2 className="m-0 text-lg font-semibold">{title}</h2>
        {action && <div className="ml-auto">{action}</div>}
      </div>
      {children}
    </section>
  );
}

function Check({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex min-h-6 cursor-pointer items-center gap-2 text-md">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}
