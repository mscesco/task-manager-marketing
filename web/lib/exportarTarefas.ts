// A exportação personalizada de tarefas (Spec 070): o que se escolhe na tela
// `/inicio/exportar`, guardado no navegador para o relatório do dia seguinte.

export type ExportScope = "open" | "period" | "panel";
export type ExportDateField = "due" | "created" | "updated";
export type ExportComments = "none" | "last" | "all";
export type ExportFormat = "xlsx" | "csv";

/** Os campos, nos grupos da tela; a ordem das colunas é a do servidor. */
export const EXPORT_FIELD_GROUPS = [
  {
    label: "Identificação",
    fields: [
      ["id", "ID da tarefa"],
      ["link", "Link"],
      ["title", "Título"],
      ["parent_id", "ID da tarefa principal"],
      ["parent_title", "Título da tarefa principal"],
      ["project", "Projeto"],
      ["team", "Time"],
    ],
  },
  {
    label: "Situação",
    fields: [
      ["state", "Estado (no prazo, atrasada…)"],
      ["column", "Coluna"],
      ["priority", "Prioridade"],
    ],
  },
  {
    label: "Datas",
    fields: [
      ["start_date", "Início"],
      ["due_date", "Prazo"],
      ["due_time", "Hora do prazo"],
      ["created_at", "Criação"],
      ["updated_at", "Última atualização"],
      ["completed_at", "Conclusão"],
    ],
  },
  {
    label: "Pessoas",
    fields: [
      ["assignees", "Responsáveis"],
      ["watchers", "Seguidores"],
      ["created_by", "Quem criou"],
    ],
  },
  {
    label: "Conteúdo",
    fields: [["description", "Descrição"]],
  },
] as const;

export type ExportField = (typeof EXPORT_FIELD_GROUPS)[number]["fields"][number][0];

export const ALL_EXPORT_FIELDS: ExportField[] = EXPORT_FIELD_GROUPS.flatMap((g) =>
  g.fields.map(([key]) => key)
);

/** O que a pessoa escolhe e fica guardado (os filtros do painel, não). */
export type ExportChoices = {
  scope: ExportScope;
  dateField: ExportDateField;
  subtasks: boolean;
  done: boolean;
  fields: ExportField[];
  comments: ExportComments;
  format: ExportFormat;
};

export const DEFAULT_CHOICES: ExportChoices = {
  scope: "open",
  dateField: "due",
  subtasks: true,
  done: true,
  fields: ALL_EXPORT_FIELDS,
  comments: "last",
  format: "xlsx",
};

const KEY = "tm_export_tasks";

/** As escolhas guardadas; valor corrompido ou campo que sumiu cai no padrão. */
export function readChoices(): ExportChoices {
  if (typeof window === "undefined") return DEFAULT_CHOICES;
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) ?? "null");
    if (!raw || typeof raw !== "object") return DEFAULT_CHOICES;
    const pick = <T,>(v: unknown, ok: readonly T[], fallback: T): T =>
      ok.includes(v as T) ? (v as T) : fallback;
    const fields = Array.isArray(raw.fields)
      ? ALL_EXPORT_FIELDS.filter((f) => raw.fields.includes(f))
      : DEFAULT_CHOICES.fields;
    return {
      scope: pick(raw.scope, ["open", "period", "panel"] as const, DEFAULT_CHOICES.scope),
      dateField: pick(raw.dateField, ["due", "created", "updated"] as const, "due"),
      subtasks: typeof raw.subtasks === "boolean" ? raw.subtasks : true,
      done: typeof raw.done === "boolean" ? raw.done : true,
      fields,
      comments: pick(raw.comments, ["none", "last", "all"] as const, DEFAULT_CHOICES.comments),
      format: pick(raw.format, ["xlsx", "csv"] as const, "xlsx"),
    };
  } catch {
    return DEFAULT_CHOICES;
  }
}

export function writeChoices(c: ExportChoices): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(c));
  } catch {
    // Sem persistência (modo privado): vale só nesta visita.
  }
}
