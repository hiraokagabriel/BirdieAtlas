# BirdieAtlas — Progresso

> Atualizado em 02/12/2026.
> Regras e contratos: [`docs/ESPECIFICACAO_COMPLETA.md`](docs/ESPECIFICACAO_COMPLETA.md). Decisões do redesign: [`docs/REDESIGN.md`](docs/REDESIGN.md).
> Atualize este arquivo no PR que concluir ou abrir um item.
>
> **Diretriz (14/11/2026):** a versão online foi aprovada com custo zero e sem domínio próprio: plano em [`docs/PLANO_ONLINE.md`](docs/PLANO_ONLINE.md) (Vercel Hobby, Render Free, Neon Free). O atleta guarda só nome, ano de nascimento e dados esportivos. A identidade de usuário (Better Auth, no lugar do Clerk) é a **última** fase.

## Estado atual (03/12/2026)

Tudo mesclado até #172 (landing L1, L2 e L4 já na `main`); a L3 está na branch `feat/landing-l3`, ainda sem PR. Abaixo, só o que falta.

- **Landing: escolha lembrada sem flash (12/12/2026, branch `fix/landing-flash-restaurado`):** script inline em `(landing)/page.tsx` (`LANDING_CHOICE_SCRIPT`) põe `data-landing-choice` no `<html>`; `globals.css` esconde o `start` (`visibility: hidden`) e reserva a altura do estado restaurado (`reservedCardHeights`, `lib/landing.ts`); "← voltar" remove o atributo. Medido (375 e 1440 px, rede normal e lenta com CPU 6x, `athlete` e `member`): quadros com os botões do `start` visíveis 0 (antes: o primeiro frame inteiro) e CLS <= 0,0004 (antes 0,015 a 0,018). E2E novos em `landing.spec.ts` (JS atrasado em 1,5 s; atributo sobrando com storage limpo e navegação pelo app). Script e reserva só com 2+ perfis (`MIN_PROFILES_TO_RESERVE`); o efeito de restauração remove o atributo quando não há escolha válida. Não verificado no navegador pelo designer.
- **Landing L6 (12/12/2026, branch `feat/landing-l6`):** imagem Open Graph da raiz (`app/(landing)/opengraph-image.tsx`, reaproveita `FallbackCard`), `twitter:card` e teste E2E em `landing.spec.ts`. **Motion removido da landing:** todas as animações (A1 a A8) agora são CSS (`globals.css`, classes `ba-*`) com `useReveal` e `useInView` (`hooks/use-in-view.ts`, IntersectionObserver); `about-sections.tsx` virou Server Component e o guia monta 300 ms após "Sou atleta". Medição (375 px, CPU 4x, 4G lento): JS a mais +27,7 KB gz (era +74,7; meta 60: ok), LCP 1,2 s e CLS 0 ok; TBT ~219 ms na `/` e 233 ms com o guia (meta 200 **não atingida**, mas a referência `/p/fpb-sp` mede ~226 ms: limite do JS comum do portal; ver seção 9 do plano). Testes E2E novos em `landing.spec.ts` (revelar ao rolar, movimento reduzido, sem JS). A dependência `motion` ficou sem uso em `apps/web` (remoção do `package.json` pendente). Não verificado no navegador pelo designer.
- **Landing L3 (11/12/2026, branch `feat/landing-l3`):** "Acesso para membros BirdieAtlas" vira botão e transforma o cartão da `/` (`docs/PLANO_LANDING.md`, 5.3): "← voltar", "Escolha o seu perfil para entrar no painel.", lista de perfis (mesmo componente do caminho atleta, `components/landing/profile-picker.tsx`, com os estados carregando, erro, vazio e sucesso) levando a `/p/<slug>/admin` (tela de PIN), e "Criar perfil" no fim. `localStorage['birdie_landing_choice']` aceita `member`. O rodapé "Área do organizador" abre esse caminho e rola até o cartão. A lista "Escolha um perfil" abaixo do cartão (`profile-list.tsx`) foi removida; "Criar perfil" fica no cartão e na chamada final. E2E em `landing.spec.ts` e `profiles.spec.ts`; WCAG ganhou a `/` com o caminho de membros. Não verificado no navegador pelo designer. **Pendência:** a integração com o item 5 do `PLANO_FEEDBACK_CLIENTE.md` ("Administração" no cabeçalho público) ficou fora da L3 e segue aberta.
- **Menos leitura ao banco na página do jogador (12/12/2026, branch `perf/leituras-jogador`):** diagnóstico no painel do Supabase (egress 1,26 GB em 2 dias, 5 GB no ciclo): as consultas mais repetidas (inscrições, partidas, nomes e sets das 31 categorias, ~5 mil chamadas cada) vinham de `loadTournamentPlayers`/`loadPlayerSchedule` (`routes/players.ts`), fora do `CACHEABLE`. Novo `http/read-memo.ts` (`memoRead`: dado do torneio por 20 s, esvaziado por qualquer escrita, junto com o `read-cache`); o placar ao vivo continua lido a cada requisição; `matches` e `match_results` leem só as colunas usadas. Não feito: cache do `tenants` por slug (51 mil chamadas, pouco egress; ver comentário em `tenant.ts`) e medir o egress depois do deploy.
- **Guia do modo público na landing (11/12/2026, branch `feat/landing-guia-atleta`):** ao abrir "Sou atleta" aparece, abaixo do cartão, "Como usar o modo público" com quatro abas (busca, chave e jogos, ao vivo, ranking e pódio), vídeos `publico-*` via `LandingVideo` com fallback animado (`DemoSearch` nova). Só web, sem migration. Specs em `landing.spec.ts` e caso WCAG "com o guia". Pendente: conferir no navegador e gravar os vídeos.
- **Landing L5, exibição (11/12/2026, branch `feat/landing-l5`):** `LandingVideo` (`components/landing/landing-video.tsx`) com `webm` e `mp4`, `preload="none"`, play/pause por `IntersectionObserver`, capa e botão "Reproduzir" com movimento reduzido (hook `useReducedMotionAfterMount`) e fallback sem capa. Integrado em "O que faz" (`landing-fluxo`) e "Imagens e PDF prontos" (`landing-podio`); `landing-ao-vivo` não usado. E2E em `apps/e2e/tests/landing.spec.ts` com capas simuladas. Gravação dos arquivos e script: outro trabalho da L5.
- **Landing, vídeos do modo público (11/12/2026, branch `feat/landing-guia-atleta`):** o script de gravação ganha `publico-busca`, `publico-chave` e `publico-ao-vivo` (atleta, pai ou torcedor, sem admin; o operador do ao vivo age pela API) e a opção `--only` (`pnpm landing:videos --only publico-busca`), que não regrava fluxo e pódio. Pasta com cerca de 2,2 MB. Ainda não há componente que exiba os três vídeos.
- **Landing L5, gravação (11/12/2026, branch `feat/landing-l5`):** `pnpm landing:videos` (raiz; script em `apps/e2e/scripts/record-landing-videos.ts`) grava `landing-fluxo` e `landing-podio` no ambiente do E2E (banco `birdieatlas_e2e`, API 3201, web 3200; `E2E_SKIP_BUILD=1` reaproveita o build) com um perfil fictício ("Liga Aurora de Badminton") e converte com `ffmpeg` para webm VP9, mp4 H.264 e capa webp em `apps/web/public/landing/` (cerca de 614 KB). O `landing-ao-vivo` foi descartado. Precisa de `ffmpeg` no PATH e de Postgres; só tema claro. Regerar quando as telas gravadas mudarem.
- **Landing L4 (11/12/2026, branch `feat/landing-l4-como-funciona`):** os blocos de apresentação da `/` (`docs/PLANO_LANDING.md`, seção 6) trocam a frase provisória: "O que faz", "O que consegue fazer" (chave que se desenha, placar que soma pontos, ranking que troca posições e pódio, todos com dados fictícios e legenda "Exemplo com dados fictícios"), "Como é feito" (4 passos em sequência) e a chamada final ("Criar perfil" e "Ver um perfil de exemplo", `/p/fpb-sp`). Motion em `components/landing/about-*.tsx`; movimento reduzido mostra tudo já no estado final. Demonstração como componente animado, não vídeo: a L5 (vídeos) segue aberta, assim como L3 e L6.
- **UI do portal público (11/12/2026, branch `feat/ui-portal-publico`):** a Visão geral do torneio troca a grade de quatro cartões (categorias e atletas já estão no cabeçalho) por uma linha de andamento, e a agenda pública some com os filtros quando o torneio não tem partidas. O ranking público mostra a coluna Pontos no celular (o nome do perfil de origem quebra linha em vez de alargar a tabela) e leva Imprimir e Exportar CSV para depois da lista. Os jogos encerrados da agenda (Visão geral e aba Agenda, público e admin) mostram o placar por sets e o vencedor em negrito na própria linha, lidos de `GET /tournaments/:id/brackets` (só chaves publicadas). Atleta auditado sem mudança (a faixa de números segue o template `atleta`); falta o telão com partida ao vivo.
- **Performance pública e limite de anônimos (11/12/2026, branch `perf/web-cache-e-limite-anonimo`):** a API limita leituras de visitante anônimo no navegador (tem `Origin`, sem `Authorization`) a 300/min por IP (`ANON_READ_LIMIT_PER_MINUTE`; SSR e admin seguem em 3000) e responde as leituras públicas cacheáveis com `Cache-Control: public, max-age=5, stale-while-revalidate=15`; o web usa o cache de dados do Next por 20 s (`PUBLIC_REVALIDATE_S`, `apiFetch({ revalidate })`) nas leituras públicas do SSR, menos placar ao vivo e head-to-head; o E2E zera com `PUBLIC_REVALIDATE_S=0`. Limites: `Origin` é forjável (reforço: segredo do SSR) e o cache do web não é limpo por escritas (até 20 s de atraso). Falta medir em produção e a parte de UI/UX.
- **Avulsos: substituição e junção (08/12/2026, branch `feat/avulsos-substituicao-e-juncao`):** a busca de substituir atleta lista primeiro os inscritos no campeonato e inclui os avulsos; a lista colada reaproveita o cadastrado de mesmo nome e gênero em vez de criar avulso; `POST /athletes/guests/merge-duplicates` + botão "Juntar repetidos" em Atletas › Avulsos juntam os já repetidos. Inscrever ou substituir atleta junta sozinho o perfil gêmeo (`autoMergeTwins`). Sem migration. Pendente: planilha amistosa ainda só casa com avulsos; conferir no navegador.
- **Restauração, cópia e ocultar (08/12/2026, branch `feat/restauracao-duplicar-ocultar`):** migration `0027` (`tournaments.hidden`, `tournament_snapshots`); pontos de restauração (criar, listar, restaurar com ids mantidos, excluir), duplicar torneio (oculto, ids novos), importar dados de outro torneio e ocultar do público (404 para não admin; listas filtradas). Verificado contra um banco descartável (duplicar, importar e restaurar mantêm as contagens). Pendente: conferir as telas no navegador; torneio oculto ligado a ranking ainda conta nele; sem E2E.
- **Súmulas numeradas e em branco (08/12/2026, branch `fix/sumulas-numero-e-em-branco`):** na eliminatória a súmula traz o número do jogo ("Oitavas de final 3"; antes só a fase, e sem nomes não dava para distinguir) e o formulário "Súmulas em branco" gera súmulas numeradas de uma fase de uma categoria sem depender de sorteio (`?branco&fase&qtd`). A fila ganhou `stage`. Sem migration. Conferido no navegador (cópia do banco).
- **Súmulas de jogos não consolidados (08/12/2026, branch `feat/sumulas-nao-consolidadas`):** o filtro das súmulas ganha "Mostrar jogos não consolidados" (`?abertos=1`): `GET /tournaments/:id/live/queue?include=pending` traz as partidas com lado indefinido e a súmula sai com linhas em branco para preencher à caneta. Sem migration. Conferido no navegador (banco descartável).
- **Gestão de atletas (08/12/2026, branch `feat/gestao-atletas`):** Atletas ganha Editar e Excluir na ficha (com as inscrições do atleta), filtros (situação, clube, sem clube, sem ano, ordem), seleção com ações em lote (ativar, desativar, excluir) e aba Lixeira com Restaurar. Excluir recusa atleta com inscrição ativa ou ranking (`409 ATHLETE_IN_USE`). Sem migration. Conferido no navegador (banco descartável); spec WCAG verde. Pendente: juntar dois cadastrados repetidos (hoje só avulso → atleta).
- **Súmulas por intervalo (08/12/2026, branch `feat/sumulas-por-intervalo`):** `/t/[slug]/sumulas` aceita dia e intervalo de horário (`dia`, `de`, `ate`, fim exclusive) e imprime só as súmulas filtradas. Só web, sem migration. Conferido no navegador com a Copa Pinheiros (24 de 290 das 10:00 às 11:00).
- **Agenda por dia e rodada (08/12/2026, branch `feat/agenda-por-dia`):** `rounds` (final, semifinais, quartas, oitavas) e `singleDay` na agenda automática planejam só as rodadas escolhidas e só no dia de início; o que não cabe fica sem horário. Sem migration. Pendente: conferir no navegador.
- **Agenda sem horário e edição da eliminatória (07/12/2026, branch `feat/agenda-sem-horario-e-edicao-chave`):** `listOnly` na agenda automática lista as partidas pendentes só das categorias sem horário, sem gravar (caixa "Só listar as partidas, sem horário" no diálogo). Eliminatória de grupos: vagas mostram "1º do Grupo A" no lugar de "A definir" e o W.O. mostra BYE; `PUT /draws/:drawId/knockout/byes` ("Alterar W.O.") e `PUT /draws/:drawId/knockout/layout` ("Editar chave manualmente": botão de liberar, selects por lado, confirmação com antes riscado e depois), só antes de a eliminatória ter vaga, horário ou quadra. Sem migration. Pendente: conferir no navegador e criar E2E; edição manual só existe para grupos + eliminatória.
- **Edição da chave com horário (08/12/2026, branch `feat/editar-chave-com-horario`):** a edição manual e o W.O. passam a valer mesmo com horário/quadra na eliminatória (só vaga preenchida ou resultado bloqueiam; partida que vira W.O. perde o horário). O diálogo edita data/hora e quadra por partida e a confirmação avisa conflitos (`dryRun` na API: mais partidas que quadras, mesma quadra, vaga de grupo com jogo no mesmo horário). Os atletas da primeira fase não são conhecidos, então não há checagem por atleta. Pendente: conferir no navegador.
- **Agenda sem horário e edição da eliminatória (07/12/2026, branch `feat/agenda-sem-horario-e-edicao-chave`):** `listOnly` na agenda automática lista as partidas pendentes só das categorias sem horário, sem gravar (caixa "Só listar as partidas, sem horário" no diálogo). Eliminatória de grupos: vagas mostram "1º do Grupo A" no lugar de "A definir" e o W.O. mostra BYE; `PUT /draws/:drawId/knockout/byes` ("Alterar W.O.") e `PUT /draws/:drawId/knockout/layout` ("Editar chave manualmente": botão de liberar, selects por lado, confirmação com antes riscado e depois), só antes de a eliminatória ter vaga ou resultado. Sem migration. Pendente: conferir no navegador e criar E2E; edição manual só existe para grupos + eliminatória.
- **Filtros da agenda (04/12/2026):** busca por atleta, disciplina, categoria, situação, dia, horário, quadra, atalhos "Sem horário", "Próximas 2 h" e "Conflitos" (admin), filtros na URL (`lib/schedule-filters.ts`). O histórico está nas tabelas e no `git log`.

- **Remoção de horários em lote (05/12/2026, branch `feat/agenda-remocao-em-lote`):** caixa de seleção por partida pendente com horário, "Selecionar as filtradas" e "Remover horários (N)" na Agenda do admin; `POST /tournaments/:id/schedule/clear` (só pendentes; ao vivo e encerradas em `skipped`). Filtrar por categoria e selecionar apaga os horários só dela. Sem migration.
- **Disputa de 3º lugar (05/12/2026, branch `feat/disputa-terceiro-lugar`):** chaves de 4 a 8 inscritos ganham a partida de 3º lugar (padrão BWF; 9+ seguem com 3º/4º empatados). Sem migration. Chaves já sorteadas não mudam; sorteie de novo para ganhar a disputa.
- **Cancelar resultado (06/12/2026, branch `feat/cancelar-resultado`):** `DELETE /draws/matches/:matchId/result` e botão "Cancelar resultado" no diálogo "Editar resultado"; reaproveita `saveMatchResult` (`body` nulo). Sem migration.
- **Duração da partida opcional (06/12/2026, branch `fix/duracao-partida-opcional`):** `matchMinutes` opcional (padrão 40) na agenda automática; a duração por fase sempre vale acima dela.
- **Agenda: duração por fase e quadra prevista (06/12/2026, branch `fix/agenda-duracao-por-fase-quadras`, migration `0026`):** `phaseMinutes` ganha `semifinal` e `final`; o diálogo mostra os quatro campos (grupos, eliminatória, semifinal, final) e a estimativa pela pontuação vem desligada. Aplicar a agenda grava `plannedCourt` (quadra prevista, `courtNumber` segue só da chamada) e a Agenda mostra a quadra prevista.
- **Gerar eliminatória em chave antiga (05/12/2026, branch `feat/gerar-eliminatoria-chaves-antigas`):** `POST /draws/:drawId/knockout` agora cria as vagas da eliminatória (com disputa de 3º lugar) sem refazer a chave e preenche as dos grupos já terminados; não exige grupos terminados (`GROUP_ROUNDS_CONFLICT` se as rodadas não deixam espaço). Botão "Gerar eliminatória" sempre ativo na chave sem eliminatória. Sem migration. Spec E2E em `groups-knockout.spec.ts` (`support/legacy-draw.ts` apaga a eliminatória no banco do E2E).
- **Início por rodada, modo avançado (05/12/2026):** a agenda automática aceita `roundStarts` por categoria (horário mínimo de cada rodada); no diálogo, "Modo avançado". Sem migration. O gancho da eliminatória (vaga de grupo) não usa `roundStarts`.
- **Mesclado (#148, o Deploy aplica a `0025` no Neon):** grupos + eliminatória com vagas por grupo (preenchidas ao fim de cada grupo), horário previsto da eliminatória, agenda guarda os parâmetros (migration `0025`, depois de `0024_round_scoring`), seeding sem cabeça 1 x 2 na 1ª fase e "Previsto" na agenda e na busca do jogador. Regras na especificação ("Grupos + eliminatória" e "Agenda automática").
- **Entregue desde o #129:** vagas de outra categoria (#135, migration `0022`, `API_CONTRACT_VERSION` 3) e reordenação das classes da grade de categorias (#134, migration `0023`, `PUT /tournaments/:id/categories/order`). Regras na especificação ("Configuração da categoria" e rota `/t/[slug]`). Falta conferir em produção uma vaga preenchida no telão e na impressão da chave.
- **Home pública:** busca torneios por situação (`GET /tournaments?sort=asc|desc`, até 100 por situação) para um torneio em andamento antigo não sumir; "Ao vivo agora" mostra os mais novos primeiro (#146).
- **Agenda por fase (requisição 3, parte B):** a agenda estima a duração pela pontuação da fase (ou por minutos manuais por fase), aceita pausas (almoço), filtro por fase e categoria e respeita quadras exclusivas da categoria. Sem migration. Regras em "Agenda automática".
- **Pontuação por fase (requisição 3, parte A):** categoria com `roundScoring` (migration `0024`): grupos, oitavas, quartas, semifinal e final podem ter pontuação própria (ex.: grupos em set único de 21, eliminatória em melhor de 3 de 15); padrão segue a categoria. Resultado, ao vivo e diálogo usam a regra da fase. Parte B entregue no #146. Regras em "Configuração da categoria".
- **Sorteio separa o mesmo clube (requisição 2):** opção `separateClubs` (padrão ligada) em chave, grupos e 1ª rodada do suíço, melhor esforço; não vale para todos contra todos nem eliminação dupla. Sem migration. Regras em "Sorteio".
- **Editar avulso no torneio (requisição 1, `docs/REQUISICOES.md`):** na aba Inscrições do amistoso, "Editar jogador" muda nome, ano e gênero do avulso para todos os torneios (`PUT /athletes/:id/guest`). Nome igual ao de outro avulso (mesma federação) ou de cadastrado pede confirmação com os dados dele e junta (`mergeIntoId`); "Juntar" agora aceita destino avulso. Gênero fora da categoria destaca a inscrição. Sem migration. Regras em "Avulsos".
- **Inscrever avulso pela busca:** no "Inscrever", 3+ letras também acham os avulsos já inscritos (amistoso), para inscrevê-los em outra categoria.
- **Voltar status do torneio:** a tela admin do torneio tem "Voltar para <status anterior>" (um passo, até rascunho; sem migration). Sair de em andamento com chave é recusado (`409 DRAWS_EXIST`; apague a chave antes); cancelado continua final. Regras em "Ciclo de vida" da especificação.
- **Apagar chave**: `DELETE /draws/:drawId` e botão "Apagar chave" com diálogo na aba Chaveamento, para gerar a chave de novo do zero. Regras na especificação ("Chaves"); coberto por `apps/e2e/tests/draw-delete.spec.ts`.
- **Importação consolidada com clube:** planilha `Mod/cat.` com clube sai como torneio oficial, criando clubes e filiando atletas novos; sem clube continua amistoso.
- **Produção:** está no ar (Neon, Render, Vercel; [`docs/PRODUCAO.md`](docs/PRODUCAO.md)), e o workflow Deploy aplicou as migrations até `0024` (Deploy verde em `71e3a0b`). Faltam:
  - conferir os perfis em produção (lista em `/`, redirects para `/p/<perfil>`, PIN de admin do perfil padrão);
  - limpar os dados sintéticos de demonstração e recarregar o banco antes do uso real.
- **Landing page** ([`docs/PLANO_LANDING.md`](docs/PLANO_LANDING.md)), L1 pronta na branch `feat/landing-l1` e L2 na `feat/landing-l2` (caminho "Sou atleta" dentro do cartão com busca, perfis, "Ao vivo agora", estados e escolha guardada; busca decidida: por perfil, seletor quando há vários, sem endpoint novo; "partida parada" em `freshLiveMatches` (2 h, `packages/validators/src/live.ts`, fonte única que a API reaproveitará no item 1 do plano de feedback); perfis carregados no servidor e "Ao vivo agora" em cache de 60 s no TanStack Query, 4 perfis por vez, teto de 20): `/` agora é a landing (grupo `app/(landing)`), com cartão (A1 só em y, A2 flutuação), link "conheça", lista de perfis e "Criar perfil" provisoriamente abaixo do cartão, seta "‹" no portal e logo indo à home do perfil. Faltam L3 a L6 (L3 move a lista de membros para dentro do cartão; imagem Open Graph da raiz fica para a L6; o texto de "O que faz" é provisório até a L4).
- **Plano online** ([`docs/PLANO_ONLINE.md`](docs/PLANO_ONLINE.md)):
  - fase 4: backup no Neon;
  - fase 5: segurança e LGPD (`/privacidade` precisa do texto da federação; religar `ENABLE_CODE_SECURITY_REVIEW`);
  - fase 6: Better Auth, que destrava gestão de usuários, notificações e o "quem" das auditorias;
  - fase 7: push.
- **Perfis:** fases A a C2 completas. Falta conferir no navegador as últimas correções visuais do #129 (hover do menu lateral, destaque dos seletores, margem do painel da atleta) e medir o contraste dos tons novos do `--accent`.
- **Pendências conhecidas:**
  - no PDF de todas as chaves (`/t/[slug]/chaves`), a de 64 vagas ainda ocupa mais de uma página (impressa sozinha, sai espelhada numa página);
  - as mensagens Zod do PATCH de categoria estão em inglês;
  - falta o clube nas linhas do ranking (API);
  - falta a passada manual com leitor de tela (`docs/ACESSIBILIDADE_LEITOR_DE_TELA.md`).
- **Armadilhas do ambiente local:**
  - se o CSS parecer velho (controles com 2 px), apague `apps/web/.next/dev` e reinicie;
  - depois de rodar dev ou verificação, restaure `apps/web/tsconfig.json` com `git checkout`;
  - pare o ambiente de verificação (portas 3200/3201) antes de rodar o E2E.

## Redesign

| Entrega | Situação |
|---|---|
| 1. Fundação | ✅ PR #10 |
| 2. Contratos da API | ✅ PR #11 |
| 3a. Baseline de migrations e schema | ✅ PR #13 |
| 3b. Inscrições (`status`/`notes`, atleta XOR dupla, `/registrations`) | ✅ PR #16 |
| 3c. Aposentadoria de `pointsTables` | ✅ PR #17 |
| 4. Ciclo de vida do torneio | ✅ PR #12 |
| 5. Documentação | ✅ PR #15 |

Fora do plano: o seed passou a gerar chaves com a rodada 1 como final (PR #14).

Depois do plano: `finalPlacement` gravado no encerramento (PR #18) e lint do web zerado (PR #19).

## Revamp visual "Atlas esportivo"

| Entrega | Situação |
|---|---|
| Tokens e tipografia (verde-quadra, amarelo-peteca, Barlow Condensed) | ✅ PR #20 |
| Home pública e perfil do atleta | ✅ PR #21 |
| Chave visual (admin e pública) | ✅ PR #22 |
| Dark mode (toggle claro/escuro/sistema) | ✅ PR #24 |
| Padronização visual: `docs/DESIGN.md`, `docs/PRODUCT.md`, templates em `docs/design/` e agente `birdie-designer` | ✅ Documento e os 5 passos da migração (PRs #68 a #78): 1 tokens e fontes; 2 componentes `ui`; 3a moldura pública e home; 3b torneio; 3c atleta, clube e ranking; 4a moldura do admin; 4b quadras e "Precisa de você"; 4c tabelas e listas; 4d diálogo de resultado; 5 telão e impressão. Pendente fora da migração: clube nas linhas do ranking (API). O hover amarelo dos menus saiu no #129 |
| Ícones de domínio próprios (set duotone do BA: navegação, torneio, clube, ao vivo, ranking, agenda, local) | ✅ `components/icons/ba.tsx`, `docs/DESIGN.md` Iconografia |
| Seletor de categoria (pílulas até 8; grade Modalidade × Classe a partir de 9) e pictogramas SVG por disciplina, no admin (Inscrições, Chaveamento) e na página pública do torneio | ✅ `components/shared/category-picker.tsx`, `discipline-icon.tsx` |
| Amistoso com jogadores avulsos (sem cadastro): lista colada por categoria, planilha amistosa, pareamento pelo nome entre categorias | ✅ `athletes.guest` (migration `0014`), `POST /tournaments/categories/:id/guests`, regra em `domain/guest-list.ts`. Página de partidas do jogador com a busca "Encontre sua próxima partida" no torneio (`/t/[slug]/jogador/[athleteId]`, bye e próxima se vencer) ✅; a página também abre pelos nomes em Inscritos, pelo bloco "Próximas partidas" do perfil do atleta (que mostra as partidas a jogar no próprio perfil) e por "Ver partidas" no admin ✅. Juntar avulso com atleta cadastrado (`POST /athletes/:id/merge`, aba Avulsos em Atletas) ✅. Avulso ligado à federação (`guest_tenant_id`, migration `0015`) ✅ |

## Phase 0 — Fundação

| Item | Situação | Observação |
|---|---|---|
| Monorepo pnpm + Turborepo, TypeScript estrito | ✅ | |
| PostgreSQL local via `docker compose` | ✅ | |
| Migrations versionadas, `db:reset` e `db:seed` | ✅ | Histórico começa em `0000_baseline.sql`; `db:push` proibido |
| `packages/validators` e `packages/types` | ✅ | |
| CI: typecheck, lint, testes e build | ✅ | Em todo push e PR para `main` |
| Variáveis de ambiente documentadas | ✅ | `apps/api/.env.example` |
| Modo admin de desenvolvimento | ✅ | Guard global em toda escrita e nas leituras com dados pessoais |
| Tenant padrão no servidor | ✅ | `DEFAULT_TENANT_SLUG` |
| PIN de admin para a rede local | ✅ | `ADMIN_PIN` na API: escrita só com sessão aberta pelo PIN (12 h, token no navegador), bloqueio de 1 min após 5 erros, modo admin global desligado. Cobre o uso em rede local até o Clerk. Testes: unitários e HTTP (Fastify inject) na API; o fluxo no navegador foi verificado à mão, porque o E2E roda sem PIN |
| Autenticação (Better Auth), papéis e seletor de tenant | ❌ | Fase 6 do plano online. Sem ela e sem `ADMIN_PIN`, nenhuma escrita é possível em produção |
| Versão online (Vercel, Render, Neon) | 🟡 | No ar. Plano aprovado em `docs/PLANO_ONLINE.md`. Feitas: fase 0 (decisões), 1a (minimização de dados) 1 (endurecimento: config de produção, CORS por lista, rate limit, trustProxy, /health, cabeçalhos, seed protegido) e 2 (sessão do PIN assinada, sobrevive a reinício). Fase 3 no ar: Neon, Render e Vercel, deploy pelo workflow Deploy depois do CI na `main`. Próximas: 4 a 7 |

## Phase 1 — Atletas, clubes e duplas

| Item | Situação | Observação |
|---|---|---|
| CRUD de atletas | ✅ | Soft delete. Só nome, gênero, ano de nascimento (opcional), nacionalidade e clube: sem e-mail nem data completa (minimização para a versão online, migration 0013) |
| Importação em lote por CSV | ✅ | Prévia e relatório de erros |
| CRUD de clubes | ✅ | Soft delete, slug único |
| Afiliações atleta ↔ clube | ✅ | Um clube ativo por vez |
| Gestão de duplas | ✅ | `/admin/pairs` |
| Perfil público do atleta (`/a/[athleteId]`) | ✅ | Sem dados pessoais |
| Página pública do clube (`/c/[clubSlug]`) | ✅ | |

## Phase 2 — Torneios, categorias e inscrições

| Item | Situação | Observação |
|---|---|---|
| CRUD de torneios | ✅ | `level` como enum; criação pela tela (botão "Novo torneio") |
| Importar torneio por planilha (.xlsx/.csv) | ✅ | Modelo para baixar; cria categorias, atletas, clubes, duplas e inscrições; verificação antes de gravar; lê também a planilha consolidada das federações (Mod/cat., uma aba por torneio) |
| Torneio amistoso | ✅ | `kind = friendly`: guarda tudo, não pontua; pode virar oficial depois |
| Ciclo de vida validado no servidor | ✅ | Transição, encerramento com pódio e reabertura que reverte pontos |
| Categorias com disciplina e formato | ✅ | |
| Inscrições com status (pendente, aprovada, recusada) | ✅ | Atleta XOR dupla; só aprovadas entram na chave. Aprovar, recusar com motivo, reabrir e remover na aba Inscrições |
| Check-in dos atletas no dia | ✅ | Botão "Presente" na aba Inscrições com contagem; `POST/DELETE /registrations/:id/check-in`; a fila do operador mostra quem confirmou. Spec `check-in.spec.ts` |
| Auditoria de aprovação e recusa (quem e quando) | ❌ | Depende de identidade de usuário (Clerk); hoje só `notes` e `updatedAt`. Contrato em `docs/api/tournament-registrations.md` |
| Editar inscrição (remanejar, trocar parceiro(a), substituir atleta, cabeça de chave e clube) | ✅ | Lápis na aba Inscrições; amistoso é quase todo editável (inclusive trocar atleta na chave); oficial segue as regras de elegibilidade |
| Elegibilidade na API de inscrição | ✅ | Gênero, atleta ativo, sem inscrição duplicada na categoria e limite de vagas, sob lock da categoria |
| Página pública do torneio (`/t/[slug]`) | ✅ | |

## Phase 3 — Ranking

| Item | Situação | Observação |
|---|---|---|
| Rankings, regras de pontos, vínculos e entradas | ✅ | |
| `award-points` uma única vez por torneio | ✅ | Só com todas as chaves encerradas; vincula o torneio aos rankings com regra para o nível e recalcula |
| Recálculo com regras específicas e genéricas | ✅ | Motor único (`services/ranking-engine.ts`), só `point_rules`; reabrir torneio recalcula pelo mesmo motor |
| `countBestResults` e `minTournamentsRequired` | ✅ | |
| Telas de ranking e regras de pontos | ✅ | `/admin/rankings` |
| Página pública de rankings (`/r/[tenantSlug]`) | ✅ | |
| Remoção de `pointsTables` | ✅ | Linhas convertidas em regras genéricas pela migration; tabela, rotas e telas removidas |
| Critérios de desempate | ✅ | Pontos, títulos, 2º, 3º, melhor resultado, menos torneios, id (`domain/ranking-order.ts`, com testes); posições sempre distintas |
| Cache do ranking | ❌ | Fora do plano até haver lentidão medida (sem Redis) |

## Phase 4 — Chaves

| Item | Situação | Observação |
|---|---|---|
| Eliminação simples, sorteio aleatório e com cabeças de chave | ✅ | Gerador em `apps/api/src/domain/bracket.ts` |
| Byes como W.O. na primeira fase | ✅ | |
| Publicação com bloqueio de ressorteio | ✅ | `409 DRAW_PUBLISHED` |
| Ressorteio com reset em cascata | ✅ | |
| Todos contra todos (round robin) | ✅ | Formato por categoria; classificação com desempate, colocação pela classificação, `GET /draws/:drawId/standings` |
| Grupos + eliminatória | ✅ | Grupos, pessoas por grupo e classificados configuráveis; eliminatória gerada ao fim dos grupos; migration `0006` |
| Suíço | ✅ | Rodadas configuráveis, geradas uma a uma, pareamento sem repetir, folga, Buchholz; migration `0007` |
| Eliminação dupla | ✅ | Chave dos vencedores e dos perdedores, grande final com reset configurável; migration `0008` |

## Phase 5 — Partidas

| Item | Situação | Observação |
|---|---|---|
| Lançamento de resultado por sets | ✅ | Inclui W.O. e desistência |
| Avanço automático do vencedor | ✅ | Troca de vencedor desfaz as partidas seguintes |
| Agenda: quadra e horário por partida | ✅ | Aba Agenda do torneio |
| Agenda automática por quadra e horário | ✅ | `POST /tournaments/:id/schedule/auto` com pré-visualização; sem mudança de schema; a janela diária (`dayStartsAt`, `dayEndsAt`) tem campos "Início do dia" e "Fim do dia" no diálogo |
| Auditoria de resultados (quem e quando) | 🟡 | "Quando" e "o quê" feitos: histórico de cada gravação (antes, depois, origem, quadra, cascata) em `match_result_events`, no diálogo de resultado. "Quem" depende de identidade (Clerk). Spec `result-history.spec.ts` |
| Placar ao vivo por quadra | ✅ | Tela do operador `/admin/live`, API de início, ponto, desfazer e encerramento, stream SSE público e seção "Ao vivo agora" em `/t/[slug]`. Barramento em memória: uma instância de API (ver especificação) |
| Telão do torneio (TV ou projetor) | ✅ | `/telao/[slug]`: quadras com placar ao vivo ou próxima partida, fila das próximas 8, relógio e tela cheia. Spec `telao.spec.ts` e rota no spec WCAG |
| QR code do público e súmulas impressas | ✅ | QR da página do torneio no telão (`qrcode`); `/t/[slug]/sumulas` com uma súmula por partida pronta. Spec `sumulas.spec.ts` |

## Phase 6 — Portal público

| Item | Situação |
|---|---|
| Landing, torneio, rankings, atleta e clube | ✅ |
| Busca pública de atletas (`GET /athletes/search`) | ✅ |
| Imagens de compartilhamento (Open Graph 1200x630 e "story" 1080x1350 do pódio) | ✅ |
| Compartilhar e baixar imagem (torneio, atleta e ranking) | ✅ |
| Impressão / PDF da chave e do ranking (`@media print`) | ✅ |
| Estatísticas e histórico de atletas | ✅ |
| Head-to-head | ✅ |
| Aba "Visão geral" do torneio (padrão): números e todos os jogos em ordem cronológica, com uma aba por dia de jogo (e "Sem horário") quando há mais de um dia; `?aba=chaves` ou `?categoria=` abrem o chaveamento | ✅ |

## Phase 7 — Admin

| Item | Situação | Observação |
|---|---|---|
| Dashboard com dados reais | ✅ | |
| Relatórios exportáveis | ✅ | CSV de inscritos, entradas do ranking, resultados das partidas, agenda, classificação final, lista de atletas e atletas do clube (os dois últimos de admin) |
| Notificações | ❌ | Dependem de provedor de e-mail/WhatsApp e de login |
| Gestão de usuários e papéis | ❌ | Depende da identidade (Better Auth, Fase 6) |

## Phase 8 — Qualidade e mobile

| Item | Situação | Observação |
|---|---|---|
| Backup e restauração do banco | ✅ | `pnpm db:backup` e `pnpm db:restore <arquivo> --yes` pelo contêiner; restauração com backup automático antes e em transação única. Sem botão no admin: a API não tem acesso ao `pg_dump` |
| Testes unitários de domínio (Vitest) | ✅ | |
| Testes E2E com Playwright | ✅ | `apps/e2e`, `pnpm e2e`, job `e2e` no CI. Cobre: portal público (home, busca, perfil, torneio encerrado com campeão, ranking e CSV, compartilhar, 404), ciclo de vida do torneio no admin, inscrições pela interface (inscrever, aprovar, recusar com motivo, reabrir, remover), cadastros (atletas, importação de CSV, clubes, duplas), rankings e regras de pontos no admin (criar, regra, vincular, recalcular, editar), relatórios CSV, agenda automática, placar ao vivo com SSE, tema, guard de modo admin e a auditoria de acessibilidade (axe, teclado e foco) |
| PWA (instalável, página sem conexão) | ✅ | Manifesto, ícones, service worker mínimo; instalar exige HTTPS ou localhost |
| Push notifications | ❌ | Exigem HTTPS, VAPID, assinaturas no banco e disparador; entram com a build online |
| Acessibilidade WCAG 2.1 AA | 🟡 | Auditoria automática com axe (WCAG A e AA) em 25 rotas e estados, em tema claro e escuro, em desktop e celular, mais 23 overlays abertos (diálogos, sheets, menus), e testes dirigidos de teclado, foco preso e devolvido, Escape, skip link, reflow, alvos de toque, movimento reduzido e `aria-live` (`apps/e2e/tests/wcag*.spec.ts`). Antes das correções o axe achou 185 grupos de violação (366 nós), sobretudo `color-contrast`, `button-name`, `label` e `select-name`; todos corrigidos, com 3 exceções documentadas em `ALLOWED_VIOLATIONS`. Impressão (`@media print`) passa pelo axe e as imagens de compartilhamento têm checagem de PNG (`wcag-print.spec.ts`). Pendente só a passada manual com leitor de tela (o axe cobre cerca de um terço dos critérios), que não dá para automatizar; roteiro em `docs/ACESSIBILIDADE_LEITOR_DE_TELA.md` |

## Dívidas técnicas

| Item | Prioridade | Detalhe |
|---|---|---|
| Revisões por LLM do `security-guidance` desligadas | Baixa | `ENABLE_CODE_SECURITY_REVIEW=0` em `.claude/settings.json` para não gastar uso enquanto o projeto roda só localmente; só os avisos por padrão ficam ativos. Religar (apagar a variável) antes de colocar o projeto na internet |
| Possível bug no `buildSlots` | Média | Cabeça 1 no slot 0 e cabeça 2 no slot `size-1`, mas `buildMatchDefs` pareia `slots[p-1]` x `slots[size-p]`: 1 e 2 se enfrentariam na 1ª partida. Conferir com teste antes de mexer (a branch das vagas não alterou `buildSlots` nem `buildMatchDefs`) |
| `loadCategoryState` sem filtro de tenant | Média | Busca a categoria só pelo id, sem filtrar o tenant. Filtrar como as demais rotas (`assertInTenant`) |
