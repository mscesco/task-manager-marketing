# 0043 — Toda coluna pode ser apagada, e o status de projeto segue o modelo da coluna

## Status

Accepted — 03/12/2026. Supersede o trecho da **0033** que fazia da ponte
(`legacy_status`) uma garantia no quadro geral. A 0041 e a 0042 continuam valendo.

## Contexto

As 8 colunas do quadro geral não podiam ser apagadas, porque a criação de
tarefa de topo procurava a coluna só pela ponte. Desde a 0042, essa busca cai no
alvo da semântica quando a ponte não existe, e a trava tinha perdido o motivo.

O status de projeto era um ENUM fixo de 5 valores, igual para todos os times, e
só `COMPLETED` tinha efeito (`completed_at`).

## Decisão

- **Coluna:** nenhuma coluna tem trava por ser ponte. Ficam só as regras de
  sobrevivência: destino para as tarefas e não deixar o quadro sem alvo `OPEN`
  ou `DONE`.
- **Status de projeto:** tabela `project_status_option`, por time raiz, com nome,
  cor, `semantic` (as 4 da coluna), posição, alvo por semântica e ponte para o
  ENUM antigo. `project.status_id` aponta para ela.
- **O ENUM antigo continua, derivado** (`project.status`, `task.status`): a
  ponte primeiro, o padrão da semântica depois. A escrita por ele cai na ponte e,
  sem ponte, no alvo da semântica. API e n8n não quebram.
- `completed_at` do projeto segue a semântica `DONE`, não um valor do ENUM.

## Consequências

- O time raiz não fica sem status alvo de `OPEN` e de `DONE` (mesma regra da
  coluna).
- Time raiz novo nasce com os 5 status de hoje; a migration 0039 tem cópia dos
  padrões, com teste que confere.
- Ler `project.status` para decidir regra é erro: ele perde informação (um
  status criado como `IN_PROGRESS` vira `ACTIVE`). Regra lê a `semantic`.

## Alternativas consideradas

- **Remover o ENUM:** o Postgres não remove valor de ENUM, e o n8n e as chaves
  de API leem o campo. Recusada.
- **Status de projeto só como rótulo, sem semântica:** perderia `completed_at` e
  o filtro entre times. Recusada por ela em 03/12.
