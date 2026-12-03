# Requisições

Backlog de pedidos do usuário, numerados. Status: `registrada`, `em andamento`, `PR aberto`, `entregue`.

## 1. Editar avulso dentro do torneio amistoso

- **Data:** 2026-12-03
- **Status:** em andamento (implementada na branch `feat/edit-guest-athlete`; PR a abrir)
- **Texto do usuário:** "em torneios amistosos permita a edição do nome e etc de atletas avulsos dentro do próprio campeonato, ao editar ele edita aquela informação para todos os outros (caso uma edição resulte no mesmo nome de outro atleta ele assimila)."
- **Decisões (2026-12-03):**
  - Campos editáveis: nome, ano de nascimento e gênero.
  - Gênero incompatível com a categoria (homem em categoria feminina e vice-versa): a inscrição fica destacada no campeonato, avisando que o gênero não confere.
  - Nome igual ao de outro avulso (mesmo gênero e federação): pede confirmação, num pop-up com os dados do atleta que será mesclado.
  - Nome igual ao de atleta cadastrado: oferece juntar a ele, com a mesma confirmação (reaproveita `POST /athletes/:id/merge`).

## 2. Separar atletas do mesmo clube no sorteio

- **Data:** 2026-12-03
- **Status:** em andamento (branch `feat/draw-club-separation`, PR a abrir)
- **Texto do usuário:** "Preciso que adicione no sorteio niveis de semelhança, no caso para não caírem atletas de mesmo clube um contra o outro em grupos pequenos ou chaves"
- **Decisões (2026-12-03):**
  - Melhor esforço: separa o máximo possível e nunca bloqueia o sorteio.
  - Só clube (atual do atleta; dupla: qualquer um dos dois). Os "graus de proximidade" ficaram em ligado/desligado.
  - Vale em chave, grupos e suíço (1ª rodada); ligado por padrão, desmarcável no sorteio.

## 3. Agenda por fase, com formato de pontuação por fase

- **Data:** 2026-12-03
- **Status:** em andamento (parte A, pontuação por fase: branch `feat/round-scoring`; parte B, agenda: branch `feat/schedule-options`)
- **Texto do usuário:** "Agora preciso que seja possível gerar agendas para cada tipo de fase de grupo, num geral mais opções para agendas. Principalmente por exemplo uma fase de grupos numa pontuação 1 set de 21 pontos e depois viram 3 sets de 15 pontos. A mecânica tem que conseguir compreender isso"
- **Decisões (2026-12-03):**
  - Pontuação por rodada, na categoria: grupos, oitavas, quartas, semifinal e final podem ter pontuação própria. Padrão: todas seguem a pontuação da categoria (sem mudar nada); a troca é opcional.
  - Duração da partida estimada pela pontuação da rodada e ajustável na tela de gerar agenda.
  - Opções de agenda: gerar só uma fase ou categoria, pausas (almoço) no dia, eliminatória só depois dos grupos, quadras por categoria.
  - "Eliminatória só depois dos grupos": já é inerente, porque a eliminatória só existe depois que os grupos terminam; não ganhou opção própria.
