# Spec 069 — Calendário e cronograma mais informativos

**Status:** aprovada por ela em 03/12/2026: decisões D1–D4 e as propostas P1–P8.

Pedido dela (03/12), depois de ver a 067 no ar no dev: "tudo tá muito básico e
enxuto". No calendário, os cartões do dia são pequenos demais para entender. No
cronograma, a barra é fina e muda (sem título), o marco é só um losango e a linha
do tempo deixa um vazio à direita.

## Como é hoje (Spec 067)

- **Calendário** (`components/Calendario.tsx`, `CalendarioDeTarefas.tsx`): só mês;
  célula baixa, cartão de uma linha em `text-xs`, cortado. Tarefa de vários dias
  repete o cartão em cada dia. Sem limite por dia: o dia cheio estica a semana.
- **Cronograma** (`components/CronogramaDeTarefas.tsx`): barra de 20 px sem texto,
  marco em losango sem nome, coluna de títulos fixa em 260 px só com o título,
  janela de 28 dias (semanas) ou 91 (meses) com largura fixa por dia.

## Decisões (03/12)

1. **Calendário:** cartão maior no dia, visão de semana (alternar Mês | Semana) e
   prévia ao passar o mouse. A faixa contínua para vários dias **não** entra: o
   cartão continua repetido em cada dia.
2. **Cronograma:** barra informativa, linha do tempo ocupando a tela toda e coluna
   de títulos mais rica. Subtarefas continuam no botão "Mostrar subtarefas".
3. **Agrupar por**, escolhido na tela: nenhum, coluna, responsável ou projeto. Cada
   grupo é uma faixa com título que recolhe. A escolha fica guardada no navegador,
   como a visualização.
4. Só front: os dados já vêm na listagem (`subtask_total`, `subtask_done`,
   `assignee_ids`, `project_id`). Sem migration.

## Propostas aprovadas

**Calendário**
- **P1 — Cartão:** título em até 2 linhas, bolinha com a cor da coluna, avatar do
  primeiro responsável (com "+1" se houver mais) e a cor de aviso de prazo na borda
  esquerda. Tarefa concluída ou cancelada fica esmaecida.
- **P2 — Limite por dia:** no mês, até 3 cartões por dia; o resto vira "+N mais",
  que abre a lista do dia num painel ancorado (dali se abre a tarefa e se arrasta).
  Na semana, sem limite: a coluna rola.
- **P3 — Semana:** 7 colunas altas (segunda a domingo), mesmas setas e "Hoje", o
  dia de hoje destacado. Arrastar entre dias funciona como no mês. No celular a
  semana já é lista (067) e continua assim; a troca Mês | Semana não aparece lá.
- **P4 — Prévia:** ao parar o mouse ~400 ms (ou focar pelo teclado) no cartão, um
  balão com título, coluna, projeto, responsáveis, início e prazo e "3 de 5
  subtarefas". Some ao sair; não aparece durante o arraste nem no toque.

**Cronograma**
- **P5 — Barra:** 28 px de altura, título dentro da barra (cor do texto calculada
  para contraste com a cor da coluna); barra curta demais põe o título à direita,
  fora dela. Avatar do responsável na ponta. Progresso das subtarefas como parte
  mais escura da barra (`subtask_done / subtask_total`). Marco: losango com o nome
  ao lado.
- **P6 — Largura:** a janela mede a largura disponível e calcula quantos dias
  cabem: semanas ≈ 36 px por dia, meses ≈ 12 px; nunca menos que 4 semanas. Fins
  de semana sombreados; "Hoje" com rótulo no topo da linha.
- **P7 — Coluna de títulos:** título, avatar do responsável, prazo curto
  ("12/12") e a bolinha da coluna. Largura arrastável entre 200 e 480 px, guardada
  no navegador.
- **P8 — Agrupar:** seletor "Agrupar por" ao lado do zoom. Grupo por responsável
  repete a tarefa em cada responsável dela; "Sem responsável"/"Sem projeto" vão por
  último. Grupos recolhidos ficam guardados por tela.

## Ajustes na implementação

- A semana vai de domingo a sábado, como o mês já ia (a P3 dizia segunda a domingo).
- **Calendário: a tarefa aparece só no dia do prazo** (decisão dela, 03/12, depois de
  ver o cartão repetido em todos os dias do início ao prazo). Revoga a parte da D1
  que mantinha a repetição.
- **Cronograma cabe na tela** (pedido dela, 03/12): a linha do tempo ocupa
  exatamente a largura, sem rolar de lado; o quadro cabe na altura da janela e só a
  lista rola, com o cabeçalho das datas fixo.
- Abaixo de 1280 px o "Sem data" desce no calendário e vira uma faixa em cima no
  cronograma (para ele continuar cabendo na altura).
- Nos meses do cronograma, sem sombra de fim de semana (viraria listras finas).

Pedidos dela nos testes de 07/12:

- **Calendário na altura da tela:** na semana, as colunas vão até o fim da tela; no
  mês, as linhas dividem a altura sem ficar menores que 3 cartões e mostram mais
  cartões quando cabem. A medida se refaz quando algo aparece acima (pastilhas de
  filtro, meta do projeto).
- **Cronograma rola de lado:** trackpad ou Shift + roda andam os dias, sem as setas.
- **"Mostrar subtarefas"** vira "Ocultar subtarefas" quando elas estão à vista.
- **Lista:** clicar em qualquer lugar da linha abre a tarefa; só a seta das
  subtarefas não.
- **Visualização e time viram menus** (`MenuDeEscolha`), no lugar dos quatro botões
  e do `<select>`, logo depois da busca, no quadro e em Minhas tarefas.
- **Minhas tarefas filtra pelas colunas reais** (nome e cor), não pelos quatro
  significados: as do quadro geral do time, na ordem dele, e depois as de outros
  quadros onde a pessoa tem tarefa; colunas de mesmo nome viram uma pílula só.
  Concluídas começam escondidas; a escolha fica no navegador.
- **"Mostrar" de Minhas tarefas aceita várias escolhas** (designadas, que criei, que
  sigo). Padrão: designadas e seguidas, então a tarefa que a pessoa só criou para
  outra não aparece até marcar "Que criei". A escolha fica no navegador.

## Fatias (um commit cada, um PR só saindo de `main`)

- **A — calendário:** cartão (P1), limite por dia e "+N mais" (P2), visão de
  semana (P3).
- **B — prévia** (P4), usada pelo calendário e pela barra do cronograma.
- **C — cronograma:** barra (P5), largura (P6), coluna de títulos (P7).
- **D — agrupar** (P8).

Cada fatia conferida no navegador nos dois temas, em 375, 768, 1024 e 1440 px,
com o conjunto "[teste 068]" do dev (vários cartões no mesmo dia, faixas longas,
marcos, atrasada, concluída).

## Fora

- Faixa contínua de vários dias no calendário (D1).
- Seta de subtarefas por tarefa no cronograma (D2).
- Dependência entre tarefas, caminho crítico, visão de dia/hora.
