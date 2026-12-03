# Spec 067 — Visualizações de tarefa: Lista, Calendário e Cronograma

**Status:** aprovada por ela em 03/12/2026: decisões D1–D5 e as propostas P1–P7.

Pedido dela (03/12): ver as tarefas de outras formas além do kanban, como no
ClickUp e no Runrun.it.

## Como é hoje

- O quadro (`web/components/Board.tsx`) só tem kanban. Ele é o mesmo
  componente no Quadro geral, na lente de subtime, no quadro avulso e na aba
  "Quadro" do projeto (`app/projetos/[id]/page.tsx`).
- Minhas tarefas tem **lista** (agrupada por prazo) e **kanban**, com a escolha
  guardada só na sessão.
- A Base tem calendário (`components/bases/CalendarioDaBase.tsx`, 181 linhas,
  arraste nativo para mudar a data), com barra de visões
  (`BarraDeVisoes.tsx`).
- A tarefa já tem `start_date`, `due_date` e `due_time`, e o `PATCH` já os
  aceita. **Nenhuma rota nova é necessária para mudar datas.**
- O quadro carrega até 1000 tarefas, das quais a maioria é subtarefa e só a
  principal vira card (web/AGENTS.md).

## Decisões (03/12)

1. **Três visualizações novas: Lista, Calendário e Cronograma (Gantt).**
2. **Aparecem nos quadros, em Minhas tarefas e na página do projeto**, numa
   troca *Kanban | Lista | Calendário | Cronograma* no topo. Como a página do
   projeto usa o mesmo `Board`, ela recebe as visualizações junto com o quadro.
3. **Arrastar muda as datas, para quem pode editar a tarefa.** No calendário,
   arrastar muda o prazo. No cronograma, arrastar a barra move início e prazo
   juntos, e puxar uma ponta muda só aquela data.
4. **Tarefas sem data aparecem num painel lateral "Sem data"**, de onde podem
   ser arrastadas para um dia. No cronograma, tarefa só com prazo aparece como
   marco de um dia.
5. **A escolha fica guardada por pessoa e por tela, no navegador.** Cada
   quadro, Minhas tarefas e cada projeto abrem na última visualização usada
   ali. Num aparelho novo, abre no Kanban. Sem migration.

## Propostas aprovadas

- **P1 — Os filtros do quadro valem em todas as visualizações** (pessoa,
  escopo interno ou compartilhado na lente de subtime, busca). Trocar de
  visualização não perde o filtro.
- **P2 — Subtarefa:** na Lista, abre e fecha debaixo da principal, carregada
  ao abrir (`listarFilhas`, como o quadro já faz). No Calendário e no
  Cronograma, subtarefa com data própria aparece com o caminho
  (`Campanha › Instagram`), e um botão "Mostrar subtarefas" vem desligado por
  padrão.
- **P3 — Colunas da Lista:** título, coluna (nome e cor), responsáveis,
  início, prazo e projeto. Ordena por qualquer uma delas clicando no
  cabeçalho. Agrupar por coluna fica ligado por padrão.
- **P4 — Teclado:** o arraste é um atalho. O caminho por teclado é abrir a
  tarefa (Enter) e mudar a data no detalhe, que já existe. Fica na mesma
  "violação aceita" do arraste do kanban (web/AGENTS.md §1), registrada lá.
- **P5 — Celular (375 px):** Lista e Calendário funcionam (o calendário vira
  semana). O Cronograma mostra "abra no computador", como as telas de
  configuração da Spec 063. No tablet (768 e 1024), todas funcionam.
- **P6 — Cronograma:** zoom de semana e de mês, uma linha por tarefa
  principal, a linha de "hoje" marcada, e cor da barra igual à da coluna.
- **P7 — Recusa de data:** arrastar o prazo para antes do início, ou o início
  para depois do prazo, não grava e mostra o motivo (a mesma regra do
  detalhe).

## O que entrega

- **Troca de visualização** no topo do `Board` e de Minhas tarefas, no lugar
  da troca lista/kanban de Minhas tarefas.
- **Lista:** tabela ordenável, com o detalhe abrindo ao clicar, como o card.
- **Calendário:** mês e semana pelo prazo; tarefa com início e prazo aparece
  como faixa; o painel "Sem data" fica ao lado. Aproveita o que der do
  `CalendarioDaBase` (grade do mês, arraste nativo) e mantém o aviso de prazo
  com as cores que o card já usa.
- **Cronograma:** barras do início ao prazo, arrastáveis, com o painel "Sem
  data".

## Servidor

- **Sem migration e sem rota nova**, se a listagem que o quadro usa já trouxer
  `start_date` e `due_date` (conferir na fatia A). Se faltar um filtro por
  período para o calendário não carregar o quadro inteiro, ele entra na fatia
  B com teste HTTP.

## Fatias (um commit cada, um PR só saindo de `main`)

- **A — troca de visualização + Lista:** nos quadros, no projeto e em Minhas
  tarefas, com a escolha guardada (D5).
- **B — Calendário:** com arraste e o painel "Sem data".
- **C — Cronograma:** com arraste das barras e das pontas.

Cada fatia é conferida no navegador nos dois temas, em 375, 768 e 1024 px.
O arraste não roda em jsdom: a conferência dele é na tela.

## Fora

- Dependência entre tarefas ("B só começa quando A termina") e caminho
  crítico no cronograma.
- Visualização salva e compartilhada pelo time (com nome, filtros e ordem
  gravados no servidor), como as visões da Base.
- Horas trabalhadas.
- Arrastar entre colunas na Lista.

## Ordem em relação à 066

Esta spec mostra a coluna (nome e cor) na Lista e no Cronograma, e a 066 tira
o rótulo fixo de status das telas. Se a 066 for primeiro, a 067 já nasce lendo
a coluna. Se a 067 for primeiro, ela também deve ler a coluna, e não
`lib/status.ts`.
