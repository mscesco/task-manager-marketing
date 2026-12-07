# Spec 068 — Modelos de tarefa

**Status:** aprovada por ela em 03/12/2026: decisões D1–D9 e as propostas P1–P8.

Pedido dela (03/12): a proposta 5 da conversa sobre o que estava "engessado" —
rotinas que se repetem (post de vestibular, evento, campanha) nascem sempre com
as mesmas subtarefas e os mesmos prazos, e hoje cada pessoa monta tudo à mão ou
duplica uma tarefa velha.

## Como é hoje

- **Duplicar** (`POST /tasks/{id}/duplicate`, `TaskService.duplicate`) copia
  título, descrição, links e, se pedido, a árvore de subtarefas com os
  responsáveis. A cópia nasce **sem datas** e na coluna inicial. É o que as
  pessoas usam como "modelo" hoje, e o motor dele é uma sequência de `create()`
  (path, depth, time, projeto e histórico certos).
- **Solicitação → tarefa** (`POST /solicitacoes/{id}/criar-tarefa`) cria uma
  tarefa com o título do pedido e o briefing como descrição, sem subtarefas.
- Toda tarefa tem de ter pelo menos um responsável (ADR 0031).
- Categoria, tag e status de projeto já são catálogos do time raiz, editados por
  quem tem `project.update` na raiz.

## Decisões (03/12)

1. **Só modelo de tarefa.** Modelo de projeto fica para uma spec depois, em cima
   desta.
2. **Catálogo próprio.** O modelo mora numa área separada, com tela própria.
   Ele **não é uma tarefa**: não aparece em quadro, busca, painel, aviso de prazo,
   arquivamento nem na API de tarefas.
3. **Do time raiz, editado como categoria.** Todo o time raiz e os subtimes usam
   os modelos; criar, editar e apagar fica com quem tem `project.update` na raiz.
4. **Prazos relativos, em dias corridos.** Cada tarefa e subtarefa do modelo pode
   ter "início: N dias" e "prazo: N dias", contados do dia de partida.
5. **Responsáveis padrão, sempre trocáveis.** O modelo pode trazer responsáveis
   padrão em cada tarefa e subtarefa. Ao criar, **em todo lugar** (Nova tarefa,
   triagem da solicitação e API), quem cria escolhe quem quiser, tarefa por
   tarefa, e os padrões só valem se não forem trocados. Onde não há ninguém,
   entra quem está criando.
6. **Três lugares para usar:** o modal de **Nova tarefa** ("Usar modelo"), as
   **Solicitações** (cada formulário pode apontar um modelo) e a **API/n8n**.
7. **"Salvar como modelo"** no detalhe da tarefa, ao lado de "Duplicar", além de
   criar do zero no catálogo.
8. **O dia de partida é o dia da criação**, e no modal dá para trocar (ex.: a
   data do evento), recalculando tudo.
9. **Pessoa que não alcança mais o time some sozinha do modelo** (desativada ou
   fora do time raiz): ela não aparece no modelo, sem aviso nem marca.

## Propostas aprovadas

- **P1 — Onde fica o catálogo:** uma página **Modelos** (`/modelos`), com link
  na barra lateral logo abaixo de "Quadros" e um atalho "Gerenciar modelos" no
  próprio "Usar modelo". Mostra os modelos do time ativo.
- **P2 — O que o modelo guarda:** nome (o que aparece na lista de modelos),
  título da tarefa, descrição, links, prazos relativos, responsáveis e a árvore
  de subtarefas (cada uma com título, descrição, prazos e responsáveis). **Não
  guarda** projeto, quadro, coluna nem time: isso é de onde a tarefa nasce, e é
  escolhido no modal como numa tarefa nova (a coluna é a inicial do quadro).
- **P3 — Como o servidor guarda a árvore:** num campo JSON do modelo, validado
  na entrada (uma árvore só, com limites). Basta, porque o modelo só é lido
  inteiro. A D9 sai daqui: toda leitura e todo uso do modelo filtram os
  responsáveis pelo alcance de hoje (pessoa nunca é apagada, só desativada), e o
  próximo salvamento grava a lista já limpa.
- **P4 — Limites:** até 100 tarefas por modelo (contando subtarefas), 5 níveis
  e prazo relativo de 0 a 365 dias. Os números são meus, para o modelo não virar
  um pedido gigante; ajustáveis.
- **P5 — "Salvar como modelo":** as datas viram dias contados **do início da
  tarefa principal** (ou do dia em que ela foi criada, se não tiver início).
  Subtarefas arquivadas ou apagadas ficam de fora. O modelo abre para revisar
  antes de salvar.
- **P6 — Solicitação com modelo:** a tarefa leva o **título do pedido**, a
  **descrição do pedido seguida da do modelo**, as subtarefas e os prazos do
  modelo (contados do dia em que se cria a tarefa). Na triagem, a tela mostra a
  árvore com os responsáveis padrão de cada tarefa, para trocar (D5). O modelo tem de ser do mesmo time raiz do formulário; apagar o modelo
  solta o formulário (ele volta a criar tarefa simples).
- **P7 — Editar o modelo não mexe nas tarefas já criadas** com ele. A tarefa não
  guarda de qual modelo veio (sem vínculo, sem "atualizar a partir do modelo").
- **P8 — Avisos:** cada designação gera o aviso de sempre, como ao duplicar com
  responsáveis.

## O que entrega

**Catálogo (`/modelos`)**
- Lista dos modelos do time raiz ativo, com busca por nome.
- Criar e editar: nome, título, descrição (o mesmo editor da tarefa), links,
  início e prazo relativos, responsáveis e a árvore de subtarefas (adicionar,
  reordenar, aninhar, remover). Prévia das datas "se criado hoje".
- Apagar, com confirmação. Se algum formulário aponta o modelo, a confirmação diz
  quais.

**Nova tarefa → "Usar modelo"**
- Escolhe o modelo; o modal preenche título, descrição, links e responsáveis e
  mostra a árvore com as datas calculadas a partir do dia de partida.
- Dá para trocar o dia de partida (recalcula tudo), mudar datas, responsáveis e
  títulos de cada uma, e desmarcar subtarefas que não se aplicam.
- Criar faz tudo numa transação só: ou nasce a árvore inteira, ou nada.

**Detalhe da tarefa → "Salvar como modelo"** (P5).

**Formulário de solicitação** ganha o campo "Modelo da tarefa" (opcional), usado
pelo "Criar tarefa" da triagem (P6).

## Servidor

- Tabela `task_template` (time raiz, nome, árvore em JSON, quem criou, datas),
  no padrão dos catálogos do time raiz. `solicitation_form.task_template_id`
  opcional, com `ON DELETE SET NULL`.
- Rotas `/task-templates`: listar, ler, criar, editar, apagar, e
  `POST /task-templates/from-task/{task_id}` (o "Salvar como modelo", que devolve
  o rascunho sem gravar).
- `POST /tasks/from-template`: `template_id`, `team_id` (obrigatório: é ele que
  diz quem alcança a tarefa), `board_id`, `project_id`, `base_date` (opcional,
  padrão hoje) e, opcionalmente, a árvore revisada (títulos, datas e
  responsáveis de cada tarefa). Sem ela, valem os padrões do modelo, só com quem
  enxerga o time; `assignee_ids` troca os da tarefa principal. Escolha explícita
  de quem não alcança é recusada (422) e nada nasce. Reaproveita
  o motor do Duplicar (`create()` em sequência), agora com datas.
- `POST /solicitacoes/{id}/criar-tarefa` passa a aplicar o modelo do formulário,
  se houver.
- Matriz de permissões e guardião de rotas de escrita atualizados; guia da API
  ganha o exemplo do `from-template`.
- **Migration aditiva** (tabela nova e coluna nula no formulário): pode ir antes
  do código.

## Fatias (um commit cada, um PR só saindo de `main`)

- **A — servidor do catálogo:** tabela, migration, rotas CRUD, validação da
  árvore e dos limites, permissões.
- **B — criar a partir do modelo:** `POST /tasks/from-template` (datas,
  responsáveis fora do alcance, transação única) e o "Salvar como modelo".
- **C — tela do catálogo:** `/modelos`, editor da árvore, link na barra lateral.
- **D — usar o modelo:** "Usar modelo" no modal de Nova tarefa e "Salvar como
  modelo" no detalhe.
- **E — solicitações:** campo no formulário e o "Criar tarefa" com modelo.

Cada fatia de tela é conferida no navegador nos dois temas, em 375, 768 e
1024 px.

## Fora

- Modelo de projeto (projeto com várias tarefas).
- Dias úteis e feriados.
- Tarefa recorrente ("criar todo dia 1º"): é agendamento, não modelo.
- Vínculo entre a tarefa e o modelo de onde veio, e atualização em massa.
- Campos personalizados no modelo (dependem das propostas 2 e 3, ainda em
  planejamento).
