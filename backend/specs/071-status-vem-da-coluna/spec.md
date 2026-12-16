# Spec 071 — O status vem da coluna

**Status:** implementada em 16/12/2026. É a parte 1 da varredura de legado de 16/12.

## Por quê

A tarefa guardava duas vezes a mesma informação: a coluna (`column_id`) e o
status antigo (`task.status`, oito valores fixos). O projeto também: o status
escolhido (`status_id`) e o status antigo (`project.status`). Todo caminho que
movia uma tarefa tinha de gravar os dois juntos, e o invariante 3 vigiava se
algum esquecia.

## Decisões dela (16/12)

- O quadro fica **igual**: as mesmas colunas e os mesmos nomes. "Aprovação
  Externa" e "Aprovação Interna" continuam sendo colunas "em andamento".
- Há integrações em uso pelas chaves de API (5 ativas). O `status` não some de
  uma vez: ele continua na API, calculado, e marcado para sair. Ela avisou os
  donos das chaves em 16/12.

## O que muda

- **Banco:** as colunas `task.status` e `project.status` saem na migration
  `0043`. Ela roda **depois** do código.
- **Backend:** os dois passam a ser calculados em SQL (`column_property` em
  `app/db/models/operational.py`). Primeiro vale a ponte (`legacy_status`) da
  coluna ou do status do projeto; sem ponte, vale o padrão do significado:
  - tarefa: OPEN → BACKLOG, IN_PROGRESS → IN_PROGRESS, DONE → COMPLETED,
    CANCELLED → CANCELLED;
  - projeto: OPEN → PLANNING, IN_PROGRESS → ACTIVE, DONE → COMPLETED,
    CANCELLED → CANCELLED.

  É a mesma regra que já gravava o valor, então nada muda para quem lê. Antes de
  rodar a `0043` em produção, a conferência no Adminer tem de dar 0 e 0 (está no
  roteiro de deploy).
- **API:**
  - `POST /tasks` aceita `column_id`, a coluna onde a tarefa nasce. `status` e
    `column_id` juntos dão 422, como no PATCH.
  - O `status` de tarefa e de projeto continua na entrada, na saída e no filtro,
    marcado como "vai sair" na Referência e no OpenAPI.
- **Front:** não lê nem manda mais `status`.
  - A cor das pílulas vem da cor da coluna (`corDeTextoDaColuna`).
  - A cascata otimista olha o significado da coluna.
  - "Reativar", em Arquivadas, devolve a tarefa para a coluna aberta padrão do
    quadro dela.
- **Invariante 3:** passa a conferir que a ponte da coluna e o significado dela
  concordam, porque o `status` da API sai da ponte.

## Fica para depois

Tirar o `status` da API, junto com a ponte `legacy_status` e o ENUM antigo,
quando ninguém mais usar. Antes disso:

- ver o uso das chaves;
- revisar o mover de quadro, que ainda casa as colunas pela ponte;
- revisar o histórico, que ainda registra "status".
