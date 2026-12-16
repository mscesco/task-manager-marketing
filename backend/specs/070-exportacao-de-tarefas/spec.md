# Spec 070 — Exportação de tarefas personalizada

**Status:** aprovada e implementada em 07/12/2026 (fatias A e B).

Pedido de uma coordenadora (07/12): ela quer gerar os relatórios diários das
coordenadoras a partir do Oniros e usa a planilha do painel para isso. Faltam
campos (projeto, link, IDs, seguidores, descrição, comentários, criação e
atualização) e a opção de exportar todas as tarefas em aberto, ou um período que
ela escolher. Ela prefere CSV ou XLSX, com uma linha por tarefa.

Decisão de 07/12: a exportação fica no painel (tela inicial) e ganha **uma tela
própria**, onde se escolhem as tarefas, os campos e o formato.

## Como é hoje

- **Exportar** (`web/components/ExportMenu.tsx`) oferece PDF e "Planilha (Excel)".
  A planilha vem de `GET /dashboard/export`
  (`backend/app/modules/tasks/application/dashboard_export.py`) e tem quatro abas:
  Resumo, Gráfico, Tarefas e Carga.
- A aba Tarefas traz só **as tarefas que o painel contou**: prazo dentro do período
  (ou da semana, no "Agora"), mais as atrasadas. **Tarefa sem prazo nunca entra.**
  Colunas: título, estado, coluna, prioridade, prazo, hora, responsáveis e o título
  da tarefa principal.
- O período **já pode ser escolhido**: o seletor de período do painel vale também
  para a planilha. O "16/11 a 20/11" que ela viu é o padrão "Agora".
- A visibilidade já está certa: a consulta (`_dashboard_tasks`) usa a mesma lente
  da listagem, então ninguém exporta uma tarefa que não consegue abrir.

## Proposta

### P1 — Onde fica
No menu **Exportar** do painel entra uma terceira opção, "Exportar tarefas…",
que abre a tela `/inicio/exportar`. O time, o subtime, a pessoa e o período já
filtrados no painel chegam à tela pela URL. Subtime e pessoa aparecem como texto
("Recorte do painel"), sem seletor próprio: para mudá-los, volta-se ao Início. O
time muda pela barra, como no Início. A planilha atual do painel
(as quatro abas) **continua igual**, para seguir batendo com os números da tela.

### P2 — Quais tarefas
Escolha única:
1. **Todas em aberto** — coluna que não é concluída nem cancelada, sem
   arquivadas, **com qualquer prazo ou sem prazo**. É o padrão da tela.
2. **Por período** — de/até, com um seletor "pelo prazo" | "pela criação" |
   "pela última atualização". Entram também as concluídas, se estiverem no período.
3. **As do painel** — exatamente as que a planilha do painel traz hoje.

Mais duas caixas: "Incluir subtarefas" (marcada) e "Incluir concluídas" (só para
"Por período"; marcada). O período usa o mesmo seletor do Início; em "Por
período", "Agora" vale como "Esta semana".

### P3 — Campos
Caixas de seleção em grupos, todas marcadas no primeiro uso:

| Grupo | Campos |
|---|---|
| Identificação | ID da tarefa, link, título, ID da tarefa principal, título da tarefa principal, projeto, time |
| Situação | estado (no prazo / atrasada / concluída / sem prazo / bloqueada: aberta em coluna sem aviso de prazo, que não corre), coluna, prioridade |
| Datas | início, prazo, hora, criação, última atualização, conclusão |
| Pessoas | responsáveis, seguidores, quem criou |
| Conteúdo | descrição; comentários: **nenhum / o último / todos** |

- **Projeto:** o da tarefa; numa subtarefa sem projeto, o da tarefa principal.
  Uma tarefa fora de qualquer projeto sai em branco, porque o sistema permite isso.
- **Último comentário:** três colunas (texto, autor, data e hora).
- **Todos os comentários:** no XLSX, uma aba "Comentários" com uma linha por
  comentário (ID da tarefa, autor, data, texto), ligada à aba de tarefas pelo ID.
  O CSV só tem uma tabela, então lá "todos" junta os comentários numa célula, um
  por linha, no formato `[07/12/2026 14:30] Autor: texto`.
- **Descrição e comentários** saem como texto Markdown, do jeito que estão guardados.

### P4 — Formato
XLSX (padrão) ou CSV. Uma linha por tarefa, com colunas na ordem da tabela
acima. Nome do arquivo: `tarefas-<time>-<data>.xlsx`.

### P5 — Escolhas guardadas
O que ela marcou (tarefas, campos, formato) fica guardado no navegador, como a
visualização do quadro. Assim o relatório do dia seguinte é um clique.

### P6 — Backend
Uma rota nova, `GET /dashboard/export/tasks`, com os filtros do painel mais
`scope`, `start`, `end`, `date_field`, `subtasks`, `done`, `fields` (lista
fechada: um campo desconhecido devolve 422), `comments`, `format` e `origin`
(para o link; ver decisão 2). Parte da
mesma consulta-base do painel (`_dashboard_tasks`, lente e tenant iguais). Os
comentários apagados ficam de fora. Uma célula que comece com `=`, `+`, `-` ou
`@` é neutralizada também no CSV, como já se faz no XLSX.

Sem migration: todos os campos já existem (`Task`, `TaskWatcher`, `Comment`,
`Project`).

## Decisões (07/12)

1. **Só a tela.** Ela baixa o arquivo à mão; não há automação buscando. A chave
   de API (Spec 065) não entra.
2. **Endereço do link:** nem o backend nem o `.env` do front guardam o endereço
   do site, mas a tela sabe onde está (`window.location.origin`). O front manda
   esse endereço na chamada (`origin=`) e o backend só confere que é um
   `http(s)://host` sem caminho; com `CORS_ALLOW_ORIGINS` preenchido (produção),
   tem de ser uma dessas origens, senão 422. Sem variável nova, sem passo no deploy.
3. **CSV com `;` e BOM:** abre com acentos certos no Excel em português.

## Fatias

- **A — Backend:** rota, consulta com os campos novos, XLSX e CSV, testes HTTP
  (permissão, lista fechada de campos, neutralização de fórmula, subtarefa herda o
  projeto, tarefa sem prazo entra em "todas em aberto").
- **B — Front:** opção no menu Exportar, tela `/inicio/exportar`, escolhas
  guardadas, `*Corpo.test.ts` com a URL montada.
- **C — Conferência na tela**, nos dois temas e no celular.

Deploy: só código.
