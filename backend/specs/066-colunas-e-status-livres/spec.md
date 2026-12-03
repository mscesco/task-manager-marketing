# Spec 066 — Colunas e status livres

**Status:** aprovada por ela em 03/12/2026: decisões D1–D7 e as propostas P1–P5.

Pedido dela (03/12): tirar o que é "engessado" no estado das tarefas e dos
projetos. A coluna do quadro passa a ser a única verdade do estado da tarefa,
e cada time raiz define os status dos seus projetos.

## Como é hoje

- **A escrita já é pela coluna.** `PATCH /tasks/{id}` aceita `column_id`, e o
  `status` é derivado: pela ponte (`legacy_status`) quando a coluna tem, pela
  semântica quando não tem (ADRs 0036, 0041, 0042). Status sem coluna no
  quadro cai na coluna alvo da semântica, e isso já vale até no
  `default_board_and_column_for_status` (`board_repository.py:35`).
- **O que trava:** as 8 colunas do Quadro geral **não podem ser apagadas**
  (`BoardService._assert_ponte_sobrevive`, `board_service.py:877`). A trava
  existia porque a criação de tarefa de topo procurava só pela ponte, mas essa
  busca já tem a semântica como alternativa.
- **As telas que juntam quadros** mostram e filtram pelos 8 status fixos de
  `web/lib/status.ts`: Minhas tarefas (chips de status), Arquivadas, Projetos,
  `TeamDashboard`, `ResumoDoProjeto`, `TaskCard`, `TaskDetail`.
- **Projeto** tem `status` num ENUM fixo de 5 (`ProjectStatus`). Só
  `COMPLETED` tem efeito: grava `completed_at` (`project_service.py:131, 247`).
  O resto é rótulo.
- Já existem **regras de sobrevivência**: apagar coluna pede destino para as
  tarefas e não deixa o quadro sem o último alvo `OPEN`/`DONE`
  (`_assert_semantica_sobrevive`).

## Decisões (03/12)

1. **Toda coluna pode ser apagada, inclusive as 8 do Quadro geral.** Ao
   apagar, a pessoa escolhe para onde vão as tarefas, como já acontece nos
   quadros avulsos. Um status sem coluna cai na coluna alvo do mesmo
   significado (ADR 0042).
2. **As telas que juntam quadros agrupam e filtram pelos 4 significados**:
   *A fazer*, *Fazendo*, *Feito*, *Cancelado*. Cada card mostra o nome da
   coluna de origem (Minhas tarefas já mostra `Quadro · Coluna`).
3. **O status do projeto passa a ser por time raiz.** Cada time raiz cria,
   renomeia, colore, reordena e apaga os seus status.
4. **Cada status de projeto carrega um dos 4 significados**, como a coluna. O
   significado *Feito* é o que grava `completed_at`. Cada time raiz começa com
   os 5 de hoje, já classificados (tabela abaixo).
5. **Quem edita os status de projeto é quem edita categoria e tag:** quem tem
   `project.update` no time raiz (`project_labels_router.py`). Nenhuma
   permissão nova.
6. **`status` continua na API, como valor derivado**, na tarefa e no projeto.
   Ele continua sendo devolvido e aceito; na escrita, cai na coluna (ou no
   status de projeto) correspondente. A API ganha filtro por coluna e por
   significado. O n8n e quem já tem chave (Spec 065) não quebram.
7. **Nada muda na criação dos quadros:** o primeiro time raiz (o do
   workspace) nasce com 8 colunas e os seguintes nascem com 4, como já
   acontece. Corrigida em 03/12: a pergunta original dizia, errado, que todo
   time raiz novo nascia com 8.

### Os 5 status de projeto iniciais

| Hoje (`ProjectStatus`) | Nome | Significado |
|---|---|---|
| `PLANNING` | Planejamento | A fazer (alvo) |
| `ACTIVE` | Ativo | Fazendo (alvo) |
| `BLOCKED` | Bloqueado | Fazendo |
| `COMPLETED` | Concluído | Feito (alvo) |
| `CANCELLED` | Cancelado | Cancelado (alvo) |

## Propostas aprovadas

- **P1 — Regra de sobrevivência igual à das colunas:** o time raiz não fica
  sem pelo menos um status *A fazer* e um *Feito*, e apagar um status em uso
  pede para qual status os projetos vão.
- **P2 — Projeto novo nasce no status alvo de *A fazer*** do time raiz (hoje,
  Planejamento).
- **P3 — Mover projeto para outro time raiz:** o status vai para o status
  alvo do mesmo significado no destino, e a tela avisa antes. É a mesma
  lógica da coluna na Spec 062.
  Hoje não existe nenhum caminho que leve um projeto para outro time raiz
  (mover time só vale dentro da mesma árvore, e o time raiz não é removido).
  A regra vale quando esse caminho existir.
- **P4 — `status` derivado no projeto:** quando a criação ou o filtro vem
  pelo ENUM antigo (`status=ACTIVE`), o servidor procura primeiro o status com
  aquela ponte e, se não houver, o status alvo do significado. É a mesma ordem
  "ponte primeiro, semântica depois" das ADRs 0041 e 0042. Na leitura,
  `status` devolve a ponte ou, sem ponte, o padrão do significado
  (A fazer → `PLANNING`, Fazendo → `ACTIVE`, Feito → `COMPLETED`,
  Cancelado → `CANCELLED`).
- **P5 — Rótulos dos significados na tela:** *A fazer*, *Fazendo*, *Feito*,
  *Cancelado*. Se o front já usa outro nome (ADR 0040), fica o que já existe.

## O que entrega

**Tarefa**
- Apagar qualquer coluna do Quadro geral, com o mesmo modal de destino dos
  quadros avulsos.
- Minhas tarefas, Arquivadas, Projetos, painel do time e resumo do projeto:
  chips e agrupamento pelos 4 significados; card e detalhe mostram o **nome e a
  cor da coluna** no lugar do rótulo fixo do status.
- `web/lib/status.ts` deixa de ser a fonte do rótulo e da cor da tarefa;
  continua apenas onde ainda for preciso traduzir o `status` derivado.

**Projeto**
- Na tela de categorias e tags do time raiz, uma terceira lista: **Status**,
  com nome, cor, significado e ordem.
- O seletor de status do projeto, a lista de projetos e o filtro passam a ler
  os status do time raiz do projeto. Telas que juntam projetos de várias raízes
  filtram pelos 4 significados (mesma regra da D2).

## Servidor

- Sai `_assert_ponte_sobrevive`. Ao apagar uma coluna com ponte, as tarefas
  passam pelo `TaskService.update`, como já acontece, e o status é reescrito
  pela coluna de destino.
- `GET /tasks` ganha `semantic=` (repetível) e `column_id=`. `status=`
  continua valendo.
- Tabela nova `project_status_option` (time raiz, nome, cor, significado,
  posição, alvo, ponte com o ENUM antigo), no padrão de `ProjectCategory`.
  `project.status_id` aponta para ela.
- Rotas `/project-statuses` no padrão de `/project-categories`, com o
  `DELETE` recebendo o destino.
- A criação de time raiz semeia os 5 status, junto com o quadro padrão
  (mesmo invariante de "time raiz não nasce sem quadro").
- `project.status` (ENUM) continua sendo gravado, derivado, enquanto houver
  leitor dele (API, n8n). Ele não é removido nesta spec.

**ADR novo:** 0043 — a ponte deixa de ser obrigatória no Quadro geral; e o
status de projeto segue o mesmo modelo da coluna. Supersede apenas o trecho da
0033 que fazia da ponte uma garantia.

## Migrations e deploy

- **0039, antes do código:** cria `project_status_option`, semeia os 5 status
  em cada time raiz, cria `project.status_id` **nulo** e preenche pela ponte.
  O código antigo ignora a coluna nova.
- **Código.**
- **0040, depois do código:** preenche de novo o que nasceu no intervalo e
  passa `status_id` para `NOT NULL` com FK.

## Fatias (um commit cada, um PR só saindo de `main`)

- **A — tarefa, servidor:** sai a trava da ponte; filtros `semantic` e
  `column_id`; testes de cada caminho (apagar coluna com ponte, criar tarefa
  com `status` sem coluna, n8n criando com `status=PLANNED` depois de
  "Planejado" apagado).
- **B — tarefa, tela:** apagar no Quadro geral; chips e rótulos pelos 4
  significados nas telas que juntam quadros. Conferido no navegador, nos dois
  temas.
- **C — projeto, servidor:** 0039, modelo, rotas, semeadura, `status`
  derivado, 0040. Testes HTTP das rotas novas e drift de migration.
- **D — projeto, tela:** lista de status no catálogo do time raiz, seletor e
  filtros. Conferido no navegador, nos dois temas.

## Fora

- Remover o ENUM `task_status` ou `project_status` do banco (Postgres não
  remove valor de ENUM; o campo derivado fica).
- Campos personalizados na tarefa, e ligar tarefa e quadro a uma Base
  (propostas 2 e 3, que ela quer planejar com calma).
- Modelos de tarefa e de projeto (proposta 5, próxima spec).
- Transições obrigatórias entre colunas ("só vai para Feito passando por
  Aprovação").
