# BirdieAtlas — Especificação

> Fonte de verdade do projeto. Descreve o sistema como ele é e as regras que todo código novo segue.
> O andamento das entregas fica em [`PROGRESS.md`](../PROGRESS.md); as decisões do redesign e o motivo delas, em [`REDESIGN.md`](REDESIGN.md).
> Toda mudança de comportamento, contrato ou regra atualiza este documento no mesmo PR.

## Visão geral

BirdieAtlas é uma plataforma web para gestão de campeonatos de badminton, voltada a federações e organizadores. Cobre atletas, clubes, duplas, torneios, categorias, inscrições, chaves, partidas e rankings, com páginas públicas para consulta.

Objetivos:

1. Gerenciar atletas, clubes, afiliações e duplas.
2. Organizar torneios com categorias e inscrições.
3. Gerar chaves e registrar resultados.
4. Calcular rankings a partir dos resultados.
5. Publicar torneios, rankings, atletas e clubes num portal público.

## Stack

| Camada | Tecnologia |
|---|---|
| Monorepo | pnpm workspaces + Turborepo |
| Web (`apps/web`) | Next.js 16 (App Router), React 19, TypeScript estrito, Tailwind CSS v4, componentes shadcn/ui sobre `radix-ui`, TanStack Query v5 |
| API (`apps/api`) | Node.js, Fastify 5, TypeScript estrito, Zod, Drizzle ORM 0.41 |
| Banco | PostgreSQL 16 (Docker local, porta 5432, banco `birdie_atlas`) |
| Testes | Vitest (API, web e pacotes); Playwright (E2E, `apps/e2e`) |
| CI | GitHub Actions em todo push e PR para `main`: job `verify` (typecheck, lint, testes e build) e job `e2e` (Playwright) |

O Next.js 16 tem APIs e convenções diferentes das versões anteriores. Antes de escrever código web, consulte o guia em `node_modules/next/dist/docs/` (ver `apps/web/AGENTS.md`).

## Estrutura do repositório

```
apps/
  api/
    drizzle/              migrations geradas (histórico começa em 0000_baseline.sql)
    src/
      db/                 schema.ts (fonte única do schema), index.ts, public-columns.ts
      domain/             regras puras e testadas (chave, paginação, inscrições)
      http/errors.ts      handler único de erros
      middleware/         admin-guard (modo admin de desenvolvimento)
      routes/             uma rota Fastify por recurso
      scripts/            reset-db.ts, seed.ts
      tenant.ts           tenant padrão do servidor
  e2e/                    testes ponta a ponta (Playwright): playwright.config.ts, support/ e tests/
  web/
    src/
      app/(public)/       portal público
      app/admin/          área administrativa
      components/         ui/ (shadcn), shared/ e pastas por domínio
      lib/api.ts          apiFetch e ApiError
      lib/navigation.ts   fonte única da navegação
      providers/          QueryProvider
packages/
  validators/             schemas Zod e regras compartilhadas entre API e web
  types/                  tipos compartilhados
  ui/, eslint-config/, typescript-config/
docs/                     especificação, redesign e contratos de API
```

## Rotas web

**Perfis (A3):** todas as rotas abaixo, admin e públicas, ficam sob o prefixo do perfil, `/p/[perfil]` (slug do tenant): `/admin` é `/p/[perfil]/admin`, `/t/[slug]` é `/p/[perfil]/t/[slug]`, `/telao/[slug]` é `/p/[perfil]/telao/[slug]`, e `/r/[tenantSlug]` vira `/p/[perfil]/ranking`. O layout `app/p/[perfil]/layout.tsx` resolve o perfil (`GET /tenants/by-slug`) e responde 404 se não existir. No navegador, `apiFetch` lê o perfil da URL e envia `X-Tenant`; no servidor, as páginas passam `{ tenant: perfil }`. O token de admin fica no `localStorage` por perfil (`birdie_admin_token:<slug>`).

- `/` é a landing page (`docs/PLANO_LANDING.md`). Fatias L1 e L2: cabeçalho mínimo (logo sem link e tema), cartão suspenso com "Sou atleta · quero ver resultados" e "Acesso para membros BirdieAtlas" ("Sou atleta" é botão e transforma o cartão no caminho do atleta; "Acesso para membros" ainda leva à lista de perfis abaixo do cartão até a L3). Caminho do atleta (L2): "← voltar", busca "Buscar atleta ou código" (`GET /athletes/search` com `X-Tenant` do perfil escolhido: com um perfil, busca nele; com vários, há um seletor "Buscar em"; resultados levam a `/p/<slug>/a/<id>`; clubes ficam na busca do perfil, para onde o link "Ver atletas e clubes no perfil" leva). Perfis em lista (6 e "Ver todos"), carregados no servidor e passados ao cartão. O atalho "Ao vivo agora · <torneio> →" aparece só com partida atualizada nas últimas 2 h (`freshLiveMatches`, `packages/validators`); a varredura roda no navegador, em até 20 perfis, 4 por vez, com cache de 60 s no TanStack Query. Estados: carregando, erro ("Tentar de novo"; mensagem da API em 4xx), vazio e sucesso. A escolha fica em `localStorage['birdie_landing_choice']` (`athlete`; `member` vem na L3), lida só após a hidratação, e "← voltar" a apaga. "Criar perfil" continua na lista abaixo do cartão, animações de entrada e flutuação com Motion (desligadas com movimento reduzido), link "ou conheça o BirdieAtlas ↓" e rodapé. Os blocos de apresentação vêm em L4. No portal público (`/p/<slug>/...`, fora do telão e do admin), o logo leva à home do perfil e uma seta "‹" à esquerda dele (`aria-label` "Voltar à página inicial do BirdieAtlas") leva a `/`.
- Redirects temporários (307, `next.config.ts`): `/t/*`, `/a/*`, `/c/*`, `/telao/*` e `/admin/*` vão para `/p/<NEXT_PUBLIC_DEFAULT_PROFILE ou fpb-sp>/...`; `/r/:slug` vai para `/p/:slug/ranking`.
- `/offline`, `/manifest.webmanifest` e `/pwa-icon/*` ficam fora do prefixo. Instalado da raiz, o app abre em `/`; dentro de um perfil, as páginas apontam para `/p/<slug>/manifest.webmanifest` (nome "BirdieAtlas · <perfil>", `start_url` `/p/<slug>`), e o app abre no portal dele.
- O cabeçalho do admin mostra o nome do perfil acima do título da seção.

Admin, sob `/admin`, identificando registros por `id`:

| Rota | Conteúdo |
|---|---|
| `/admin` | Dashboard com dados reais da API: "Quadras" do torneio em andamento (cada quadra livre, chamada ou ao vivo com placar, e a fila sem quadra com "Chamar partida", que abre o diálogo de quadra; seletor quando há mais de um torneio), "Precisa de você" (até 6 pendências de `/dashboard/attention`, cada uma com a ação que leva ao torneio), faixa de números (atletas, clubes, disciplinas em jogo, partidas encerradas), ranking de pontos, próximas partidas em linhas de partida e resultados recentes, cada bloco com carregando, vazio e erro |
| `/admin/athletes` | Atletas, cadastro e importação; abas Cadastrados e Avulsos (lista dos avulsos com "Juntar com atleta") |
| `/admin/pairs` | Duplas |
| `/admin/clubs`, `/admin/clubs/[clubId]` | Clubes (lista com divisórias: escudo, nome e cidade) |
| `/admin/tournaments`, `/admin/tournaments/[tournamentId]` | Torneios (lista com divisórias: nome, status, nível, tipo, datas e local); o detalhe tem as abas (com o seletor de categoria compartilhado, descrito em `/t/[slug]`) Inscrições (inscrição aprovada tem "Ver partidas" e cada nome, os dois da dupla, é link para a página pública daquele jogador, em nova aba), Chaveamento, Agenda e Configurações |
| `/admin/live` | Placar ao vivo: tela do operador de quadra (celular e tablet) |
| `/admin/rankings`, `/admin/rankings/[rankingId]` | Rankings (lista com divisórias: nome, sigla e disciplina, ano e regras de contagem) e regras de pontos |

Público, identificando por slug:

| Rota | Conteúdo |
|---|---|
| `/` | Home: busca de atleta e clube no topo (`#busca`), "Ao vivo agora" (partidas em quadra dos torneios em andamento, de `GET /tournaments/:id/live/matches`, até 2 torneios com partida e 4 partidas cada, com resumo em texto para leitor de tela), próximos torneios, resultados recentes e ranking (`#ranking`, top 10 com abas). "Ao vivo agora" sempre aparece (a barra inferior aponta para ela); sem partida em quadra, mostra um aviso. Cabeçalho com Início, Ranking (`/#ranking`) e Administração (`PUBLIC_NAV`; no celular, só Administração). No celular, barra inferior com Início, Ao vivo, Ranking e Buscar (`PUBLIC_TAB_NAV`, âncoras da home: ainda não há páginas de lista de torneios, atletas ou clubes) |
| `/t/[slug]` | Torneio (`?categoria=<id>` abre o chaveamento dessa categoria, id desconhecido cai na primeira; `?aba=agenda` ou `?aba=inscritos` abre nessa aba): link "‹ Início", título, linha de metadados (status, nível, tipo, datas, local, categorias e atletas), a busca "Encontre sua próxima partida" (nome do jogador ou da dupla, leva a `/t/[slug]/jogador/[athleteId]`), progresso das partidas numa linha fina e compartilhar; abas Chaveamento, Inscritos (seletor de categoria compartilhado: até 8 categorias, pílulas com o pictograma da disciplina; a partir de 9, um botão com a categoria atual abre a grade Modalidade × Classe (colunas SM, SF, DM, DF, DX; linhas A, B, Sub 15…, tiradas do nome, na ordem do torneio (`sortOrder` da categoria; no admin, aba Inscrições, cada linha tem "Subir <classe>" e "Descer <classe>" e também pode ser arrastada, e a ordem nova vai por `PUT /tournaments/:id/categories/order` com todos os ids, valendo no admin, na página pública e na ordem das chaves publicadas dentro de cada disciplina; categoria nova entra no fim); cada célula é um radio; setas (←/→ na linha, ↑/↓ na coluna, pulando células vazias), Home e End só movem o foco, e Enter ou Espaço escolhem; fecha pelo botão ou Esc; nome repetido na mesma célula vai em "Outras"); lista com divisórias; o nome de inscrito aprovado leva a `/t/[slug]/jogador/[athleteId]`) e Agenda (linhas com horário e quadra à esquerda, sigla da disciplina, categoria, fase e status numa linha e os dois lados embaixo, sem cortar nomes; cada nome leva a `/t/[slug]/jogador/[athleteId]`; filtros da agenda, abaixo). O "não encontrado" tem o botão "Buscar torneios e atletas" (`/#busca`). Em andamento, mostra "Ao vivo agora" (linhas de partida com quadra, categoria, fase e sets, o mesmo desenho da home) e o placar corrente nos cartões da chave |
| `/telao/[slug]` | Telão do torneio para TV ou projetor, fora do layout público (sem cabeçalho), sempre no tema escuro e com tipografia para leitura a 10 m (Barlow Condensed nos placares, set corrente em amarelo-peteca): um cartão por quadra, em grade de até 3 colunas, com o placar ao vivo (stream SSE) ou "Livre" e a próxima partida da fila; abaixo, as próximas 8 partidas por horário (sem horário no fim; horário com dia e mês quando não é hoje), de `GET /tournaments/:id/live/queue`, recarregada a cada 15 s e quando uma partida começa ou termina. Falha depois da primeira carga mostra aviso de dados desatualizados; API fora na abertura mostra o erro e tenta de novo sozinha a cada 20 s; relógio, botão de tela cheia, link para a página do torneio e QR code dessa página para o público (endereço de `NEXT_PUBLIC_SITE_URL` ou da origem do telão; aberto por localhost, mostra só a dica de abrir pelo IP da rede). Link "Telão" no cabeçalho do torneio no admin. `404` para slug inexistente |
| `/t/[slug]/jogador/[athleteId]` | Partidas de um jogador no torneio ("Encontre sua próxima partida"): "‹ <torneio>", nome, quantas partidas em quantas categorias, a partida em destaque com a categoria ("Jogando agora" se ao vivo; senão "Próxima partida", a partida a jogar de horário mais cedo) e, por categoria, as demais partidas dele na ordem em que são jogadas (rodada de número maior primeiro), com situação (Bye, Folga, A jogar, Ao vivo, Vitória, Derrota), adversário ("× <nome>": em simples, link para o confronto direto `/a/<jogador>/vs/<adversário>`; em dupla, cada nome leva ao perfil; os nomes de "vencedor de A × B" também levam aos perfis; "categoria · fase" leva ao chaveamento; horário e quadra levam à Agenda do torneio (`?aba=agenda`); no "Se vencer", os nomes do adversário (ou de "vencedor de A × B") levam aos perfis; "Contra o vencedor de A × B" ou, na dupla eliminação, "perdedor de A × B" quando o lado ainda está vazio, e "vencedor do jogo de A" quando só um lado é conhecido; "Adversário a definir" quando não se sabe nada), placar do ponto de vista dele (na partida ao vivo, o placar corrente: sets fechados e o set em disputa), quadra em destaque e horário e "Se vencer → <fase>" (a fase é link para o chaveamento da categoria, `/t/[slug]?categoria=<id>`) com o adversário dela ou "adversário a definir" nas ainda não decididas que levam a outra partida. O bye aparece como "Avança direto para a fase seguinte, sem jogar"; a folga do suíço como "Folga nesta rodada: conta como vitória". Só entram chaves publicadas. Regra pura em `domain/player-schedule.ts`. `404` para torneio ou jogador não inscrito |
| `/t/[slug]/chaves` | Todas as chaves publicadas do torneio, para divulgar: "‹ <torneio>", título, quantas categorias e o botão Imprimir / Salvar PDF; uma seção por categoria (nome, torneio, datas e local, e a mesma chave da página do torneio, só leitura), em ordem de disciplina (SM, SF, DM, DF, DX) e nome. No PDF, uma categoria por página A4 paisagem, como peça de divulgação: nome do torneio em cima, categoria em destaque, datas e local (esses dois só no papel). A categoria inteira é ajustada à página (`data-print-fit` com `data-print-reserved`, `data-print-max-scale=1.6` e `data-print-min-scale=0.25`): chave pequena amplia, chave de até 32 vagas cabe inteira (o PDF é vetorial e lido com zoom), a de 64 continua na página seguinte. Formatos em lista (todos contra todos, grupos, suíço; `data-print-flow`) fluem em três colunas na largura da folha: cada rodada ou grupo é uma coluna, a classificação geral e a eliminatória ocupam a largura toda. Sem sombra nos cartões. Dados de `GET /tournaments/:id/brackets`. Links: "Todas as chaves em PDF" na aba Chaveamento do torneio público e "Todas as chaves (PDF)" no admin do torneio. Sem chave publicada: aviso vazio. `404` para slug inexistente ou rascunho |
| `/t/[slug]/sumulas` | Súmulas para imprimir: uma por partida pronta para começar (os dois lados definidos, `GET /tournaments/:id/live/queue`), por horário, com torneio, categoria, fase, quadra e horário (ou campos em branco), tabela de 3 sets e linhas de vencedor, árbitro e mesa. Botão Imprimir / Salvar PDF; cada súmula não quebra entre páginas. Link "Súmulas" no admin do torneio. `404` para slug inexistente |
| `/t/[slug]/share-image` | PNG de compartilhamento do torneio (ver "Compartilhamento e exportações") |
| `/r/[tenantSlug]` | Rankings da federação: "‹ Início", título, compartilhar, imprimir e CSV; seletor por disciplina e ano (`ChoiceGroup`) e tabela com colocação, atleta ou dupla e pontos em Barlow Condensed; estados de carregando, vazio e erro (`?ranking=<id>` abre esse ranking; desconhecido cai no primeiro) |
| `/r/[tenantSlug]/share-image` | PNG do top 10 de um ranking |
| `/a/[athleteId]` | Perfil do atleta: "‹ Início", avatar, nome, clube, siglas das modalidades (cada sigla em que ele tem posição em ranking público leva a `/r/<federação>?ranking=<id>`) e compartilhar; "Próximas partidas" (só se houver: em cada torneio com inscrição encerrada ou em andamento, o nome do torneio, com link para ele, e, no próprio perfil, todas as partidas dele ainda a jogar, a próxima primeiro e marcada "Próxima", com a mesma linha de `/t/[slug]/jogador/[athleteId]`: situação, categoria · fase, quadra, horário, adversário e "Se vencer"); faixa de números (torneios, títulos, pódios, melhor posição; cada bloco é link para o histórico ou para os rankings), rankings, partidas (números e últimas cinco), busca de adversário e histórico de torneios, tudo em listas com divisórias |
| `/a/[athleteId]/vs/[opponentId]` | Confronto direto entre dois atletas ("‹ <atleta>" acima do título) |
| `/offline` | Página mostrada pelo service worker quando a navegação falha por falta de rede |
| `/manifest.webmanifest`, `/pwa-icon/[kind]` | Manifesto do app instalável e seus ícones (192, 512, 180 e maskable) |
| `/a/[athleteId]/share-image` | PNG do cartão do atleta |
| `/c/[clubSlug]` | Clube: "‹ Início", escudo, nome, cidade e plantel; capa só se o clube enviou; faixa de números e tabela do plantel com o nome do atleta como link do perfil |

A navegação existe só para admin e público e vem de `apps/web/src/lib/navigation.ts`. Um teste garante que todo `href` da navegação tem uma rota. Papéis de atleta, juiz e super-admin ganham navegação quando suas páginas existirem.

## Contratos da API

A API roda em `http://localhost:3001`, sem prefixo `/api`. O web a chama direto do navegador, então o CORS precisa liberar `GET`, `HEAD`, `POST`, `PUT`, `PATCH`, `DELETE` e `OPTIONS` (o padrão do `@fastify/cors` libera só `GET`, `HEAD` e `POST`, e o navegador bloquearia toda escrita que não é `POST`). Teste de escrita com `curl` não pega esse problema: confira no navegador.

**Contrato API ↔ web:** toda resposta leva `x-api-contract` com `API_CONTRACT_VERSION` (`packages/validators/src/contract.ts`), exposto no CORS. O `apiFetch` do web compara com o dele: diferente (deploy fora de ordem) mostra no navegador o aviso "O BirdieAtlas está sendo atualizado…" com "Recarregar" (`components/shared/contract-banner.tsx`) e, no servidor, registra no log. Suba a versão no mesmo PR que muda o formato de uma resposta de modo incompatível. A versão 3 acrescentou `qualifierLabel` em toda linha de inscrição e as vagas de outra categoria (inscrição sem atleta) nas listas de inscrições e chaves.

**Produção (`NODE_ENV=production`, `apps/api/src/domain/server-config.ts`):** a API não sobe com `DEV_ADMIN_MODE=true`, sem `ADMIN_PIN` de pelo menos 16 caracteres, sem `ADMIN_SESSION_SECRET` de pelo menos 32, ou sem `CORS_ORIGINS` (origens do site separadas por vírgula; `*` vale por um trecho de subdomínio, ex.: `https://birdieatlas-*-<time>.vercel.app` para os previews; nunca `https://*.vercel.app`, que liberaria qualquer projeto); a mensagem lista todos os problemas. Fora de produção o CORS reflete qualquer origem. `TRUST_PROXY` é o número de proxies na frente da API (padrão 0, IP do socket), usado pelo bloqueio de PIN e pelo limite de requisições. Em produção há limite por IP em baldes separados (`@fastify/rate-limit`, em memória; `429 RATE_LIMITED` com `Retry-After`): 300 escritas e 3.000 leituras por minuto, para o SSR (poucos IPs da Vercel) e os aparelhos do ginásio atrás de um NAT não bloquearem o operador; 10 por minuto em `POST /admin/session` e 60 conexões por minuto no stream SSE; `GET /health` fica fora. `TRUST_PROXY` também é obrigatório em produção. `GET /health` responde `{ ok: true }` sem tocar o banco. O web manda cabeçalhos de segurança em todas as rotas (HSTS, `nosniff`, `Referrer-Policy`, `X-Frame-Options: DENY`, `frame-ancestors 'none'`, `Permissions-Policy`). `db:seed`, como `db:reset`, recusa banco que não seja local ou `NODE_ENV=production`.

### Erros

Todo erro tem o formato `{ error: string, code?: string, details?: unknown }`, produzido por um único handler (`apps/api/src/http/errors.ts`):

- Falha de Zod vira `400 VALIDATION_ERROR`, com `details`.
- Erros de cliente do Fastify mantêm o status.
- Violação de índice único vira `409 UNIQUE_VIOLATION`.
- O resto vira `500 INTERNAL_ERROR`, sem expor a mensagem interna.

No web, `apiFetch` lança `ApiError { status, code, message, details }`.

### Paginação

Coleções de topo (`athletes`, `clubs`, `tournaments`, `pairs`, `rankings`, `tenants` e entradas de ranking) devolvem `{ data, pagination: { page, pageSize, total, totalPages } }`. `page` começa em 1, `pageSize` tem padrão 25 e máximo 100.

Listas filhas de um recurso (partidas de uma chave, inscrições de uma categoria, categorias de um torneio, regras de pontos, afiliações) voltam completas, porque paginar uma chave a quebraria.

### Autorização

- Toda escrita (POST, PUT, PATCH, DELETE) exige modo admin, verificado por um hook global `onRequest` (`apps/api/src/middleware/admin-guard.ts`). Autorização nunca é checada dentro do handler.
- Leituras que devolvem dados pessoais ou notas internas também exigem modo admin: `GET /athletes`, `GET /athletes/:id`, `GET /athletes/export.csv`, `GET /clubs/:id/athletes/export.csv`, `GET /registrations/tournament/:tournamentId`, `GET /tournaments/:id/registrations/export.csv` `GET /dashboard/attention` (pendências internas da federação), `GET /tenant-links` e `GET /tournaments/:id/qualifier-slots`. A lista fica em `ADMIN_ONLY_READS` (`admin-guard.ts`) e é coberta por `admin-guard.test.ts`.
- A identidade de usuário (Better Auth) é a última entrega e só chega com a build online (ver "Planejado"). Enquanto ela não está integrada, há dois modos:
  - **Sem `ADMIN_PIN` (desenvolvimento e E2E):** o modo admin é global, vem de `DEV_ADMIN_MODE=true` ou de `PATCH /dev/admin-mode`. Essa rota só existe fora de produção; em produção sem PIN nenhuma escrita é possível.
  - **Com `ADMIN_PIN` (rede local, no `.env` da API, mínimo de 8 caracteres; mais curto, a API não sobe):** só é admin a requisição com `Authorization: Bearer <token>` de uma sessão válida. `DEV_ADMIN_MODE` é ignorado e `PATCH /dev/admin-mode` responde `403 ADMIN_PIN_ENABLED`. Quem estiver no mesmo Wi-Fi só lê o que é público.
- **Sessão de admin** (fora do guard; `domain/admin-session.ts`): `GET /admin/session` devolve `{ pinRequired, admin }` para o perfil da requisição. `POST /admin/session` com `{ pin }` (espaços nas pontas ignorados) devolve `{ token, expiresAt }` (12 horas); PIN errado é `401 INVALID_PIN`; 5 erros seguidos bloqueiam a chave por 1 minuto (`429 TOO_MANY_ATTEMPTS`, `details.retryAfterSeconds` e `Retry-After`), até com o PIN certo; sem `ADMIN_PIN` é `409 ADMIN_PIN_NOT_CONFIGURED`. `DELETE /admin/session` revoga o token enviado (`204`); token forjado ou vencido é ignorado. O token é assinado (HMAC-SHA256) sem sessão guardada: com `ADMIN_SESSION_SECRET`, reiniciar a API não derruba ninguém e trocar o segredo revoga tudo; sem o segredo (rede local), a chave é aleatória por processo. A revogação (sair) fica em memória, nesta instância. Prazo além do TTL ou assinatura adulterada não valem; PIN e assinatura são comparados em tempo constante. Em produção `ADMIN_SESSION_SECRET` é obrigatório (32+ caracteres).
- **PIN por perfil (A2):** cada tenant pode ter PIN próprio (`tenants.admin_pin_hash`, scrypt `scrypt$16384$8$1$<sal>$<hash>`). `GET/POST/DELETE /admin/session` valem para o tenant da requisição: `POST` aceita o PIN do perfil e, se o perfil não tem PIN, o `ADMIN_PIN` (PIN mestre). O token v2 (`v2.<tenantId|*>.<prazo>.<nonce>.<assinatura>`) só vale no próprio tenant, e a assinatura cobre uma impressão do hash atual: trocar o PIN derruba as sessões daquele perfil. O bloqueio de 5 erros é por perfil e IP (`<tenantId>:<ip>`); perfil sem PIN, que confere o mestre, conta na chave `master:<ip>`. Em produção, `POST /admin/session` e `POST /admin/master-session` têm limite de 10/min por IP cada. `POST /admin/master-session { pin }` devolve um token mestre (escopo `*`, 15 minutos), exigido por `POST /tenants`, `PUT /tenants/:id` e `PUT /tenants/:id/pin` (`MASTER_ONLY` no guard); o token mestre não abre perfil com PIN próprio. Sem `ADMIN_PIN` (desenvolvimento e E2E), `DEV_ADMIN_MODE=true` vale como admin de todo perfil e como mestre, e os PINs de perfil são ignorados.
- **Web:** o admin inteiro fica atrás do `AdminPinGate` (`admin/layout.tsx`): com PIN na API e sem sessão, só aparece a tela do PIN, sem montar menu nem consultas; se `GET /admin/session` falha, mostra erro e não abre. O token fica no `localStorage` deste navegador e `apiFetch` e os downloads o enviam. O botão da barra superior (`AdminModeToggle`) alterna o modo global em desenvolvimento ou, com PIN, só "Sair do modo admin", que revoga a sessão e volta à tela do PIN.

### Dados pessoais

Minimização (14/11/2026, migration `0013_athlete_birth_year_no_email.sql`): o atleta guarda só nome, gênero, ano de nascimento (`birthYear`, de 1900 ao ano corrente, opcional), nacionalidade e clube. Não há e-mail, CPF, telefone, data completa nem upload de foto. O ano de nascimento é dado pessoal: endpoints públicos nunca o devolvem (nem e-mail, CPF, telefone ou data, se um dia voltarem): usam `publicAthleteColumns` (`apps/api/src/db/public-columns.ts`). Logs não registram dados pessoais. As imagens de compartilhamento e as exportações seguem a mesma regra: só nome, clube, colocação e pontos (ver "Compartilhamento e exportações").

### Busca pública de atletas

`GET /athletes/search?q=` é público (não exige modo admin) e alimenta a busca da home. `q` é aparado e tem de 2 a 80 caracteres; fora disso, `400 VALIDATION_ERROR`. `page` (padrão 1) e `pageSize` (padrão 10, máximo 25). A resposta é `{ data, pagination }`, ordenada por nome, com apenas campos públicos: `id`, `publicCode`, `name`, `gender`, `nationality`, `photoUrl`, `active`, `clubName` e `clubSlug` (clube ativo no tenant padrão, `null` sem vínculo). Nunca devolve o ano de nascimento. Atletas excluídos (`deletedAt`) ficam de fora; inativos aparecem, como no perfil público.

A busca ignora caixa e acentos ("jose" encontra "José") com `lower` e `translate` do Postgres, sem extensão, para as letras acentuadas do português. Vários termos separados por espaço (até 5) precisam aparecer todos no nome, em qualquer ordem. `%`, `_` e `` do usuário são escapados e valem como texto. A regra mora em `apps/api/src/domain/athlete-search.ts`. A rota é estática e o Fastify a prioriza sobre `/athletes/:id`.

`q` com exatamente 6 dígitos, o primeiro de 1 a 9 (`isAthleteCode`, `packages/validators`), também encontra o atleta pelo código público, além do nome. Vale para a busca pública e para `GET /athletes?search=` do admin.

### Tenant

O tenant de cada requisição é resolvido no servidor por um hook global `onRequest` (`middleware/tenant-scope.ts`), registrado antes do guard; `tenantId` enviado no corpo é ignorado. A regra fica em `domain/tenant-scope.ts`:

1. Rotas globais não checam dono: `/health`, `/tenants*`, `/dev/*` e `/admin/*`. Elas ainda recebem o perfil do `X-Tenant` (ou o padrão), que `/admin/session` usa.
2. Cabeçalho `X-Tenant: <slug>`: resolve o tenant; slug desconhecido é `404 TENANT_NOT_FOUND`.
3. Recurso no caminho (`:id` conforme o primeiro segmento, `:tournamentId`, `:categoryId`, `:drawId`, `:matchId`, `:registrationId`, `:rankingId`, `:ruleId`, `:athleteId`, `:opponentId`): o dono precisa ser o tenant da requisição, senão `404 TENANT_MISMATCH`. Sem cabeçalho, o tenant vira o dono (SSE e links de CSV funcionam sem cabeçalho). Recurso inexistente segue para o handler, que responde o 404 dele.
4. Sem cabeçalho e sem recurso: `DEFAULT_TENANT_SLUG`, ou o único tenant cadastrado.

O handler lê o tenant com `requestTenantId(request)`. IDs de outro recurso no corpo (`athleteId`, `athlete2Id`, `pairId`, `clubId`, `targetAthleteId`, `categoryId`) passam por `assertInTenant`: fora do tenant, 404 com o código do recurso. Buscas por slug (`/tournaments/by-slug`, `/clubs/by-slug`) e a importação de torneio (casamento de atletas pelo nome) olham só o tenant da requisição. Uma rota nova com parâmetro sem dono conhecido quebra o teste `tenant-scope.routes.test.ts`. O diretório de tenants fica em cache em memória (uma instância). Cada tenant é um perfil com tipo (`confederation`, `federation`, `club`, `private`). Todo atleta pertence a um tenant (`athletes.tenant_id`); avulsos ficam no tenant do torneio. Slugs de clube e de torneio são únicos por tenant. `GET /tenants` e `GET /tenants/:id` devolvem só `publicTenantColumns` (`id`, `name`, `slug`, `type`, `country`, `logoUrl`), nunca `admin_pin_hash`. **Importar atleta de outro perfil (Fase B):** `POST /athletes/import-candidates` (admin) recebe `{ people: [{ name?, birthYear?, code? }] }` (1 a 200; cada pessoa com `code` de 6 dígitos, ou `name` de 2 a 80 caracteres e `birthYear`) e devolve `{ data: Candidate[][] }` alinhado a `people` (exceção à paginação: lote, até 5 por pessoa). Candidato é atleta de outro perfil, não excluído e não avulso, cujo código ainda não está (ativo) no perfil da requisição; casa pelo código exato, ou pelo nome normalizado (`fold`, o mesmo do pareamento de avulsos) com o mesmo ano conhecido dos dois lados; código antes de nome, um por código, o mais antigo. `Candidate = { id, publicCode, name, gender, nationality, photoUrl, tenantName, tenantSlug }`: nunca o ano. O mesmo nome normalizado com anos diferentes no mesmo lote é `400 VALIDATION_ERROR`, para a sugestão não servir de oráculo do ano; entre várias requisições o risco fica para o limite de requisições. A consulta lê até 1.000 linhas por lote. É `POST` para nome e ano não caírem no log da API. `POST /athletes/import-from-profile { sourceAthleteId, birthYear? }` cria no perfil da requisição uma cópia com código, nome, gênero, nacionalidade e foto da origem, o ano digitado pelo admin (nunca o da origem) e `imported_from_athlete_id`/`imported_from_tenant_id`; sem afiliação. Origem inexistente, excluída ou avulsa: `404 SOURCE_ATHLETE_NOT_FOUND`; código já ativo no perfil: `409 ATHLETE_ALREADY_IN_PROFILE` (`details.athleteId`; importações simultâneas do mesmo código no perfil são serializadas por advisory lock). `POST /athletes/import-csv` aceita `sourceAthleteId` por linha (mesma regra, erro na linha) e devolve também `imported` (contido em `created`). `sourceAthleteId` não passa por `assertInTenant`: é de outro perfil por definição.

**Vínculos entre perfis (Fase C):** um perfil pai lê dados públicos de perfis filhos com vínculo aceito (tabela `tenant_links`). O pai propõe (`POST /tenant-links { childTenantId }`, admin do pai), o filho aceita (`POST /tenant-links/:linkId/accept`, admin do filho) e qualquer dos dois revoga (`DELETE /tenant-links/:linkId`; no pedido pendente, é recusar ou cancelar). `GET /tenant-links` (admin) lista os vínculos pendentes e aceitos do perfil, como pai ou filho, com `{ id, status, createdAt, acceptedAt, parent, child }` (perfis em `publicTenantColumns`), paginado. Erros: `404 TENANT_NOT_FOUND`, `409 TENANT_LINK_CYCLE` (inclui o próprio perfil), `409 TENANT_LINK_EXISTS` (`details.linkId`), `404 TENANT_LINK_NOT_FOUND`. A leitura vai um nível só: o pai lê os filhos diretos, nunca os netos; um perfil pode ser pai e filho, e um filho pode ter vários pais, mas ciclo (contando pendentes) é proibido (`domain/tenant-links.ts`, `wouldCreateCycle`). Criar e aceitar rodam sob advisory lock. `revoked` é o estado final: a linha não é apagada e não tem `deleted_at`. As rotas usam o perfil da requisição (`X-Tenant`); `:linkId` não tem dono único e o handler filtra por pai ou filho. `isTenantVisible` continua só o próprio perfil: o pai não lê recurso do filho pelo caminho; lê só por consultas explícitas — `GET /tournaments?public=true&children=true` (torneios não rascunho do perfil e dos filhos aceitos; `children=true` sem `public=true` é `400`) e, na Fase C2, o ranking. Toda linha de `GET /tournaments` aceita `sort=asc|desc` (data de início; padrão `desc`) e traz `tenantSlug` e `tenantName`. A home pública busca uma lista por situação (`in_progress` nas duas ordens, `registration_open` e `registration_closed` em `asc`, `completed` em `desc`; sem repetir, e em andamento com os mais novos primeiro, ordem que "Ao vivo agora" usa), cada uma com até 100, para que muitos torneios recentes não escondam um em andamento mais antigo. O portal do pai lista os torneios dos filhos com o nome do perfil de origem e link para `/p/<filho>/t/<slug>`.

O tenant por requisição, o PIN por perfil e as rotas `/p/[perfil]` estão em [`PLANO_PERFIS.md`](PLANO_PERFIS.md) (fases A2 e A3).

**Código público do atleta:** todo atleta tem `publicCode`, inteiro de 6 dígitos de 100000 a 999999 (nunca começa com 0), sorteado com `crypto.randomInt` na criação (cadastro, CSV, avulso, importação de torneio) e mostrado no admin e no perfil público. Na emissão, é inédito entre todos os tenants e nunca reaproveitado, nem de atleta excluído (índice `athletes_public_code_origin_unique` sobre os originais); a cópia importada de outro perfil (Fase B) repete o código da origem e é única por perfil (`athletes_tenant_public_code_unique`, parcial). O código é o elo da mesma pessoa entre perfis: a alocação roda numa transação sob `pg_advisory_xact_lock` e sorteia de novo os códigos já usados. A regra mora em `apps/api/src/domain/athlete-code.ts` e `services/athlete-codes.ts`. Não é dado pessoal e entra em `publicAthleteColumns`.

### Endpoints

| Recurso | Endpoints |
|---|---|
| Atletas | `GET/POST /athletes` (`?guest=true` lista só os avulsos), `GET/PUT/DELETE /athletes/:id`, `POST /athletes/:id/merge` (admin; junta avulso a atleta cadastrado ou a outro avulso, ver Avulsos), `PUT /athletes/:id/guest` (admin; edita avulso, ver Avulsos), `GET /athletes/search` (público), `GET /athletes/:id/profile` (público), `GET /athletes/:id/stats` (público), `GET /athletes/:id/head-to-head/:opponentId` (público), `GET /athletes/export.csv` (admin, CSV), `POST /athletes/import-csv` (por linha: `birthYear` inteiro de 1900 ao ano corrente, ou vazio; linha inválida entra em `errors` e as demais são criadas) |
| Afiliações | `GET/POST /athletes/:athleteId/affiliations`, `PATCH/DELETE /affiliations/:id` |
| Clubes | `GET/POST /clubs`, `GET/PUT/DELETE /clubs/:id`, `GET /clubs/by-slug/:slug`, `GET /clubs/:id/profile`, `GET /clubs/:id/athletes/export.csv` (admin, CSV) |
| Duplas | `GET/POST /pairs`, `GET/PUT/DELETE /pairs/:id` (desativar é `PUT { active: false }`) |
| Torneios | `GET/POST /tournaments` (lista: `public=true` esconde rascunhos, `status=<situação>` filtra), `GET/PUT/DELETE /tournaments/:id`, `GET /tournaments/by-slug/:slug`, `GET /tournaments/:id/public-summary`, `POST /tournaments/:id/transition`, `POST /tournaments/:id/finalize`, `POST /tournaments/:id/reopen` |
| Categorias | `GET/POST /tournaments/:id/categories`, `PATCH/DELETE /tournaments/categories/:categoryId` (ver "Configuração da categoria") |
| Vagas de outra categoria | `GET /tournaments/:id/qualifier-slots` (admin, `ADMIN_ONLY_READS`; array `[{ registrationId, categoryId, sourceCategoryId, sourceCategoryName, placement, label, state, participantName, notes }]`, com `state` em `open`, `filled` ou `void`; `404 TOURNAMENT_NOT_FOUND`). A configuração vai no `PATCH` da categoria (ver "Configuração da categoria") |
| Inscrições | `GET /tournaments/categories/:categoryId/registrations` (público; inclui `finalPlacement`, preenchida só com o torneio encerrado), `POST /tournaments/categories/:categoryId/register`, `GET /registrations/tournament/:tournamentId` (admin), `GET /tournaments/:id/registrations/export.csv` (admin, CSV), `GET /tournaments/:id/results/export.csv`, `GET /tournaments/:id/schedule/export.csv` e `GET /tournaments/:id/standings/export.csv` (públicos, CSV), `PATCH /registrations/:registrationId`, `POST /registrations/:registrationId/approve`, `DELETE /tournaments/registrations/:registrationId` |
| Jogadores do torneio | `GET /athletes/:athleteId/upcoming-matches` (público; `{ data: [{ tournament, matches }], pagination }`: em cada torneio do tenant com inscrição aprovada dele, encerrada ou em andamento, as partidas ao vivo ou a jogar, a próxima primeiro) e `GET /tournaments/:id/players?q=` (público; busca entre as inscrições aprovadas pelo nome, sem acento nem caixa, mínimo 2 e máximo 80 caracteres; `{ data: [{ athleteId, name, categories }], pagination }`, `page` e `pageSize` (padrão 20, máximo 50)) e `GET /tournaments/:id/players/:athleteId/matches` (público; `{ tournament, athlete, matches, nextMatchId }`, só partidas de chaves publicadas, ver `/t/[slug]/jogador/[athleteId]`; `404 PLAYER_NOT_FOUND`). Só nomes, nenhum dado pessoal |
| Chaves e partidas | `GET /tournaments/:id/brackets` (público: todas as chaves publicadas do torneio de uma vez, `[{ category, draw, matches, registrations, results }]`, uma chave por categoria, em ordem de disciplina e nome; inscrições só com nomes; torneio em rascunho ou inexistente `404 TOURNAMENT_NOT_FOUND`), `GET /tournaments/categories/:categoryId/draws`, `POST /draws/generate/:categoryId`, `POST /draws/:drawId/redraw`, `DELETE /draws/:drawId`, `POST /draws/:drawId/publish`, `POST /draws/:drawId/unpublish`, `GET /draws/:drawId/matches`, `GET /draws/:drawId/standings` (público), `POST /draws/:drawId/knockout`, `POST /draws/:drawId/swiss/next-round`, `PATCH /draws/matches/:matchId/schedule`, `GET/POST /draws/matches/:matchId/result` |
| Agenda automática | `POST /tournaments/:id/schedule/auto`, `POST /tournaments/:id/schedule/clear` |
| Placar ao vivo | `GET /tournaments/:id/live` (SSE, público), `GET /tournaments/:id/live/matches` (público), `GET /tournaments/:id/live/queue` (público), `POST /draws/matches/:matchId/live/start`, `.../live/point`, `.../live/undo`, `.../live/finish`, `.../live/cancel` |
| Pontos e rankings | `POST /tournaments/:tournamentId/award-points`, `GET/POST /rankings`, `GET/PUT/DELETE /rankings/:rankingId`, `GET /rankings/:rankingId/entries`, `GET /rankings/:rankingId/entries/export.csv` (público, CSV), `POST /rankings/:rankingId/recalculate`, `GET /rankings/:rankingId/tournaments`, `POST/DELETE /rankings/:rankingId/tournaments/:tournamentId`, `GET/POST /rankings/:rankingId/point-rules`, `POST /rankings/:rankingId/point-rules/bulk`, `PUT/DELETE /rankings/:rankingId/point-rules/:ruleId` |
| Tenants | `GET /tenants`, `GET /tenants/:id`, `GET /tenants/by-slug/:slug` (públicos, `publicTenantColumns`), `POST /tenants { name, slug, type, country?, logoUrl?, pin }` (mestre; `201` ou `409 SLUG_TAKEN`), `PUT /tenants/:id` (mestre; slug imutável), `PUT /tenants/:id/pin { pin }` (mestre). Perfil não é excluído pela API |
| Vínculos | `GET /tenant-links` (admin), `POST /tenant-links`, `POST /tenant-links/:linkId/accept`, `DELETE /tenant-links/:linkId` (ver Tenant, "Vínculos entre perfis") |
| Dashboard | `GET /dashboard/stats`, `GET /dashboard/recent-matches`, `GET /dashboard/upcoming-matches`, `GET /dashboard/attention` (só admin, pelo guard; `{ liveMatches, items }`: partidas ao vivo agora nos torneios em andamento e uma linha por torneio ativo e tipo — `pending_registrations`, `missing_draws` (categorias com 2 ou mais aprovadas e sem chave, só depois das inscrições), `unpublished_draws` — com `count`; regra em `domain/attention.ts`; só contagens e nomes, sem dado pessoal) |

O contrato detalhado de inscrições está em [`api/tournament-registrations.md`](api/tournament-registrations.md).

## Modelo de dados

A fonte única do schema é `apps/api/src/db/schema.ts`. Toda tabela tem `id` (texto, UUID), `createdAt` e `updatedAt`.

Enums:

| Enum | Valores |
|---|---|
| `gender` | `M`, `F` |
| `discipline` | `MS`, `WS`, `MD`, `WD`, `XD` |
| `tournament_status` | `draft`, `registration_open`, `registration_closed`, `in_progress`, `completed`, `cancelled` |
| `tournament_level` | `local`, `regional`, `state`, `national`, `international` |
| `draw_type` | `single_elimination`, `round_robin`, `group_then_elimination` |
| `match_status` | `pending`, `in_progress`, `completed`, `walkover`, `retired` |
| `ranking_status` | `active`, `inactive`, `archived` |
| `registration_status` | `pending`, `approved`, `rejected` |
| `tenant_type` | `confederation`, `federation`, `club`, `private` |
| `tenant_link_status` | `pending`, `accepted`, `revoked` |

Tabelas:

| Tabela | Papel |
|---|---|
| `tenants` | Perfil: confederação, federação, clube ou privado (`type`); `admin_pin_hash` reservado para o PIN por perfil (A2) |
| `tenant_links` | Vínculo pai ↔ filho entre perfis (`status`, `accepted_at`, `revoked_at`); par único entre pendentes e aceitos; nunca o próprio perfil; sem soft delete (`revoked` é o fim) |
| `clubs` | Clube de um tenant; slug único por tenant |
| `athletes` | Atleta de um tenant (`tenant_id`); `public_code` (6 dígitos, check 100000–999999; único global entre originais, único por perfil entre ativos), `imported_from_athlete_id` e `imported_from_tenant_id` (cópia de outro perfil; os dois juntos ou nenhum), nome, gênero, ano de nascimento (opcional), nacionalidade |
| `athlete_affiliations` | Vínculo histórico atleta ↔ clube ↔ tenant (`startedAt`, `endedAt`) |
| `pairs` | Dupla de dois atletas numa disciplina |
| `tournaments` | Torneio de um tenant, com status, nível, `pointsAwarded` e `courtCount` (quadras disponíveis para chamar partidas); slug único por tenant |
| `tournament_categories` | (vagas de outra categoria: `qualifier_source_category_id`, FK da própria tabela, e `qualifier_slot_count`, ambos nulos ou ambos preenchidos; check `categories_qualifier_pair` com quantidade de 1 a 8 e origem diferente da própria categoria; índice `categories_qualifier_source_idx`.) Categoria de um torneio: disciplina, formato, limite de inscrições, número de cabeças de chave, pontuação (`points_per_set`, `set_point_cap`, `sets_to_win`) e padrão do sorteio (`draw_config`) |
| `tournament_registrations` | (vaga de outra categoria: `qualifier_placement` marca a vaga reservada ao colocado N de outra categoria, sem atleta nem nenhuma dupla até a origem terminar; o check `registrations_athlete_xor_pair` aceita essa exceção; índice único parcial `registrations_category_qualifier_unique` em categoria + colocação, só ativas.) Inscrição numa categoria: `athleteId` (simples) XOR `pairId` (duplas, constraint `registrations_athlete_xor_pair`), seed, `status` e `notes`. Índices únicos parciais impedem o mesmo atleta ou dupla duas vezes na categoria (recusadas e excluídas não ocupam a vaga) |
| `draws` | Chave de uma categoria; `published` bloqueia o ressorteio |
| `matches` | Partida: `round`, `position`, duas inscrições, `nextMatchId`, status, agenda, quadra, `round_label` opcional e, em grupos + eliminatória, `group_key` e `stage` |
| `match_results` | Um registro por set; só resultado oficial |
| `match_live_states` | Placar provisório de uma partida em andamento: sequência de pontos (`points`, jsonb de 1 ou 2) e `version`; uma linha por partida (índice único em `match_id`) |
| `rankings` | Ranking de um tenant por disciplina e ano, com `countBestResults` e `minTournamentsRequired`; slug único por tenant |
| `point_rules` | Pontos por colocação para um ranking, por nível (e opcionalmente disciplina), com multiplicador e bônus de participação |
| `ranking_tournaments` | Torneios que pontuam num ranking |
| `ranking_entries` | Posição calculada de um atleta ou dupla num ranking |

Soft delete (`deletedAt`) vale para atletas, clubes, torneios, categorias, inscrições, duplas, rankings, regras de pontos e vínculos ranking ↔ torneio. Registros de negócio nunca são apagados fisicamente, porque resultados e rankings dependem deles. Listas, buscas e a geração de chave ignoram excluídos; nomes em chaves e históricos continuam aparecendo. Colunas únicas usam índice único parcial `WHERE deleted_at IS NULL`. Restauração será só pela API; ainda não há rota para isso.

## Regras de negócio

### Atletas, clubes e duplas

- Um atleta tem no máximo um clube ativo por vez (`409 ACTIVE_AFFILIATION_EXISTS`). Afiliações são históricas: encerram com `endedAt`.
- Gênero por disciplina: `MS`/`MD` só masculino, `WS`/`WD` só feminino, `XD` um de cada. A API de inscrição valida a regra (`422 GENDER_INCOMPATIBLE`), a interface filtra os atletas, e `award-points` e o ranking continuam ignorando combinações incompatíveis. A regra mora em `apps/api/src/domain/eligibility.ts`.

### Torneio oficial e amistoso

- `tournaments.kind` (migration `0009`, enum `tournament_kind`): `official` (padrão) ou `friendly`. O amistoso guarda tudo (categorias, formatos de chave, inscrições, resultados, agenda, colocação final no encerramento), mas **nunca pontua**: `award-points` responde `422 FRIENDLY_TOURNAMENT`, o vínculo manual com ranking (`POST /rankings/:id/tournaments/:tournamentId`) também, e o motor de ranking ignora torneios amistosos (inclusive nos rankings `autoInclude`).
- **Virar oficial depois:** `PUT /tournaments/:id` com `kind: 'official'` (Configurações > Tipo). Se o torneio já está encerrado, basta distribuir os pontos em seguida. **Voltar para amistoso** só é possível se os pontos ainda não foram distribuídos (`409 POINTS_ALREADY_AWARDED`; reabrir o torneio tira os pontos).
- **Criação pela tela:** botão "Novo torneio" em `/admin/tournaments` (`CreateTournamentDialog`): tipo (oficial ou amistoso), nome, endereço (slug, derivado do nome e editável), nível, datas, cidade, estado e local. Slug repetido: `409 SLUG_TAKEN`. Ao criar, abre o torneio em rascunho para configurar categorias (disciplina, formato de chave e limite de inscrições), inscrições e o resto. O selo "Amistoso" aparece na lista, no cabeçalho e no portal público.

#### Avulsos (jogadores sem cadastro, só no amistoso)

- **Modelo:** `athletes.guest` (migration `0014_athlete_guest.sql`, padrão `false`) e `athletes.guest_tenant_id` (migration `0015_guest_tenant.sql`): a federação do avulso, a do torneio em que nasceu (os já existentes foram preenchidos pela primeira inscrição). O avulso é um atleta comum criado só com nome, gênero e, se informado, ano de nascimento: sem clube, filiação nem dado pessoal. Por ser atleta, o torneio amistoso pode **virar oficial depois** e distribuir pontos sem retrabalho; o avulso pode ser **juntado** a um atleta cadastrado (abaixo).
- **Lista colada:** `POST /tournaments/categories/:categoryId/guests` (admin), corpo `{ text }`: um inscrito por linha, dupla como `Ana Souza / Bia Lima` (na mista, homem primeiro), ano opcional entre parênteses (`Ana Souza (2001)`), até 256 linhas. Exige nome e sobrenome. O gênero vem da disciplina (simples e dupla masculina = M, feminina = F; mista = M / F). Só em torneio `friendly` (`409 TOURNAMENT_NOT_FRIENDLY`) que aceite inscrição (`409 TOURNAMENT_LOCKED`). Lista com erro responde `422 GUEST_LIST_INVALID` com `details.errors` (`{ line, message }`) e não grava nada; inclui pessoa repetida na lista e as regras de elegibilidade (já inscrito, vagas). Sucesso: `201 { registered, athletesCreated, athletesReused }`, com as inscrições já **aprovadas** e as duplas criadas ou reaproveitadas (dupla inativa é erro da linha). Lotes simultâneos se serializam por um lock global de avulsos (`pg_advisory_xact_lock`), também usado pela planilha amistosa.
- **Pareamento** (`domain/guest-list.ts`, `matchGuest`): o nome completo sem acento, caixa nem pontuação, com o mesmo gênero, reaproveita o avulso existente, inclusive de outro amistoso. O pareamento é só entre avulsos da federação do torneio (`guest_tenant_id`): o mesmo nome em outra federação é outra pessoa. Se os dois anos de nascimento são conhecidos e diferentes, são homônimos e cria-se outro avulso; entre vários, prefere o de mesmo ano e depois o mais antigo. Um ano novo preenche o do avulso que não tinha. **Nunca** casa com atleta cadastrado. Assim o jogador que joga simples e dupla é a mesma pessoa nas duas categorias.
- **Planilha:** a importação (`POST /import/tournament`) de um torneio com tipo amistoso segue a mesma regra: os nomes casam só com avulsos de mesmo gênero (sem gênero na linha, o nome decide), os novos nascem avulsos, e o clube é ignorado, inclusive para juntar a mesma pessoa (avulso não é filiado).
- **Onde aparecem:** fora da lista e da exportação de Atletas do admin (`GET /athletes` filtra `guest = false`, salvo `?guest=true`; `GET /athletes/export.csv` só cadastrados); na aba Avulsos de Atletas; na busca pública e no perfil público aparecem como qualquer jogador; dentro do torneio (inscrições, chave, agenda, resultados, ao vivo, página pública) são jogadores como os outros.
- **Inscrever avulso já existente:** no "Inscrever" da aba Inscrições, busca com 3 letras ou mais também lista os avulsos do perfil (`GET /athletes?guest=true&search=`), depois dos cadastrados, para inscrever o mesmo jogador em outra categoria.
- **Juntar com atleta cadastrado:** `POST /athletes/:id/merge` (admin), corpo `{ targetAthleteId }`. Só avulso → cadastrado ou → outro avulso da mesma federação (`guest_tenant_id`), pessoas diferentes e mesmo gênero (`409 ATHLETE_NOT_GUEST`, `409 TARGET_OTHER_FEDERATION`, `422 SAME_ATHLETE`, `422 GENDER_MISMATCH`; `404 ATHLETE_NOT_FOUND`/`TARGET_NOT_FOUND`). Numa transação com o lock global de avulsos: as inscrições de simples passam para o atleta; em cada dupla o avulso é trocado pelo atleta, ou, se o atleta já tem dupla com o mesmo parceiro na mesma disciplina, as inscrições vão para ela e a do avulso é excluída (soft delete); só se reaproveita dupla ativa; duplas já excluídas do avulso também trocam o avulso pelo atleta, para o histórico acompanhar; entradas de ranking também passam (os dois no mesmo ranking é `409 MERGE_CONFLICT`); inscrição criada ao mesmo tempo que viole índice único vira `409 MERGE_CONFLICT`; o ano de nascimento do avulso preenche o do atleta se faltar; o avulso recebe `deletedAt`. Se os dois já estão inscritos (inscrição não recusada) na mesma categoria, ou o avulso tem dupla com o próprio atleta, responde `409 MERGE_CONFLICT` (`details.categories` com os nomes) e nada muda. Regra pura em `domain/guest-merge.ts`. Tela: Atletas › Avulsos › "Juntar com atleta" abre um diálogo com a busca de atletas do mesmo gênero; o erro aparece no diálogo.
- **Editar avulso no torneio:** `PUT /athletes/:id/guest` (admin), corpo `{ name?, birthYear?, gender?, mergeIntoId? }`. Só avulso (`409 ATHLETE_NOT_GUEST`); nome com nome e sobrenome (até 120 caracteres), ano de 1900 ao ano corrente ou `null`, gênero `M`/`F`; `400 VALIDATION_ERROR` fora disso. A edição vale para o jogador em todo lugar (é o mesmo registro). Se o resultado casa com outro atleta do mesmo gênero (mesmo nome normalizado e anos compatíveis, como no pareamento da lista colada: avulsos da mesma federação e cadastrados do perfil), nada é salvo e a resposta é `409 NAME_CONFLICT` com `details.candidate = { id, name, gender, birthYear, guest, publicCode, registrations[] }` (até 10 `Torneio — Categoria`). Reenviar a mesma edição com `mergeIntoId` (o `id` do candidato) edita e junta numa transação, com as regras e os conflitos de "Juntar" (inclusive `409 MERGE_CONFLICT` se os dois estão na mesma categoria); resposta `{ id, name, merged: true }`. Sem conflito: `{ id, name, gender, birthYear, merged: false }`. Gênero diferente do da categoria é permitido: a inscrição vem com `athleteGenderMismatch`/`athlete2GenderMismatch` (regra em `domain/gender-mismatch.ts`; na mista só marca se os dois são do mesmo sexo) e a tela a destaca. A resposta de inscrição traz também `athleteGender`, `athleteGuest` (e `athlete2…`). Tela: na aba Inscrições do amistoso, "Editar jogador" abre o diálogo (nome, ano, gênero); o conflito vira um diálogo de confirmação com os dados do atleta que absorve o jogador.
- **Tela:** na aba Inscrições de um torneio amistoso, o botão "Colar lista" abre o campo de texto da categoria escolhida; os erros aparecem por linha, e o resumo mostra quantas inscrições e jogadores novos ou já conhecidos entraram.

### Importação de torneio por planilha

Dois caminhos, com a mesma leitura, validação e gravação (`domain/tournament-import.ts`, `routes/import-tournament.ts`, contrato em `packages/validators/src/tournament-import.ts`). O navegador lê o arquivo (`read-excel-file`; `.xlsx` ou `.csv`) e envia as linhas como texto; a API normaliza os rótulos em português, valida tudo e grava numa transação.

- **Para dentro de um torneio já criado (fluxo principal):** `POST /tournaments/:id/import` (admin), corpo `{ dryRun, categories, entries }` (`importIntoTournamentSchema`, sem a aba Torneio). O organizador cria e configura o campeonato na plataforma e a planilha traz categorias e inscritos. Categoria com o mesmo nome (sem acento nem caixa) de uma do torneio recebe as inscrições e mantém a configuração de lá (aviso na verificação); disciplina diferente é erro; disciplina em branco usa a de lá. Inscrito pode apontar para categoria que só existe na plataforma. Categoria nova é criada com disciplina, formato, limite e pontuação da planilha. Quem já está inscrito na categoria (inscrição não recusada) conta para "repetido" e para as vagas. Categoria com chave sorteada não recebe inscrição (erro na linha). Só com o torneio em rascunho ou com inscrições abertas ou encerradas (`409 TOURNAMENT_LOCKED`); `404 TOURNAMENT_NOT_FOUND`. Na gravação, o torneio e as categorias que recebem inscrições são travados (`FOR UPDATE`, a mesma trava da inscrição pela tela e do sorteio) e o estado delas (inscritos, contagem, chave) é conferido de novo: se mudou desde a verificação, ou se o índice único de inscrição recusar alguém, nada é gravado e a resposta é `409 IMPORT_STALE` (verifique de novo). Duas categorias do torneio com o mesmo nome a menos de acento ou caixa são ambíguas: a linha que as cita é erro. Nome igual ao de uma categoria excluída cria uma categoria nova. Em torneio amistoso valem as regras dos avulsos: o nome casa só com avulso, nunca com atleta cadastrado já inscrito pela tela. O resumo traz `existingCategories` (categorias da plataforma que receberam inscrições) e `categories` conta só as novas. Tela: botão "Importar planilha" no cabeçalho do torneio (nesses status), diálogo "Importar inscrições por planilha" sem os dados do torneio; depois de gravar, a página recarrega.
- **Criando um torneio novo:** `POST /import/tournament` (admin), botão "Importar planilha" em `/admin/tournaments`. O torneio nasce em rascunho, com os dados da aba Torneio ou preenchidos na tela.

- **Modelo:** arquivos versionados em `apps/web/public/modelos/` (`modelo-importacao-campeonato.xlsx` e `.csv`), gerados por `pnpm --filter web template:import` (`apps/web/scripts/build-import-template.mts`, com `exceljs` só em desenvolvimento) a partir das colunas, opções, exemplos e instruções de `apps/web/src/lib/tournament-import.ts`. O `.xlsx` tem as abas `Instruções`, `Categorias` (Nome, Disciplina, Formato, Máx. inscrições, Pontuação) e `Inscritos` (Categoria, Atleta, Parceiro(a), Sexo, Sexo do parceiro(a), Clube, Clube do parceiro(a), Cabeça de chave, Situação), com cabeçalho verde fixo, filtro, faixas alternadas e listas de opções (disciplina, formato, pontuação, sexo, situação; a Categoria sugere as da aba Categorias, mas aceita outra). A aba `Torneio` continua aceita na leitura. **Linhas de exemplo** (exatamente as categorias e os pares categoria + atleta de exemplo do modelo) são ignoradas pela leitura, que avisa quantas pulou; um nome real parecido entra normalmente: o modelo pode ser preenchido por cima delas. Os botões "Baixar modelo (.xlsx/.csv)" são links para esses arquivos.
- **Pontuação** (coluna da categoria): `21` (padrão, teto 30), `15` (teto 21) ou `11` (melhor de 5, teto 15), ou o rótulo do modelo; outro valor é erro.
- **CSV:** uma tabela só (`;` ou `,`, com BOM): as colunas de Inscritos mais `Disciplina`, `Formato`, `Máx. inscrições` e `Pontuação`, que valem para a categoria na primeira linha dela. Os dados do torneio são preenchidos na própria tela. Sem aba `Categorias`, as categorias saem dessa coluna.
- **Planilha consolidada (`apps/web/src/lib/consolidated-import.ts`):** arquivo com cabeçalho `Mod/cat.` e `Nome 1` (e opcionais `Nome 2`, `GENERO 1/2`, `CLUBE 1/2` ou `Entidade`, `RK`) é lido nesse modo, uma aba por torneio (o diálogo pede a aba). O código vira disciplina e nome da categoria: `S`/`D` + `M`/`F`/`X` + faixa (`S` Sênior, `V` Veterano, `M`/`Mt` Master, `Sub N`) + nível (`A`-`D`, `I`-`III`); variantes de grafia caem na mesma categoria. Clube entre parênteses e ano de nascimento colados no nome são separados; linha `EXEMPLO` é ignorada; `RK` vira cabeça de chave (repetido na categoria é descartado); `Remanej.` é ignorado. Em duplas masculinas/femininas o sexo vem do código; em duplas mistas é completado pelo que a planilha mostra da pessoa em outras categorias (e o parceiro é o oposto); sem nenhuma informação vale a convenção da planilha, mulher em `Nome 1` e homem em `Nome 2`. Linha sem parceiro(a) continua sendo erro. Códigos ambíguos (`DF/DX`) ou com `?` são ignorados/lidos com aviso. O torneio sai como oficial quando a aba tem clube (os clubes que não existem são criados e os atletas novos, filiados) e como amistoso quando não tem (o tipo pode ser trocado na tela), com o nome da aba; datas são informadas na tela. Tudo passa pela mesma verificação (`dryRun`) do modelo.
- **Rótulos aceitos:** disciplina (`MS`, `Simples Masculino`, `Duplas Femininas`, `Misto`...), formato (Eliminação simples, Todos contra todos, Grupos + eliminatória, Suíço, Eliminação dupla; vazio = eliminação simples), tipo (Oficial, Amistoso), nível (Local a Internacional), sexo (M/F, Masculino/Feminino), situação (Aprovada, padrão; Pendente; Recusada), datas `DD/MM/AAAA` ou `AAAA-MM-DD`. Acento e caixa não importam.
- **Atletas:** reconhecidos pelo nome (sem diferenciar acento e caixa). Com nomes iguais, o clube atual desempata; sem isso é erro, para nunca inscrever a pessoa errada. Limitação (sem e-mail desde a minimização): dentro da planilha, nome + clube iguais são a mesma pessoa; um atleta cadastrado com nome único é reconhecido mesmo que o clube da planilha seja outro (sai um aviso); homônimos no mesmo clube precisam ter o nome diferenciado no cadastro antes da importação. Atleta novo exige o sexo e é criado (em Simples Masculino/Feminino o sexo é deduzido da categoria e um sexo informado que contradiga a categoria é erro; em Duplas o sexo de cada integrante precisa ser informado) e é criado com a afiliação ao clube informado; clubes que não existem são criados. A elegibilidade é a das inscrições normais (gênero da disciplina, vagas, repetido na categoria). Duplas existentes são reaproveitadas; as novas são criadas.
- **Verificar antes de gravar:** `dryRun` (padrão `true`) devolve o relatório sem gravar: `ok`, `errors` e `warnings` (aba, linha, campo, mensagem) e o `summary` (categorias, inscrições, atletas/clubes/duplas novos e existentes). Gravar com erro responde `422 IMPORT_INVALID` com o relatório em `details` e não grava nada. Endereço (slug) em branco é gerado do nome, com sufixo se já existir; informado e repetido é erro. Limites: 60 categorias e 3000 inscrições.
- **Web:** botão "Importar planilha" em `/admin/tournaments` (`ImportTournamentDialog`): escolhe o arquivo, ajusta os dados do torneio, "Verificar planilha" mostra resumo e erros, "Importar torneio" grava e abre o torneio. Qualquer mudança nos dados exige verificar de novo.

### Configuração da categoria

- **Campos** (migration `0016_category_config.sql`): nome, disciplina, formato (`drawType`), limite de inscrições (`maxEntries`, nulo = sem limite, mínimo 2), cabeças de chave (`seedCount`, 0 a 32), pontuação e padrão do sorteio. O torneio ganhou `registration_deadline` (data, informativa; quem fecha as inscrições continua sendo o ciclo de vida).
- **Pontuação** (`packages/validators/src/scoring.ts`, `ScoringRule`): `pointsPerSet` (5 a 30), `setPointCap` (teto, maior ou igual aos pontos, até 50; no teto o ponto seguinte decide; igual aos pontos = sem vantagem de 2) e `setsToWin` (1 a 3: set único, melhor de 3, melhor de 5). Padrão `21/30/2`. Modelos na tela: 21 pontos melhor de 3 (teto 30), 15 pontos melhor de 3 (teto 21) e 11 pontos melhor de 5 (teto 15), ou personalizado. No corpo da API vai como `scoring: { pointsPerSet, setPointCap, setsToWin }`. A regra vale para o placar ao vivo, a validação do resultado e o W.O.
- **Pontuação por fase** (migration `0024_round_scoring.sql`, `tournament_categories.round_scoring`, jsonb nulo): `roundScoring` em `POST/PATCH` da categoria, objeto `{ "groups"?: ScoringRule, "1"?: ScoringRule, "2"?, ... }`; a chave é `groups` (fase de grupos) ou o número da rodada da chave (1 final, 2 semifinal, 3 quartas, 4 oitavas, como em `matches.round`). Fase sem chave segue a pontuação da categoria (o padrão: nada muda); chave fora desse formato, `400`. Só vale para partidas de grupos (`stage = 'group'`), de eliminação simples (`stage` nulo) e da eliminatória dos grupos (`stage = 'knockout'`); suíço, todos contra todos e eliminação dupla seguem a categoria. A regra da partida (`scoringOfMatch`, em `packages/validators/src/scoring.ts`) vale para validar o resultado (`422` se o placar não fecha pela regra da fase), para o placar ao vivo e para o fim da partida ao vivo; o `GET` da partida ao vivo traz o `scoring` já resolvido. Mudar `roundScoring` conta como mudar a pontuação: bloqueado depois de partida em andamento (`category-config`). Modelo novo: `21x1` (21 pontos, set único, teto 30). Tela: em Configuração da categoria, "Pontuação por fase" (grupos, oitavas, quartas, semifinal, final; só modelos), e o diálogo de resultado usa a regra da rodada da partida.
- **Padrão do sorteio** (`drawConfig`, `categoryDrawConfigSchema`): `groupCount` e `advancePerGroup` (grupos + eliminatória), `swissRounds` (suíço) e `doubleEliminationReset` (eliminação dupla). O sorteio (`generate`/`redraw`) usa estes valores para o que o corpo não informar; `groupSize` no corpo substitui o `groupCount` padrão. Os limites que dependem dos inscritos continuam conferidos no sorteio.
- **Editar** (`PATCH /tournaments/categories/:categoryId`, admin): qualquer campo menos a disciplina (as inscrições dependem dela). Regra em `domain/category-config.ts`: formato só sem chave sorteada (`409 CATEGORY_HAS_DRAW`); pontuação só sem resultado nem partida ao vivo na chave (`409 CATEGORY_HAS_RESULTS`); limite não abaixo das inscrições ativas (`409 MAX_ENTRIES_BELOW_REGISTRATIONS`). Torneio encerrado ou cancelado: `409 TOURNAMENT_LOCKED`. `404 CATEGORY_NOT_FOUND`.
- **Excluir** (`DELETE /tournaments/categories/:categoryId`, admin, soft delete): só sem chave (`409 CATEGORY_HAS_DRAW`) e sem inscrições não recusadas (`409 CATEGORY_HAS_REGISTRATIONS`).
- **Tela** (aba Configurações): "Adicionar categoria" com todos os campos (os de grupos, suíço e dupla eliminação aparecem conforme o formato; a pontuação num seletor de modelos com "Personalizado"); cada categoria da lista mostra disciplina, formato, pontuação e limite, com os botões "Editar <nome>" (diálogo com os mesmos campos) e "Excluir <nome>" (confirmação). No sorteio, os campos de grupos e suíço mostram o padrão da categoria como sugestão.

- **Vagas de outra categoria** (migration `0022_qualifier_slots.sql`; regra em `domain/qualifier-slots.ts`, `packages/validators/src/qualifier.ts` e `services/qualifier-slots.ts`): a categoria de **destino** reserva `count` vagas para os melhores colocados de uma categoria de **origem** do mesmo torneio e da mesma disciplina, em qualquer formato. `PATCH /tournaments/categories/:categoryId` aceita `qualifierSlots: { sourceCategoryId, count } | null` (`null` desliga); o `GET` de categorias devolve `qualifierSourceCategoryId` e `qualifierSlotCount`.
  - **Limites:** o destino só pode ser `single_elimination` (`422 QUALIFIER_SLOTS_FORMAT`, também ao trocar o formato de um destino). `count` vai de 1 a 8 e cabe no formato da origem (`maxQualifierSlotsFor`): eliminação simples e grupos + eliminatória 2, eliminação dupla 4, todos contra todos e suíço 8 (`422 QUALIFIER_COUNT_TOO_HIGH`; trocar o formato da origem para um que não comporta o número recusa com `409 QUALIFIER_COUNT_TOO_HIGH`).
  - **Outros erros:** origem na mesma categoria, de outro torneio, de outra disciplina ou excluída: `422 QUALIFIER_SOURCE_INVALID`; ciclo entre categorias: `409 QUALIFIER_CYCLE`; destino com chave sorteada: `409 CATEGORY_HAS_DRAW`; excluir categoria que é origem: `409 CATEGORY_IS_QUALIFIER_SOURCE`. Cadeia é permitida: a origem de uma categoria pode ser destino de outra.
  - **Trocar ou desligar a origem** remove as vagas antigas (soft delete) e quem as ocupava. Mudar só a quantidade cria ou remove vagas.
  - **Estados da vaga:** aberta (inscrição aprovada, sem atleta nem dupla, com `qualifier_placement`), preenchida (ganhou o atleta ou a dupla do colocado) e bye (inscrição `rejected` com o motivo em `notes`, sem atleta nem dupla).
  - **Preenchimento automático:** ao terminar a origem (`isDrawFinished` e `computeDrawPlacements`), `syncQualifierSlots` preenche cada vaga com o colocado, na mesma transação do resultado (e do `redraw`). Vira bye, com aviso ao admin, quando o colocado já está inscrito no destino ou quando a colocação não está definida (ex.: 3º empatado). Se a origem deixa de estar terminada, a vaga preenchida volta a aberta e é refeita com o novo colocado.
  - **Trava:** a vaga preenchida fica travada quando qualquer partida dela saiu de `pending`; o bye fica travado quando o destino já tem chave (bye criado depois do sorteio é definitivo). Antes do sorteio, tudo é recalculado. Bye que surge com a chave feita zera o lado (e a quadra), dá `walkover` e avança o adversário.
  - **Sorteio:** vagas abertas entram em `generate` e `redraw` como inscritos sem cabeça (`placeQualifierSlots`, `domain/bracket.ts`); nenhuma recebe bye nem enfrenta outra vaga. Sem solução: `422 QUALIFIER_SLOTS_UNPLACEABLE`. Mover uma vaga é refazer o sorteio.
  - **Rótulos** (`qualifierLabel`): "Campeão de X" ("Campeã de X" em categoria feminina, SF e DF), "Vice de X", "3º de X" ("3ª de X").
  - **Tela:** o diálogo de editar categoria tem a seção "Vagas de outra categoria" (origem e quantidade; só em eliminação simples e sem chave). A lista mostra "Vagas: Campeão e vice de <origem>".

### Ciclo de vida do torneio

```
draft → registration_open → registration_closed → in_progress → completed
```

- `cancelled` pode ser alcançado de qualquer estado antes de `completed`.
- Voltar um passo desfaz engano: `registration_open → draft`, `registration_closed → registration_open`, `in_progress → registration_closed` (`TOURNAMENT_REVERTS`), pela mesma rota de transição. Voltar para rascunho mantém as inscrições (o admin segue inscrevendo) e esconde o torneio do portal público. Sair de `in_progress` com chave gerada responde `409 DRAWS_EXIST` (`details: { draws }`): apague as chaves antes. `cancelled` continua final; `completed` volta só pelo `reopen`. No admin, a tela do torneio mostra "Voltar para <status anterior>" com diálogo de confirmação.
- A tabela de transições é única, em `packages/validators/src/tournament.ts`, usada pela API e pelo web. O status só muda pelo ciclo de vida, nunca por edição direta.
- `POST /tournaments/:id/transition { to }` faz as transições simples, com compare-and-set no status (`409 TOURNAMENT_STATUS_CHANGED` em corrida).
- Encerrar é `POST /finalize` (exige `in_progress` e gera o pódio). Com chaves incompletas responde `400 INCOMPLETE_DRAWS` com `details: { incomplete: string[] }` (uma linha por categoria pendente); sem categorias, `400 NO_CATEGORIES`. Reabrir é `POST /reopen` (`completed → in_progress`, reverte os pontos). A rota de transição responde `409 USE_DEDICATED_ENDPOINT` para esses dois casos.
- Torneio encerrado ou cancelado recusa inscrições novas (`409 TOURNAMENT_LOCKED`).

### Inscrições

- Uma inscrição referencia um atleta (categorias de simples) ou uma dupla (categorias de duplas), nunca os dois. Quem inscreve duplas informa `pairId` ou os dois atletas; neste caso a dupla é reaproveitada se já existir (mesmo tenant e disciplina, em qualquer ordem) ou criada. Dupla inativa recusa inscrição (`409 PAIR_INACTIVE`).
- Estados: `pending` (ao inscrever), `approved` (única que entra na chave) e `rejected` (exige motivo em `notes`, que nunca aparece nas rotas públicas). Transições: `pending → approved | rejected`, `approved → pending | rejected`, `rejected → pending`. Aprovar é idempotente.
- Elegibilidade na hora de inscrever (`apps/api/src/domain/eligibility.ts`): número de atletas coerente com a disciplina, regra de gênero, atleta ativo, atleta fora de outra inscrição ativa da categoria (sozinho ou em dupla: `409 ATHLETE_ALREADY_REGISTERED`) e vaga livre (`409 CATEGORY_FULL`). A checagem roda sob lock da linha da categoria, para que inscrições simultâneas não passem juntas pelo limite.
- **Vagas de outra categoria:** a vaga é uma inscrição sem atleta nem dupla (ver "Configuração da categoria"). Aberta, não conta em `maxEntries`; preenchida, conta como inscrição normal. `PATCH`, `approve` e `DELETE` da vaga: `409 QUALIFIER_SLOT_MANAGED`. Check-in de vaga preenchida é permitido. As listas da categoria e `GET /tournaments/:id/brackets` incluem as vagas abertas (`athleteId` e nomes nulos); toda linha traz `qualifierLabel` (string ou `null`). `selectRegistrations` e as contagens nunca veem vagas abertas. Contrato em [`api/tournament-registrations.md`](api/tournament-registrations.md).
- Quem já está numa chave não pode ser recusado, movido de categoria nem removido (`409 REGISTRATION_IN_DRAW`): refaça a chave antes. Só se muda de categoria dentro do mesmo torneio e da mesma disciplina.
- **Edição (`PATCH /registrations/:registrationId`, aba Inscrições > lápis):** além de `status` e `notes`, aceita `categoryId` (remanejar), `athleteId`/`athlete2Id` (substituir atleta ou trocar parceiro(a); `athlete2Id: null` em simples) e `seed` (`null` remove). Tudo que muda categoria, atletas ou reabre uma recusada passa pela elegibilidade da categoria de destino, sem contar a própria inscrição (gênero, atleta ativo, repetido, vagas; `409 ATHLETE_ALREADY_REGISTERED`/`CATEGORY_FULL`, `422 GENDER_INCOMPATIBLE`/`WRONG_PARTICIPANT_COUNT`), sob lock das categorias envolvidas. Dupla nova é criada ou reaproveitada (a dupla compartilhada nunca é alterada). Torneio amistoso (`kind=friendly`) pode remanejar para qualquer categoria do torneio, inclusive de outra disciplina (informando os atletas certos), e trocar os atletas de quem já está numa chave (substituição mantém o lugar na chave); no oficial só a mesma disciplina e fora da chave. Remanejar ou recusar quem está na chave continua exigindo refazer a chave.
- **Clube do atleta:** `PUT /athletes/:athleteId/current-club` com `clubId`, `clubName` (reaproveita o clube de mesmo nome ou cria) ou `clubId: null`. Corrige a afiliação ativa (mesmo início) ou cria uma que começa hoje; vale para todos os torneios. A resposta administrativa da inscrição traz `athleteClub`/`athlete2Club`.
- **Check-in (presença no dia):** `POST /registrations/:registrationId/check-in` confirma e `DELETE` desfaz (admin; idempotente: confirmar de novo mantém o horário da primeira vez). Grava `tournament_registrations.checked_in_at` (migration `0010_registration_check_in.sql`) e devolve a inscrição com `checkedInAt` (ISO ou `null`). Só inscrição aprovada (`422 REGISTRATION_NOT_APPROVED`); torneio encerrado ou cancelado, `409 TOURNAMENT_LOCKED`; inscrição alterada ou excluída entre a leitura e a gravação, `409 REGISTRATION_CHANGED`. Vale em qualquer status de torneio não encerrado (a mesa pode adiantar a presença). Sair de `approved` ou trocar o atleta pelo `PATCH` apaga a presença; remanejar de categoria mantém. Na aba Inscrições, o botão "Presente" (`aria-pressed`) alterna a presença e o topo mostra "Presença confirmada: X de Y aprovadas". A fila (`GET /tournaments/:id/live/queue`, pública) traz `checkedIn1`/`checkedIn2` (presença não é dado pessoal), e o operador de quadra vê "presente" ou "sem check-in" ao lado de cada nome. W.O. de quem não apareceu segue pelo diálogo de resultado.
- Torneio encerrado ou cancelado recusa qualquer alteração (`409 TOURNAMENT_LOCKED`).
- A lista pública de uma categoria esconde recusadas e `notes`; a lista administrativa (`GET /registrations/tournament/:id`, exige modo admin) mostra tudo, paginada, com filtros `status` e `categoryId`.
- Regras de domínio em `apps/api/src/domain` (`registration-rules.ts`, `eligibility.ts`), schemas em `packages/validators`. O código lê atletas de uma inscrição por `selectRegistrations` (`apps/api/src/db/registrations.ts`), que resolve `athleteId`/`athlete2Id` pela dupla; não leia as colunas direto.

### Chaves

- O formato vem da categoria (`tournament_categories.draw_type`, escolhido ao criar a categoria e editável até o sorteio): `single_elimination` (padrão), `round_robin`, `group_then_elimination`, `swiss` ou `double_elimination`. Eliminação simples: a chave tem tamanho da próxima potência de 2 acima do número de inscritos aprovados; vagas vazias viram byes.
- Modos de sorteio: aleatório e com cabeças de chave (cabeças 1 e 2 em extremos opostos, 3 e 4 sorteadas entre as metades, 5 a 8 entre os quartos).
- **Rodadas contam até a final:** a rodada de número mais alto é a primeira fase e a rodada 1 é a final. Cada partida aponta para a seguinte por `nextMatchId`; a vencedora da posição `p` ocupa o slot 1 (se `p` for ímpar) ou 2 (se par) da posição `ceil(p/2)` na rodada seguinte. O gerador fica em `apps/api/src/domain/bracket.ts` e é usado pela API e pelo seed.
- Bye é uma partida da primeira fase com um único inscrito e status `walkover`; o inscrito avança na hora.
- **Vagas de outra categoria no sorteio:** vagas abertas entram como inscritos sem cabeça; nenhuma recebe bye nem enfrenta outra vaga (`422 QUALIFIER_SLOTS_UNPLACEABLE` quando não dá). Na partida, a vaga aberta aparece com o rótulo ("Campeão de X") no lugar do nome, sem link. Detalhes em "Configuração da categoria".
- Chave publicada não pode ser ressorteada (`409 DRAW_PUBLISHED`). Ressortear limpa os resultados em cascata.
- **Separar o mesmo clube (`separateClubs`, padrão `true`):** `POST /draws/generate/:categoryId` e `POST /draws/:drawId/redraw` aceitam `separateClubs: boolean`. Ligado, depois do sorteio o servidor troca de lugar só inscrições sem cabeça de chave (no modo `random`, todas; vagas de outra categoria e byes ficam onde estão) para o mesmo clube se encontrar o mais tarde possível: chave de eliminação (custo maior quanto mais cedo o encontro: 1ª rodada, depois quartos...), grupos (nenhum par do mesmo clube no mesmo grupo, quando dá) e 1ª rodada do suíço. Clube = afiliação atual (sem término) do atleta; numa dupla vale o de qualquer um dos dois; sem clube não conflita. É melhor esforço (subida de encosta, 4000 tentativas): se não dá para separar (ex.: mais atletas do clube que grupos), o sorteio sai com o menor custo achado, nunca é recusado. Não se aplica a todos contra todos nem a eliminação dupla. Regra em `domain/club-separation.ts`. Tela: caixa "Separar atletas do mesmo clube" (ligada) no sorteio e no novo sorteio.
- **Apagar a chave** (`DELETE /draws/:drawId`, admin, `204`): remove a chave, as partidas, os resultados e o placar ao vivo da categoria (dados derivados do sorteio: apagados de fato, como no ressorteio; não há `deletedAt`). As inscrições ficam, e a categoria volta a aceitar `POST /draws/generate/:categoryId`. Mesmas travas do ressorteio: chave publicada `409 DRAW_PUBLISHED` (despublique antes) e torneio encerrado ou cancelado `409 TOURNAMENT_LOCKED`; inexistente `404 DRAW_NOT_FOUND`. Partidas com placar não bloqueiam: o admin confirma num diálogo que avisa que os resultados somem. Partidas em andamento recebem `match-ended` (`cancelled`) no ao vivo; categorias destino de vagas desta categoria voltam a vagas abertas. O status do torneio não muda: em `in_progress` ele continua assim, e se não restar chave a volta de status (que barra com `DRAWS_EXIST`) fica liberada.
- **Rótulo da fase:** `matches.round_label` (nullable, migration `0005`) guarda o nome da fase quando não é o da eliminação simples. Nulo: o nome sai da rodada ("Final", "Semifinal"...). Todas as telas e rotas que mostram a fase usam `round_label ?? nome pela rodada` (`matchRoundLabel` na API, `matchTitle` no web).
- **Todos contra todos** (`round_robin`, `domain/round-robin.ts`): método do círculo, cada inscrição aprovada enfrenta todas as outras uma vez; com número ímpar quem folga não gera partida. A convenção de `round` é a mesma da eliminação (maior = jogada antes), para o agendador e a fila ao vivo continuarem funcionando; a 1ª rodada jogada tem o maior número, o texto fica em `round_label` ("Rodada 1"...). Não há `nextMatchId`. Com cabeças de chave, elas ficam nas primeiras posições do círculo. Resultados, agenda, placar ao vivo e relatórios usam as mesmas rotas da eliminação.
- **Grupos + eliminatória** (`group_then_elimination`, `domain/groups.ts`): uma única chave (draw) com duas fases. Migration `0006`: `matches.group_key` (letra do grupo), `matches.stage` (`group` | `knockout`) e `draws.config` (`{ groupCount, advancePerGroup }`).
  - **Configuração personalizável** em `POST /draws/generate/:categoryId` e `POST /draws/:drawId/redraw`: `groupCount` (número de grupos) **ou** `groupSize` (pessoas por grupo, alvo), e `advancePerGroup` (classificados por grupo). Padrão: grupos de 4 pessoas e 2 classificados. Regras: pelo menos 4 inscritos; cada grupo com 2 ou mais pessoas; no máximo 26 grupos; classificados por grupo menor que o menor grupo; pelo menos 2 classificados no total. Configuração inválida: `422 INVALID_GROUP_CONFIG` com a mensagem em português. Tamanhos desiguais: os primeiros grupos ficam com uma pessoa a mais.
  - **Distribuição:** `seeded` coloca as cabeças de chave primeiro, em serpentina (A, B, C, C, B, A...), e sorteia o resto; `random` sorteia tudo.
  - **Rodadas:** a eliminatória usa as rodadas K..1 (1 é a final); as rodadas dos grupos ficam acima de K, para o agendador e a fila ao vivo ordenarem por fase. Rótulo: `Grupo A · Rodada 2`.
  - **Eliminatória com vagas:** ao sortear os grupos (`generate`/`redraw`) a chave já nasce com a eliminatória inteira, com vagas por grupo e posição ("1º do Grupo A"). Cada lado vazio guarda a origem em `matches.slot1_source`/`slot2_source` (`{ groupKey, rank }`, migration `0025`); a origem fica gravada depois do preenchimento. A ordem das vagas é fixa, sem sorteio (`planGroupSlots`, `domain/groups.ts`): cabeças na ordem 1º de todos os grupos, depois 2º etc., posicionadas por `seedRankSlots`; as posições de 2º em diante são testadas em ordens fixas (direta, invertida, rotações) e vale a primeira sem colegas de grupo na primeira fase. Ex.: 2 grupos x 2 = A1xB2 e B1xA2; 4x2 = A1xD2, B1xC2, C1xB2, D1xA2. Chave não potência de 2: os byes vão para os melhores colocados (3x2: A1 e B1 com bye). Quando não há ordem sem confronto do mesmo grupo (ex.: 1 grupo), a chave é criada assim mesmo e `draws.config.sameGroupFirstRound` guarda quantos confrontos (a resposta do sorteio traz o aviso `SAME_GROUP_FIRST_ROUND`).
  - **Preenchimento:** quando o último jogo de um grupo recebe resultado, na mesma transação (chave travada), a classificação do grupo ocupa as vagas dele, e as partidas que passam a ter os dois lados são agendadas (ver Agenda automática). Cada grupo preenche quando termina. Depois disso, alterar resultado de partida desse grupo responde `409 GROUPS_LOCKED` (sem exceção: o atleta já pode estar agendado ou em quadra; para corrigir, refazer a chave). Partida com vaga ainda vazia não aceita resultado (`422 GROUP_SLOT_PENDING`).
  - **Chaves antigas** (grupos sem eliminatória) continuam usando `POST /draws/:drawId/knockout` (admin), que cria a chave dos classificados quando todas as partidas dos grupos têm resultado (`409 GROUPS_NOT_FINISHED`; `409 KNOCKOUT_ALREADY_GENERATED`); a partir daí o resultado de grupo não muda (`409 GROUPS_LOCKED`). Refazer a chave (`redraw`) apaga a eliminatória.
  - **Encerrar e pontuar** exigem a eliminatória criada e jogada (`isDrawFinished`); sem ela, `finalize` responde `INCOMPLETE_DRAWS` com "eliminatória ainda não gerada".
  - **Colocação:** a eliminatória decide como na eliminação simples (1º, 2º, 3º, 5º, 9º...); quem caiu nos grupos fica em `bracketSize + 1`, empatado (como quem perde a primeira fase de uma chave desse tamanho).
  - `GET /draws/:drawId/standings` devolve `{ rows, groups }`: `groups` = `[{ key, rows }]` com a classificação de cada grupo (mesmos critérios do todos contra todos).
- **Suíço** (`swiss`, `domain/swiss.ts`, migration `0007` adiciona o valor ao enum `draw_type`): todos jogam o mesmo número de rodadas, geradas **uma a uma**.
  - **Configuração:** `swissRounds` em `POST /draws/generate/:categoryId` e `POST /draws/:drawId/redraw` (padrão ⌈log₂ inscritos⌉; mínimo 1; máximo inscritos − 1; pelo menos 3 inscritos). Inválido: `422 INVALID_SWISS_CONFIG`. Guardado em `draws.config` (`{ rounds }`).
  - **Rodada 1:** cabeças de chave contra a outra metade da lista (`seeded`) ou sorteio. As demais saem de `POST /draws/:drawId/swiss/next-round` (admin), só depois que a atual termina (`409 ROUND_NOT_FINISHED`; `409 SWISS_ROUNDS_COMPLETE` quando todas existem). Pareamento pela classificação, unindo os mais próximos e sem repetir adversário (com retrocesso); se não houver pareamento limpo, aceita o mínimo de repetições (`rematches` na resposta).
  - **Folga (bye):** com número ímpar, a pessoa pior colocada que ainda não folgou. A folga é uma partida de um lado só, já `walkover`, e conta como vitória. Ninguém folga duas vezes enquanto houver quem ainda não folgou.
  - **Rodadas:** `round = total - k + 1` (a rodada jogada 1 tem o maior número, como nas outras chaves); rótulo "Rodada k"; `stage = 'swiss'`.
  - **Classificação:** vitórias; depois Buchholz (soma das vitórias dos adversários), saldo de sets, saldo de pontos, id. `GET /draws/:drawId/standings` devolve `rows` (com `buchholz` e `byes`) e `rounds: { generated, total }`. A colocação final é a posição na classificação.
  - **Trava:** com a rodada seguinte gerada, o resultado de rodadas anteriores não muda (`409 ROUND_LOCKED`); refazer a chave apaga tudo.
  - **Encerrar e pontuar** exigem todas as rodadas geradas e jogadas.
- **Eliminação dupla** (`double_elimination`, `domain/double-elimination.ts`; migration `0008` adiciona o valor ao enum e as colunas `matches.next_slot`, `loser_next_match_id` e `loser_next_slot`): quem perde uma vez cai para a chave dos perdedores; perde duas, sai.
  - **Estrutura:** chave dos vencedores (a mesma da eliminação simples, com a ordem clássica de cabeças: os melhores recebem os byes), chave dos perdedores (rodadas 1 a 2k-2; os perdedores de cada rodada dos vencedores entram em ordem invertida na primeira queda, para evitar revanche imediata), grande final e, se configurado, a partida de reset. De 3 a 64 inscritos. Total de 2n-2 partidas jogadas (mais o reset, se necessário). Partidas que teriam um só participante (consequência dos byes) não são criadas: o participante é encaminhado direto para a seguinte.
  - **Ponteiros:** cada partida guarda para onde vai o vencedor (`nextMatchId` + `nextSlot`) e o perdedor (`loserNextMatchId` + `loserNextSlot`). Sem `nextSlot`, vale a regra da eliminação simples (posição ímpar = slot 1). `stage`: `winners`, `losers`, `grand_final`, `grand_final_reset`. `round` é calculado pela profundidade no grafo (maior = jogada antes), então o agendador, a fila ao vivo e o placar funcionam como nos outros formatos; o agendador também considera os perdedores como alimentadores (`loserNextMatchId`).
  - **Reset configurável:** `doubleEliminationReset` (boolean, padrão `true`) em `POST /draws/generate/:categoryId` e `redraw`, guardado em `draws.config` (`{ reset }`). Com reset, existe a partida `grand_final_reset`, vazia; se quem veio dos perdedores (lado 2) vencer a grande final, os dois são colocados nela e jogam de novo; se o campeão dos vencedores vencer, ela continua vazia e não bloqueia o encerramento. Sem reset, a grande final decide.
  - **Exceções documentadas:** (1) `round` é a profundidade no grafo, então com reset a partida de reset tem `round = 1` e a grande final `round = 2`; as telas e rotas usam `round_label` (gravado), não o número, para nomear a fase. (2) Corrigir o resultado da grande final apaga o resultado e o placar provisório da partida de reset já jogada, como a cascata faz com qualquer partida dependente (o reset não existe mais se o campeão dos vencedores passa a vencer).
  - **Edição de resultados:** mudar o vencedor de uma partida tira o vencedor e o perdedor anteriores das partidas seguintes (`nextMatchId` e `loserNextMatchId`), desfaz em cascata o que dependia deles e, na grande final, também o reset.
  - **Colocação:** campeão e vice saem da grande final (ou do reset, se jogado). Os demais, pela rodada da chave dos perdedores em que caíram: a final dos perdedores é 3º, a anterior 4º, depois 5º, 7º, 9º... (quem cai na mesma rodada empata). Configuração inválida: `422 INVALID_DOUBLE_ELIMINATION_CONFIG`. Encerrar e pontuar exigem a grande final jogada.
- **Classificação do todos contra todos:** vitórias; empate entre inscrições com as mesmas vitórias: vitórias no confronto entre as empatadas (com duas, o confronto direto), saldo de sets, saldo de pontos, id. `GET /draws/:drawId/standings` (público) devolve `{ rows: [{ position, registrationId, played, wins, losses, setsFor, setsAgainst, pointsFor, pointsAgainst }] }` (vazio em outros formatos). A colocação final é a posição na classificação (`computeDrawPlacements` em `domain/placements.ts`); `finalize`, `award-points` e o ranking usam a mesma função.

### Resultados

- Resultado é uma lista de sets. O vencedor é quem venceu mais sets, e avança automaticamente para a partida seguinte.
- **Vaga de outra categoria aberta:** `POST /draws/matches/:matchId/result` e o encerramento ao vivo recusam partida com um lado em vaga aberta (`422 QUALIFIER_SLOT_PENDING`). No fim de `saveMatchResult`, a categoria da chave roda `syncQualifierSlots` (ela pode ser origem de vagas).
- Alterar o vencedor de uma partida já decidida desfaz em cascata as partidas seguintes que dependiam dele.
- O diálogo de resultado (admin) é uma súmula: uma linha por lado e uma coluna por set, campos de 56 px em Barlow Condensed, o 3º set tracejado até os dois primeiros ficarem 1 × 1; os campos seguem set a set na ordem do Tab, Enter salva (também num rádio do W.O./Ret.; a validação vale igual), e o vencedor ("Vitória de X por 2 sets a 1") aparece antes de salvar, numa região `role="status"` sempre montada.
- No W.O., o diálogo de resultado grava `pointsPerSet`-0 (21-0 no padrão) em tantos sets quantos vencem a partida, para quem avança. Na desistência (`retired`), grava as parciais. O vencedor é sempre lido dos sets salvos, nunca presumido pelo slot.
- **Validação pela pontuação da categoria:** resultado `completed` precisa de sets fechados pela regra (`validateSets`: cada set termina nos pontos com 2 de vantagem, depois disso com exatamente 2, ou no teto vindo de um placar aberto), sem set depois da partida decidida e com um vencedor. Fora da regra: `422 INVALID_SCORE` com a mensagem em português. W.O. e desistência não passam por essa validação. O diálogo mostra a regra na descrição, abre as colunas de set conforme `setsToWin` (o set seguinte só com a partida empatada) e aplica a mesma validação antes de salvar.
- Resultado de partida de torneio `completed` ou `cancelled` é recusado com `409 TOURNAMENT_LOCKED`; reabra o torneio para corrigir (o `reopen` zera `finalPlacement` e revoga os pontos).
- A gravação do resultado é uma função só (`apps/api/src/services/match-result.ts`, `saveMatchResult`), usada pela rota `POST /draws/matches/:matchId/result` e pelo encerramento de uma partida ao vivo. Ela roda numa transação que trava a linha da partida (`FOR UPDATE`), grava os sets, faz o vencedor avançar, desfaz a cascata e apaga qualquer placar provisório da partida.
- **Histórico de resultados:** cada gravação oficial (diálogo ou encerramento ao vivo) acrescenta uma linha em `match_result_events` (migration `0011_match_result_events.sql`), na mesma transação: origem (`dialog` ou `live`), quadra, status e sets de antes e de depois, quantas partidas seguintes perderam resultado ou placar ao vivo e o horário. Cada partida desfeita em cascata (vencedor anterior mudou) ganha seu próprio evento `cascade` (migration `0012_result_source_cascade.sql`), com o resultado que perdeu; partida em que só o nome no slot mudou não conta. Só acrescenta, nunca edita nem apaga; sem FK para `matches`, porque refazer a chave apaga as partidas: o histórico continua no banco, mas sem leitura pela API depois disso. Não há identidade de usuário até o Clerk: a origem e a quadra identificam a mesa. `GET /draws/matches/:matchId/result-history` (admin, `ADMIN_ONLY_READS`) devolve um array (sub-recurso da partida, como `/result`) da mais recente para a mais antiga (`404 MATCH_NOT_FOUND`). No diálogo de resultado, "Histórico de alterações" (recolhido) mostra cada gravação, também em partida que voltou a pendente. Resultados gravados antes da migration não têm histórico.

### Agenda automática

`POST /tournaments/:id/schedule/auto` propõe ou grava o horário estimado (`scheduledAt`) das partidas do torneio: quadras, início, duração e descanso são parâmetros da chamada. A quadra da proposta é só estimativa: aplicar grava só o horário; a quadra vem ao chamar a partida (abaixo). No web, "Quadras" começa com o `court_count` do torneio. Como toda escrita, exige modo admin (inclusive a pré-visualização, que é um `POST`). A regra é pura e mora em `apps/api/src/domain/schedule.ts` (`planSchedule`); a rota (`routes/schedule.ts`) só carrega os dados e grava. O corpo é validado por `autoScheduleBodySchema` (`packages/validators/src/schedule.ts`).

**Agenda da eliminatória de grupos:** aplicar a agenda (`dryRun: false`) grava os parâmetros em `tournaments.last_schedule_params` (jsonb nulo: `courts`, `startAt`, `matchMinutes`, `restMinutes`, `dayStartsAt`, `dayEndsAt`; sem `reschedule`). Partida com vaga de grupo ainda vazia não é agendada (motivo "Aguarda o fim do grupo") e as que dependem dela ficam sem horário. Ao preencher uma vaga, a partida da eliminatória é agendada com esses parâmetros, só as ainda sem horário e só da chave do grupo, a partir do maior entre `startAt` e o momento atual, sem mexer nas já agendadas. Sem parâmetros guardados a partida fica sem horário e o resultado devolve `knockoutSlots.scheduleWarning: "SCHEDULE_PARAMS_MISSING"` (a rota `POST /draws/matches/:matchId/result` ainda não repassa esse campo; o aviso no painel "Precisa de você" é pendência).

Corpo:

| Campo | Regra |
|---|---|
| `courts` | inteiro de 1 a 32 |
| `startAt` | ISO 8601 com deslocamento (`2026-10-24T09:00:00-03:00` ou `Z`); o web envia o deslocamento local do navegador |
| `matchMinutes` | inteiro de 5 a 240 (duração de toda partida) |
| `restMinutes` | inteiro de 0 a 240 (descanso mínimo entre duas partidas do mesmo atleta e entre uma partida e as que a alimentam) |
| `reschedule` | boolean, padrão `false` |
| `dayStartsAt`, `dayEndsAt` | opcionais, "HH:mm" no fuso do deslocamento de `startAt`. Com qualquer um dos dois há janela diária: padrão de início é a hora de `startAt` e de fim a meia-noite. Partida que não cabe até o fim do dia vai para o início do dia seguinte. Fim depois do início e janela maior que `matchMinutes`, senão `400 VALIDATION_ERROR` (ou `422 INVALID_DAY_WINDOW` quando só um dos dois foi enviado) |
| `estimateByScoring` | boolean, padrão `false`. Ligado, cada partida dura a estimativa da pontuação da fase dela (`estimateMatchMinutes`: sets esperados × (pontos do set + 4), arredondada para 5; ex.: 1 set de 21 = 25 min, melhor de 3 de 15 = 50 min, melhor de 3 de 21 = 65 min) em vez de `matchMinutes` |
| `phaseMinutes` | opcional, `{ groups?, knockout? }` (5 a 240): duração manual por fase; vale sobre a estimativa e sobre `matchMinutes`. `groups` = partidas da fase de grupos; `knockout` = as demais |
| `breaks` | opcional, até 5 pausas diárias `{ start, end }` ("HH:mm", fim depois do início): nenhuma partida atravessa uma pausa (a que atravessaria começa quando ela termina); vale em todos os dias |
| `phase` | `all` (padrão), `groups` ou `knockout`: planeja só as partidas dessa fase |
| `categoryIds` | opcional: planeja só as partidas dessas categorias |
| `dryRun` | boolean, padrão `true` |

**Opções por fase e categoria:** a duração de cada partida vem da própria partida (`phaseMinutes`, estimativa ou `matchMinutes`); o descanso e o início das partidas seguintes usam a duração da partida que as alimenta. Partida fora de `phase`/`categoryIds` não é planejada: sem horário, nada impõe; com horário, continua ocupando quadra e atletas (inclusive com `reschedule`). Quadras: categoria com `courts` usa só elas; as demais usam as quadras (1 a `courts`) que nenhuma categoria reservou (se não sobrar nenhuma, todas). Janela diária menor que a partida mais longa deixa só as partidas que não cabem sem horário (`REASON_WINDOW`). A eliminatória de uma categoria de grupos só existe depois que os grupos terminam, então ela nunca é planejada antes dos grupos.

Resposta (a mesma com `dryRun` verdadeiro ou falso; só a segunda grava):

```json
{
  "dryRun": true, "applied": false,
  "params": { "courts": 2, "startAt": "2026-10-24T09:00:00-03:00", "matchMinutes": 40, "restMinutes": 15, "reschedule": false },
  "summary": { "planned": 12, "unscheduled": 0 },
  "assignments": [{
    "matchId": "…", "categoryId": "…", "categoryName": "Simples Masculino", "discipline": "MS", "drawId": "…",
    "round": 3, "roundLabel": "Quartas de final", "position": 1,
    "participant1": "Ana Souza", "participant2": "Bia Lima",
    "courtNumber": 1, "scheduledAt": "2026-10-24T12:00:00.000Z"
  }],
  "unscheduled": [{ "matchId": "…", "…": "…", "reason": "Depende de uma partida anterior que não pôde ser agendada." }],
  "warnings": ["A agenda ocupa 2 dias."]
}
```

Os nomes são só os públicos dos atletas (duplas como "A / B"); nenhum dado pessoal. `scheduledAt` sai em UTC.

Regras do algoritmo:

- Entram as partidas pendentes que não são bye. Bye é a regra de sempre: primeira fase com um único inscrito em `walkover` (primeira fase vazia também é ignorada). Em andamento e encerradas nunca são alteradas.
- Ordem: fase (a primeira fase antes, a final por último, contando por chave), depois chave e posição. Uma partida só começa depois que as duas partidas que a alimentam (`nextMatchId`) terminam, mais `restMinutes`, usando o horário já gravado ou o recém-planejado.
- Um atleta (os dois parceiros de uma dupla) nunca fica em duas partidas sobrepostas e tem pelo menos `restMinutes` entre elas, contando as partidas já agendadas ou encerradas de todas as categorias do torneio. Como o vencedor de uma partida futura ainda não existe, ela é tratada como se qualquer atleta que pode chegar a ela jogasse (decisão conservadora: garante a ausência de conflito, ao custo de mais espera nas fases finais).
- Cada partida vai para a quadra de menor número livre no primeiro horário possível (simulação para estimar o horário). Partidas encerradas ou em andamento com horário, e as pendentes que já têm horário (com `reschedule: false`), ocupam atletas e quadra como obstáculos (sem quadra gravada, a menor livre naquele horário) e entram em `warnings` se conflitarem entre si. Com `reschedule: true`, as pendentes são replanejadas do zero. Pendente com quadra e sem horário é replanejada, com aviso.
- A duração das partidas já gravadas é `matchMinutes` (o schema não guarda a duração). O resultado é determinístico para a mesma entrada.
- O deslocamento de fuso do `startAt` vale para toda a agenda (sem horário de verão).
- `unscheduled` lista o que não coube, com o motivo em português (dependência sem horário, janela diária menor que a partida, nenhum horário livre).

Erros: `409 TOURNAMENT_LOCKED` com torneio encerrado ou cancelado (mesma regra do resultado de partida); `404` com torneio inexistente ou excluído; `422 NO_MATCHES` sem chaves geradas; `400 VALIDATION_ERROR` no corpo. Aplicar (`dryRun: false`) lê, planeja e grava numa transação só, com o torneio travado. Como as demais rotas de torneio, a busca é por id e não filtra por tenant (lacuna conhecida, fora do escopo desta entrega). No web, a aba Agenda tem o botão "Gerar agenda automática": pré-visualiza (`dryRun: true`) agrupando por dia e quadra estimada e só então aplica.

#### Filtros da agenda

A aba Agenda (admin e `/t/[slug]`, mesmo componente `ScheduleView`) filtra no navegador, sem chamada nova à API; regra pura em `apps/web/src/lib/schedule-filters.ts`. Busca "Buscar atleta" (nome do atleta ou do parceiro, sem acento e sem caixa), botões de disciplina (só as do torneio), painel "Filtros" (categoria, situação, dia, horário de/até na hora local, quadra) e atalhos "Sem horário", "Próximas 2 h" (pendentes e ao vivo até 2 h à frente, incluindo as atrasadas; encerradas ficam fora) e, só no admin, "Conflitos". Mostra "N de M partidas" e "Limpar filtros". Os filtros ficam na URL (`q`, `cat`, `disc`, `st`, `dia`, `de`, `ate`, `quadra`, `sem`, `prox`, `conf`, com `aba=agenda`), gravados com `history.replaceState` sem ida ao servidor; valor desconhecido é descartado e, na página pública, `conf` é ignorado. **Remoção em lote (só admin):** cada partida pendente com horário tem uma caixa de seleção; "Selecionar as filtradas com horário (N)" (ou "todas", sem filtro) marca todas as removíveis da lista filtrada, então filtrar por categoria e selecionar apaga os horários só dela. "Remover horários (N)" abre a confirmação e chama `POST /tournaments/:id/schedule/clear` com `{ "matchIds": [uuid, ...] }` (1 a 2000 ids; `clearScheduleBodySchema`). A rota apaga `scheduledAt` e `courtNumber` só das partidas **pendentes** do torneio; id de outro torneio, inexistente, ao vivo ou encerrada não muda e entra em `skipped`. Resposta `{ cleared, skipped }`. Trava o torneio na transação; torneio encerrado ou cancelado devolve `409 TOURNAMENT_LOCKED`, torneio inexistente `404 TOURNAMENT_NOT_FOUND`. A agenda automática (`reschedule`) segue disponível para gerar de novo. "Possível conflito" (só admin): o mesmo atleta em outra partida não encerrada a menos de 30 min (janela fixa, porque a duração da partida não é guardada).

#### Quadras e "Chamar partida"

As partidas não nascem com quadra e nada é distribuído sozinho: a mesa chama cada partida. Regra pura em `apps/api/src/domain/courts.ts`; leitura do estado em `services/courts.ts`; rotas em `routes/courts.ts`; corpos em `packages/validators/src/courts.ts`.

- Quadras do torneio: `tournaments.court_count` (1 a 32, `null` = não configurado), editado em `PUT /tournaments/:id` (`courtCount`) e no campo "Quadras disponíveis" da aba Configurações. Reduzir abaixo de uma quadra ocupada (ou limpar) é recusado com `409 COURTS_IN_USE` (`details.courtNumber`).
- Quadras exclusivas: `tournament_categories.courts` (migration `0018_category_courts.sql`), lista de números distintos ou `null` (padrão, desligado), editada em `PATCH /tournaments/categories/:categoryId` (`courts`) e na opção "Quadras exclusivas para esta categoria" do diálogo da categoria. A categoria com quadras exclusivas só joga nelas; as demais categorias usam as quadras que nenhuma categoria reservou. Quadra exclusiva acima de `court_count` é ignorada; sem nenhuma dentro da faixa, a categoria usa as quadras comuns.
- Quadra ocupada: partida `in_progress`, ou chamada (`pending` com `courtNumber` e os dois lados). Encerrada (inclusive W.O. e desistência) libera. A partida que perde um lado na cascata (o vencedor anterior mudou) volta a `pending` sem quadra.
- `GET /tournaments/:id/courts` (público, sem dado pessoal) devolve `{ courtCount, courts: [{ courtNumber, status: 'free' | 'called' | 'playing', matchId, freeSince, reservedFor }] }`. `freeSince` é o fim da última partida na quadra (o `updatedAt` da partida encerrada; uma correção de resultado o adianta). `404 TOURNAMENT_NOT_FOUND`.
- `POST /draws/matches/:matchId/call` (admin) `{ courtNumber?: number }` grava a quadra da partida e devolve `{ matchId, courtNumber }`. Sem `courtNumber`, escolhe entre as livres permitidas para a categoria a livre há mais tempo (nunca usada antes; empate pelo menor número). Erros: `422 NO_COURTS_CONFIGURED`, `422 MATCH_NOT_READY` (falta um lado), `422 COURT_NOT_ALLOWED`, `409 MATCH_NOT_CALLABLE` (não está pendente), `409 MATCH_ALREADY_CALLED`, `409 ATHLETE_BUSY` (atleta em outra partida chamada ou em andamento), `409 COURT_BUSY`, `409 NO_FREE_COURT`, `409 TOURNAMENT_LOCKED`, `404 MATCH_NOT_FOUND`. Trava a partida e depois o torneio (`FOR UPDATE`, a mesma ordem do `live/start`), para duas chamadas simultâneas não pegarem a mesma quadra.
- Vaga de outra categoria aberta conta como lado vazio: `POST /draws/matches/:matchId/call` recusa (`422 MATCH_NOT_READY`) e a partida não ocupa quadra. `PATCH /draws/matches/:matchId/schedule` com quadra segue aceito, como para qualquer lado vazio.
- Desfazer uma chamada: `PATCH /draws/matches/:matchId/schedule` com `courtNumber: null` (o corpo exige `scheduledAt`: reenvie o horário para não apagá-lo). Com quadras configuradas, levar uma partida pendente a outra quadra pelo mesmo `PATCH` segue as regras do `/call` (quadra livre e permitida, atleta livre), menos a exigência dos dois lados; `courtNumber` é inteiro de 1 a 32. `live/start` continua aceitando outra quadra e só recusa quadra com partida em andamento (`COURT_BUSY`).
- Web: o painel "Quadras" do dashboard lista as quadras (Livre, com "livre há X min"; Chamada; Ao vivo) e a fila sem quadra, cada partida com "Chamar partida". O diálogo mostra as quadras livres permitidas com a sugerida marcada e deixa escolher outra; ao confirmar, oferece ir para `/admin/live` naquela quadra. A tela do operador usa o mesmo diálogo na lista "Sem quadra definida".

### Placar ao vivo

Uma partida `pending` com os dois lados definidos pode ser iniciada pelo operador de quadra; enquanto isso ela fica `in_progress` com um placar provisório. Ao encerrar, o placar vira o resultado oficial pela mesma lógica da rota de resultado (`saveMatchResult`: vencedor avança, cascata, validações).

Partida com vaga de outra categoria ainda aberta não inicia (`POST .../live/start`: `422 QUALIFIER_SLOT_PENDING`) e fica fora de `GET /tournaments/:id/live/queue`; os nomes usam o rótulo da vaga.

**Modelo.** O placar provisório mora em `match_live_states`, tabela própria (migration `0004_match_live_states.sql`), e não em `match_results`: `computePlacements`, `finalize`, `award-points` e o motor de ranking leem `match_results` sem filtrar por status, então um set provisório ali seria lido como resultado. Com a tabela separada, o dado provisório nunca avança vencedor, nunca entra em colocação, pontos, ranking ou encerramento. Uma partida `in_progress` continua "pendente" para o ranking (`isPendingMatch`) e bloqueia `finalize` e `award-points`. A tabela guarda só a sequência de pontos (`points`: 1 ou 2, quem marcou); o placar (sets, set em disputa, vencedor) é sempre recalculado dela, e desfazer é remover o último ponto. A regra de placar é pura, em `apps/api/src/domain/live-score.ts`, e segue a pontuação da categoria (`ScoringRule`; padrão: set até 21 pontos com diferença de 2, limite de 30, aos 29-29 o ponto seguinte decide, melhor de 3 sets). `LiveMatch` traz a regra em `scoring`. Quando a partida tem vencedor, novos pontos são recusados; ela só vira resultado ao encerrar. W.O. e desistência continuam pelo diálogo de resultado (que também substitui um placar provisório).

**Escritas** (exigem modo admin pelo guard global; `409 TOURNAMENT_LOCKED` com torneio encerrado ou cancelado; todas validadas com Zod):

| Endpoint | Corpo | Efeito |
|---|---|---|
| `POST /draws/matches/:matchId/live/start` | `{ courtNumber?: number \| null }` | `pending` → `in_progress`, placar 0-0. Sem `courtNumber` mantém a quadra da agenda. `422 MATCH_NOT_READY` sem os dois lados; `409 MATCH_NOT_STARTABLE` se não está pendente; `409 COURT_BUSY` se a quadra já tem partida em andamento no torneio |
| `POST .../live/point` | `{ side: 1 \| 2, version }` | Ponto para o lado. `409 LIVE_MATCH_DECIDED` se a partida já tem vencedor |
| `POST .../live/undo` | `{ version }` | Remove o último ponto. `409 NOTHING_TO_UNDO` sem pontos |
| `POST .../live/finish` | `{ version }` | Encerra: grava os sets como resultado (`completed`), avança o vencedor, apaga o provisório. `409 LIVE_MATCH_NOT_DECIDED` sem vencedor. Responde como a rota de resultado: `{ match, results }` |
| `POST .../live/cancel` | sem corpo | Descarta o provisório e volta a `pending` |

Comuns: `404 MATCH_NOT_FOUND`, `409 MATCH_NOT_LIVE` (ponto, desfazer, encerrar ou cancelar fora de `in_progress`).

**Concorrência.** Cada escrita roda numa transação que trava a linha da partida (`SELECT ... FOR UPDATE`); `start` também trava o torneio, para duas partidas não começarem juntas na mesma quadra. Ponto, desfazer e encerrar exigem `version`, a versão do placar que o operador viu na tela (sobe 1 a cada escrita). Se outro operador mexeu antes, a resposta é `409 LIVE_VERSION_CONFLICT` com `details: { expected, current }`, onde `current` é o placar atual: nada é gravado e o cliente passa a mostrar `current`. Assim, dois operadores na mesma partida nunca corrompem o placar nem contam o mesmo toque duas vezes.

**Leituras públicas** (só nomes de atletas, duplas como "A / B"; nunca e-mail, CPF, telefone nem nascimento):

- `GET /tournaments/:id/live/matches` devolve `LiveMatch[]`, por quadra, e é o fallback de polling.
- `GET /tournaments/:id/live/queue` devolve as partidas prontas para começar (`pending`, dois lados definidos), por quadra e horário; alimenta a tela do operador.

```json
{
  "matchId": "…", "tournamentId": "…", "categoryId": "…", "categoryName": "Simples Masculino", "discipline": "MS",
  "drawId": "…", "round": 3, "roundLabel": "Quartas de final", "position": 2,
  "courtNumber": 1, "scheduledAt": "2026-10-24T14:45:00.000Z", "status": "in_progress",
  "participant1": "Ana Souza", "participant2": "Bia Lima",
  "sets": [{ "score1": 21, "score2": 15 }],
  "currentSet": { "setNumber": 2, "score1": 10, "score2": 8 },
  "setsWon": { "side1": 1, "side2": 0 },
  "winner": null, "version": 33, "updatedAt": "2026-10-24T14:58:12.000Z"
}
```

`currentSet` é `null` quando há `winner` (falta só encerrar). `winner` é 1 ou 2.

**Stream SSE.** `GET /tournaments/:id/live` é público (leitura) e responde `text/event-stream` com `Cache-Control: no-cache, no-transform`, `Connection: keep-alive` e `X-Accel-Buffering: no`. Como a resposta é escrita à mão (`reply.hijack()`), os cabeçalhos de CORS que o `@fastify/cors` já pôs na resposta (`Access-Control-Allow-Origin` para origem permitida, `Vary: Origin`) são copiados para o `writeHead`; origem fora de `CORS_ORIGINS` fica sem o cabeçalho. Eventos, com `id` crescente por conexão e `data` em JSON de uma linha:

| `event` | `data` | Quando |
|---|---|---|
| `ready` | `{ tournamentId }` (traz `retry: 3000`) | ao conectar |
| `snapshot` | `{ matches: LiveMatch[] }` | logo após `ready`; a conexão assina o barramento antes de ler o snapshot e segura os eventos até enviá-lo |
| `match` | `{ match: LiveMatch }` | início, ponto, desfazer e mudança de quadra (upsert pela `matchId`; o cliente ignora versão mais antiga que a que já tem) |
| `match-ended` | `{ matchId, reason: "finished" \| "cancelled" }` | encerrada (por `finish` ou pela rota de resultado), cancelada ou desfeita em cascata; o cliente recarrega a chave |

Um comentário `: heartbeat` sai a cada 15 s. Ao desconectar (`close` da requisição) a assinatura e o timer são liberados; cliente lento (mais de 1 MB represado) é desconectado e recebe novo snapshot ao reconectar; ao fechar a API, todos os streams são encerrados. Torneio inexistente responde `404 TOURNAMENT_NOT_FOUND` em JSON antes do stream começar.

**Limitação: instância única.** O barramento (`apps/api/src/services/live-bus.ts`, `EventEmitter` por torneio) vive no processo. Com mais de uma instância da API, um evento só chega aos clientes conectados na instância que recebeu a escrita; o polling (`/live/matches`) enxerga tudo, porque lê do banco. Para escalar horizontalmente, troque o módulo por Postgres `LISTEN/NOTIFY` ou Redis pub/sub, mantendo a interface.

**Web.** O operador usa `/admin/live` (TanStack Query com polling de 3 s e atualização imediata pelas respostas): escolhe o torneio e a quadra, vê a partida em andamento ou a fila, inicia, marca pontos (botões grandes), desfaz e encerra com confirmação; erros da API aparecem na própria tela (inclui `TOURNAMENT_LOCKED` e `LIVE_VERSION_CONFLICT`). A página pública `/t/[slug]` mostra "Ao vivo agora" e o placar corrente nos cartões da chave quando o torneio está `in_progress`. Ela usa `EventSource` com reconexão por backoff exponencial com jitter (1 s a 30 s), mostra o estado da conexão (Conectando, Ao vivo, Reconectando, Atualizando a cada 5 s) e, depois de 4 falhas seguidas ou sem `EventSource`, cai para polling de `/live/matches` a cada 5 s, tentando voltar ao stream a cada 60 s. Uma região `aria-live="polite"` anuncia só início, fim de set, fim de jogo e partida encerrada; pontos soltos não são anunciados. A regra de eventos (reducer, backoff, anúncios) é pura, em `apps/web/src/lib/live.ts`. O layout de `app/admin` tem menu lateral de 232 px (item ativo em névoa de quadra e contador amarelo de partidas ao vivo no "Ao vivo", de `/dashboard/attention` a cada 30 s), que recolhe para ícones entre `md` e `lg` (o nome segue para o leitor de tela) e some abaixo de `md`, onde a mesma navegação (`ADMIN_NAV`) vira faixa rolável; barra superior de 56 px com o título, o botão do modo admin (antes flutuante) e o tema; conteúdo com padding de 24 px até 1400 px.

### Estatísticas e confronto direto

`domain/athlete-stats.ts` (puro) e `routes/athlete-stats.ts`. Contam só partidas encerradas (`completed`, `walkover`, `retired`) com dois lados e um vencedor definido pelos sets; bye e partida sem sets decisivos ficam de fora. Valem para simples e duplas (o atleta conta pela inscrição em que joga, inclusive duplas excluídas). Somente nomes, torneios, placares e colocações: nada de dado pessoal.

- `GET /athletes/:id/stats`: `summary` (`played`, `wins`, `losses`, `winRate` em % com uma casa, `setsWon`, `setsLost`, `pointsFor`, `pointsAgainst`), `longestWinStreak`, `titles`, `finals`, `podiums` (pela `finalPlacement`) e `recent` (as 5 últimas partidas, com adversários, placar do ponto de vista do atleta, torneio, categoria e fase).
- `GET /athletes/:id/head-to-head/:opponentId`: `summary` do ponto de vista de `:id` e a lista de partidas entre os dois, da mais recente para a mais antiga (adversário = qualquer atleta do lado contrário; em duplas, `partners` lista os parceiros de `:id`). `400 SAME_ATHLETE` para o mesmo atleta; `404 ATHLETE_NOT_FOUND` se algum não existir.
- Web: seção "Partidas" no perfil, busca "Comparar com outro atleta" (usa `GET /athletes/search`) e a página `/a/[athleteId]/vs/[opponentId]`.

### Pontos e ranking

- A colocação é derivada da chave: o vencedor da final é 1º e o perdedor 2º; quem perde na rodada `r` fica em `2^(r-1) + 1` (3º nas semifinais, 5º nas quartas, 9º nas oitavas). `finalize` devolve o pódio, e `award-points` e o recálculo do ranking usam a mesma regra. A regra vive em `domain/placements.ts` (`computePlacements`). `finalize` grava `finalPlacement` em todas as inscrições que têm colocação, na mesma transação que muda o status para `completed`; `reopen` zera `finalPlacement` de todas as inscrições do torneio (inclusive removidas), porque os resultados podem mudar. O perfil público do atleta lê essa coluna (pódios e selo de colocação).
- Há um único motor de ranking, `apps/api/src/services/ranking-engine.ts`, e toda pontuação sai de `point_rules` (uma regra por ranking, nível e, opcionalmente, disciplina: colocação → pontos base, multiplicador e bônus de participação). Distribuir pontos, reabrir um torneio e recalcular um ranking passam por ele.
- `POST /tournaments/:id/award-points` só vale quando todas as categorias têm chave e todas as partidas terminaram (`409 TOURNAMENT_NOT_FINISHED`, com a lista do que falta). Ele vincula o torneio aos rankings ativos do tenant que têm categoria na disciplina e regra para o nível, marca `pointsAwarded` (repetir responde `409 POINTS_ALREADY_AWARDED`) e recalcula esses rankings. Sem ranking para as disciplinas, `422 NO_RANKING`; sem regra para o nível em nenhum ranking, `422 NO_POINT_RULES`, e nada é gravado.
- Rankings `autoInclude` contam só os torneios com `startDate` no ano do ranking.
- `POST /tournaments/:id/reopen` desfaz os vínculos e recalcula todo ranking que contava o torneio (por vínculo ou `autoInclude`), então os pontos dos outros torneios permanecem.
- O recálculo do ranking resolve os pontos pela regra mais específica (nível + disciplina), depois a genérica (só nível). Sem regra para o nível, a colocação vale 0 pontos.
- `countBestResults` limita a soma aos melhores resultados; `minTournamentsRequired` exclui quem jogou menos torneios.
- **Desempate** (`domain/ranking-order.ts`, `sortRankingEntries`), nesta ordem: mais pontos; mais títulos (1º lugar) entre os resultados que contam; mais 2º lugares; mais 3º lugares; maior pontuação individual num torneio; menos torneios jogados; id do atleta (só para estabilidade). Não há posições empatadas: cada atleta ou dupla ocupa uma posição própria. Os resultados considerados são os que entram na soma (depois do corte de `countBestResults`).
- **Ranking do perfil pai (Fase C2):** em todo ranking de um perfil entram também os torneios dos perfis filhos com vínculo aceito que sejam oficiais, encerrados (`completed`), não excluídos, com `startDate` no ano do ranking e de nível para o qual o ranking tenha regra; multiplicador 1, sem `ranking_tournaments`. A mesma pessoa entre perfis é somada pelo `public_code` (duplas: o par ordenado de códigos), sem criar cópia de atleta no pai. A entrada aponta para um atleta canônico do código (`domain/ranking-identity.ts`, `pickCanonicalAthlete`): não excluído, depois do perfil do ranking, depois original, depois menor id. `GET /rankings/:rankingId/entries` traz em `athlete`/`athlete2` as colunas públicas mais `tenantSlug` e `tenantName`; o portal mostra o perfil de origem quando o atleta é de um filho e linka para o perfil dele. Recálculo: aceitar ou revogar (aceito) um vínculo recalcula os rankings ativos do pai; encerrar e reabrir torneio oficial, excluir torneio encerrado e editar tipo, nível ou data de torneio encerrado de um filho recalculam os rankings ativos dos pais aceitos (o recálculo roda fora da requisição, que responde sem esperar; falha só vai ao log e o pai tem "Recalcular"). Recálculos do mesmo ranking rodam um de cada vez (fila em memória, uma instância) e a gravação é atômica (transação com lock por ranking). Torneio de filho só conta por esses critérios: um vínculo manual em `ranking_tournaments` a torneio de outro perfil é ignorado.

## App instalável (PWA)

- Ícone do navegador: `app/icon.svg` (emblema do logo) e `app/favicon.ico` (o mesmo emblema em 16, 32 e 48 px, para Safari e navegadores antigos); o `metadata.icons` do layout raiz declara o SVG, porque declarar só o ícone da Apple ali fazia o Next ignorar o `icon.svg`.
- `app/manifest.ts` (nome, cores da marca, `display: standalone`, ícones), ícones PNG gerados em `app/pwa-icon/[kind]/route.tsx` (`ImageResponse`), `viewport.themeColor` e `appleWebApp` no layout raiz.
- `public/sw.js`, registrado por `ServiceWorkerRegister` **só em produção**. Estratégia deliberadamente mínima: navegação vai à rede e, se falhar, mostra `/offline` (pré-cacheada); `/_next/static/*` e `/pwa-icon/*` ficam em cache (cache primeiro); todo o resto (outra origem, API, POST, páginas, admin) passa direto. Nenhuma página nem resposta da API é guardada, porque placar ao vivo e dados do admin precisam estar sempre frescos. Subir a constante `VERSION` descarta os caches antigos. `sw.js` é servido com `Cache-Control: no-cache` (`next.config.ts`).
- **HTTPS:** navegadores só registram service worker e oferecem a instalação em contexto seguro (`https` ou `localhost`). Na rede local por IP (`http://192.168.x.x`) o site funciona normalmente, mas não instala. Para instalar no celular é preciso servir por HTTPS (por exemplo, um túnel ou certificado local).
- **Push notifications: não implementado.** Exigem HTTPS, chaves VAPID, tabela de assinaturas e um disparador (ex.: partida começou). Entram junto com a build online e as notificações, que dependem de identidade (Clerk).
- Testes: `apps/e2e/tests/pwa.spec.ts` (manifesto, ícones PNG, `sw.js`, registro e conteúdo do cache). O fallback offline em si não é automatizado: o Playwright não derruba a rede do próprio service worker; conferir à mão desligando o servidor com o app aberto.

## Compartilhamento e exportações

Nada depende de serviço externo nem de biblioteca nova: imagens vêm de `next/og` (`ImageResponse`), o PDF vem do "Salvar como PDF" do navegador e o CSV é montado pela API.

### Imagens de compartilhamento

Rotas públicas (Route Handlers), que leem a API no servidor com os mesmos endpoints públicos das páginas e devolvem `image/png`:

| Rota | Imagem |
|---|---|
| `/t/[slug]/share-image` | 1200x630: nome, nível, datas, cidade e, com o torneio encerrado, pódio por categoria (campeão, vice e os terceiros). Antes do encerramento mostra categorias, atletas e partidas. `?format=portrait` gera a versão 1080x1350 ("story"), com os três lugares. `?format=podiums` gera uma imagem com o pódio de todas as categorias: 1080 de largura, duas colunas e altura conforme as categorias (`podiumsImageHeight`, `lib/share-cards.ts`), um nome por linha (a dupla ocupa duas); sem pódio, sai a versão story |
| `/a/[athleteId]/share-image` | 1200x630: nome, clube, títulos, pódios, torneios e melhor posição em ranking |
| `/r/[tenantSlug]/share-image` | 1200x630: top 10 do ranking. `?ranking=<id>` escolhe o ranking; sem ele, o primeiro da federação |

- `?download=1` devolve o PNG como anexo (`Content-Disposition`), com nome em slug.
- Rascunho de torneio é tratado como inexistente. Todo texto passa por `cleanText`/`truncateText` (`lib/share.ts`): sem caracteres de controle, de largura zero ou de direção, com limite de tamanho e reticências. Nas versões 1200x630 e story o pódio mostra até 3 categorias (e "+ N categorias"); a de todos os pódios mostra até 24 (cerca de 6 mil px no pior caso) e o resto vira "+ N categorias na página do torneio". O limite de 30 caracteres vale por atleta, não pela dupla inteira.
- A rota nunca devolve 500. Dado inexistente: imagem de fallback da marca com status `404`. API fora do ar: fallback com `200` e `Cache-Control: no-store`. Falha de renderização: tenta de novo sem a fonte da marca e depois com o fallback; só se nem o fallback renderizar responde `503`.
- Cache: `public, max-age=60, s-maxage=300, stale-while-revalidate=600` nas imagens completas.
- Identidade: gradiente verde, amarelo de destaque e medalhas ouro, prata e bronze, em hexadecimal (`lib/share-image/brand.ts`), porque o Satori não lê `oklch`. A fonte é a Barlow Condensed (500 e 700): o `ImageResponse` só aceita ttf/otf/woff e o `next/font` entrega woff2, então `lib/share-image/fonts.ts` baixa o ttf do Google Fonts na primeira imagem e o guarda em memória. Sem internet (ou em timeout de 4 s) a imagem sai com a fonte padrão do `ImageResponse`, sem erro, e uma nova tentativa só acontece depois de 5 minutos. Emoji não é usado nas imagens (o `ImageResponse` buscaria o emoji numa CDN).
- Cada página pública correspondente declara `openGraph` e `twitter` (`summary_large_image`) com a imagem, via `shareMetadata` (`lib/share-metadata.ts`). Os links são absolutos a partir de `metadataBase`, definido no layout raiz por `NEXT_PUBLIC_SITE_URL` (padrão `http://localhost:3000`; ver `apps/web/.env.example`). Em produção, configure o domínio real, senão o WhatsApp, o Instagram e o X recebem links `localhost`.
- Nas três páginas há "Compartilhar" (`ShareControl`): usa `navigator.share` quando existe; senão copia o link e confirma com toast e com uma região `aria-live`. "Baixar imagem" baixa o PNG (no torneio encerrado, também a versão "story" e, com mais de uma categoria, "Baixar imagem com todos os pódios", arquivo `-podios.png`). A página de ranking usa o ranking selecionado.

### Impressão e PDF

Botão "Imprimir / Salvar PDF" (`PrintButton`) na chave do torneio público, em todas as chaves do torneio (`/t/[slug]/chaves`, uma categoria por página: `.print-bracket-section`) e no ranking público. Chama `window.print()`; não há biblioteca de PDF. As regras ficam em `apps/web/src/app/print.css` (importado por `globals.css`) e valem só em `@media print`, atuando em classes `print-*` e atributos `data-print-*`; a tela não muda.

- Somem no papel: cabeçalho, menu, seletor de tema, abas, seletores de categoria, estatísticas, botões e controles de compartilhar (variante `print:hidden` do Tailwind).
- Tema claro forçado: em `beforeprint` o botão tira a classe `dark` de `<html>` e a devolve em `afterprint` (vale também para Ctrl+P).
- Medição: em `beforeprint` o botão põe a classe `print-measuring` em `<html>` (as mesmas regras de desenrolar do papel valem na tela durante a medida) e mede cada `data-print-fit` de fora (um aninhado fica sem zoom próprio); tira a classe em `afterprint`.
- Chave: página A4 paisagem (`@page bracket`), desenrolada (sem rolagem) e reduzida com `zoom` para caber (`computePrintScale`, `lib/print.ts`); os conectores saem (`print-color-adjust: exact`). A página nomeada fica no `<body>` inteiro (`body:has(.print-bracket-page)`), não só no bloco da chave: assim o cabeçalho do torneio e a chave saem na mesma página, sem página só com o cabeçalho nem página em branco no fim. Linhas de listas da chave (grupos, suíço) não se partem; as células da árvore (`data-bracket-cell`) podem se partir, porque esticam até meia chave nas fases finais.
- Limite: a escala mínima é 0,4. Uma chave de 32 vagas já pede ~0,49; acima disso (64 vagas ou mais) a chave deixa de caber numa página sem ficar ilegível e continua na página seguinte, podendo cortar conectores ou um cartão na quebra (64 vagas em `/t/[slug]/chaves`: 2 ou 3 páginas). A largura sempre cabe.
- Chave de 64 vagas (32 partidas na primeira fase), impressa sozinha na página do torneio: sai espelhada numa A4 paisagem (`components/bracket/bracket-mirror-print.tsx`), com a metade de cima à esquerda, a de baixo à direita e a final no centro, só nomes (vencedor em negrito). Só no papel; a tela e `/t/[slug]/chaves` não mudam. O `zoom` exige navegador recente (Chrome, Edge, Safari e Firefox 126 ou superior); sem ele a chave sai sem redução.
- Ranking: página A4 retrato (`@page ranking`); imprime a página atual da tabela (25 linhas), sem cortar uma linha ao meio.

### CSV

- `GET /tournaments/:id/registrations/export.csv` (admin): uma linha por inscrição, ordenadas por categoria. Colunas: `Categoria; Atleta; Parceiro(a); Clube; Cabeça de chave; Status` (`Pendente`, `Aprovada`, `Recusada`; recusadas incluídas). Dados pessoais: só nomes e o clube atual, nunca e-mail, data de nascimento nem `notes`. É leitura só de admin (`ADMIN_ONLY_READS`): sem modo admin, `403 ADMIN_MODE_DISABLED`.
- `GET /rankings/:rankingId/entries/export.csv` (público, como a lista de entradas): `Posição; Atleta; Parceiro(a); Pontos; Torneios`, ordenado pela posição. `404` para ranking inexistente.
- `GET /tournaments/:id/results/export.csv` (público): uma linha por partida de chave **publicada** (chave não publicada não sai), da primeira fase à final. Colunas: `Categoria; Fase; Partida; Lado 1; Lado 2; Placar; Vencedor; Situação; Quadra`. `Placar` lista os sets (`21-15 18-21`); `Vencedor` sai dos sets e fica vazio em W.O. e desistência sem sets.
- `GET /tournaments/:id/standings/export.csv` (público): `Categoria; Colocação; Atleta; Parceiro(a); Clube`, só com colocação final (torneio encerrado).
- `GET /tournaments/:id/schedule/export.csv` (público, como a aba Agenda): só partidas de chave publicada com horário marcado, ordenadas por horário, quadra (sem quadra por último) e ordem da chave. Colunas: `Horário; Quadra; Categoria; Fase; Lado 1; Lado 2; Situação`. O horário sai em Brasília (`America/Sao_Paulo`), no formato `DD/MM/AAAA HH:MM`. `404` para torneio inexistente.
- `GET /clubs/:id/athletes/export.csv` (admin, `ADMIN_ONLY_READS`): atletas não excluídos com afiliação ativa (sem `endedAt`) no clube do tenant, por nome. Colunas: `Clube; Atleta; Afiliado desde` (`DD/MM/AAAA`). Só nome e data de início, nunca e-mail, CPF, telefone ou nascimento. `404 CLUB_NOT_FOUND` para clube inexistente, excluído ou de outro tenant.
- `GET /athletes/export.csv` (admin, `ADMIN_ONLY_READS`): `Atleta; Gênero; Clube; Situação`. Sem ano de nascimento. O clube é o atual no tenant padrão.
- Formato (`apps/api/src/domain/csv.ts`): UTF-8 com BOM, separador `;` (convenção do Excel em português do Brasil, onde a vírgula é separador decimal), quebra de linha CRLF e CRLF no fim. Campo com `;`, aspas ou quebra de linha vai entre aspas, com aspas dobradas. Texto que começa com `=`, `+`, `-`, `@`, TAB ou CR ganha um apóstrofo na frente (injeção de fórmula); números não são alterados.
- Cabeçalhos: `Content-Type: text/csv; charset=utf-8` e `Content-Disposition: attachment; filename="<slug>.csv"; filename*=UTF-8''<slug>.csv`. O nome é um slug ASCII (`slugifyFilename`), então não há injeção de cabeçalho. O CORS expõe `Content-Disposition` para o navegador ler o nome.
- Web: botão "Exportar CSV" na aba Inscrições do torneio e na página do ranking no admin (`ExportCsvButton`). Baixa por `fetch` e mostra o erro (`403`, rede) abaixo do botão.

Exemplo (`export.csv` de inscritos):

```
Categoria;Atleta;Parceiro(a);Clube;Cabeça de chave;Status
Simples Masculino;"'=HYPERLINK(""http://x"";""y"") Ana";;Clube Alfa;1;Aprovada
```

## Acessibilidade

Meta: WCAG 2.1 nível AA em todo o web, no tema claro e no escuro, no desktop e no celular. O que está garantido hoje é o que os testes abaixo cobrem; o resto (ver "Limites") depende de revisão manual.

### O que está garantido

- **Estrutura.** Idioma `pt-BR`; um `<h1>` por página e nenhum salto de nível (no admin o `<h1>` é o item da navegação e cada tela abre com um `<h2>`); landmarks `banner`, `navigation` (sempre com `aria-label` único), `main`; link "Pular para o conteúdo" como primeiro item do foco nos dois shells (`components/shared/skip-link.tsx`); `aria-current="page"` na navegação; título de aba descritivo e único por rota (`metadata` nas páginas de servidor, `useDocumentTitle` nas de cliente); página 404 própria, em português.
- **Teclado e foco.** Tudo que o mouse faz o teclado faz (linhas clicáveis da tabela de atletas têm um botão no nome, abas e escolhas exclusivas têm setas). Diálogos e painéis usam sempre o `Dialog`/`Sheet` do Radix (`components/ui`): foco preso, `Escape` fecha, o foco volta a quem abriu, o fundo fica inerte, nome e descrição obrigatórios. Foco visível em tudo: contorno sólido de 2px na cor `--ring` (3:1 no claro e no escuro), definido em `globals.css` e nos componentes de `components/ui`.
- **Formulários.** `Field` (`components/ui/field.tsx`) liga rótulo, dica e erro ao campo por `useId`: `<label for>`, `aria-describedby`, `aria-invalid`, `aria-required`, erro em `role="alert"`. Depois de um envio inválido o foco vai ao primeiro campo com erro (`lib/focus-invalid.ts`). Escolhas exclusivas (gênero, disciplina, categoria, tipo de resultado, modo de sorteio) usam `ChoiceGroup`: `<fieldset>` + `<input type="radio">` reais, então o estado é `checked`, não só a cor. Abas usam `Tabs` (Radix). Placeholder nunca é o único rótulo.
- **Tabelas e dados.** Tabelas reais com `<th scope>`, legenda (`<caption>` ou `aria-label` na região rolável) e região rolável focável; cabeçalhos ordenáveis com `aria-sort` (`components/shared/sort-header.tsx`); o ranking público e o do admin são `<table>`. A chave é uma região nomeada ("Chave de <categoria>") lida da primeira fase à final, com cada partida nomeada pelos dois lados. O gráfico do dashboard tem alternativa em tabela e o desenho fica fora da árvore de acessibilidade.
- **Cor e contraste.** Texto 4,5:1 (3:1 para texto grande) e componentes de interface e anéis de foco 3:1, nos dois temas. Status nunca só por cor: todo ponto colorido vem com texto ao lado. Tokens que mudaram em `globals.css`: `--destructive` claro de L 0,55 para 0,48 (botão destrutivo sobre o rodapé do diálogo de 3,7:1 para 4,6:1) e escuro de L 0,70 para 0,74 (de 3,9:1 para 4,65:1), com o fundo tingido do botão destrutivo em /10 no escuro também; `--field-border` novo para a borda de campos (3,5:1 sobre o fundo no claro, 4,5:1 no escuro, no lugar da `--input`, que dava 1,4:1 e continua só para preenchimentos); texto `/80` sobre `--primary` (hero e tela do operador) passou a `/90` (de 4,4:1 para 5,1:1). Anel de foco `--ring`: 3,6:1 no claro e 6,2:1 no escuro, sem mudança. A cor de marca do clube, que vem do cadastro, é misturada ao texto até dar 4,5:1 (`lib/club-color.ts`, com teste).
- **Movimento.** `prefers-reduced-motion: reduce` desliga toda animação e transição (regra única em `globals.css`); os pontos pulsantes e o `skeleton` também usam `motion-safe:`. A impressão e as imagens de compartilhamento não são afetadas.
- **Padrão visual.** Regras em [`DESIGN.md`](DESIGN.md), tokens em `apps/web/src/app/globals.css`. Texto em Barlow e títulos em Barlow Condensed (`next/font`, em `layout.tsx`); os placares passam a Barlow Condensed nos PRs seguintes da migração. Números comparáveis (placar, ponto, horário) usam `tabular-nums`, e a fonte mono fica só para slug e código de cor. Raio base `--radius` de 0,5rem, com escala fixa: `rounded-sm` 4px (chips e badges), `rounded-md` 6px (botões e campos), `rounded-lg`, `rounded-xl` e `rounded-2xl` 8px (superfícies). Altura de botão, campo e select vem de `--control-h`: 44px no portal público e 36px no admin, que marca o layout com `data-density="compact"` (a regra usa `:root:has(...)` para alcançar os diálogos do Radix); `size="lg"` é sempre 44px. Badge `variant="live"` só para estado vivo. Tokens do estado vivo `--live`/`--live-foreground` (amarelo-peteca, separados de `--accent`, que os menus usam no hover), `--primary-strong` (hover do primário), `--court-line` (conectores da chave) e sombras `shadow-raised` e `shadow-overlay`, nos dois temas.
- **Avisos.** Toasts: Radix, região "Notificações", botão de fechar com nome e sempre visível; erros ficam até serem dispensados, os demais somem em 10 s (pausam com mouse ou foco). Carregamento usa `role="status"`/`aria-busy`. O placar ao vivo anuncia só início, fim de set e fim de jogo; nenhuma região `aria-live="assertive"`.
- **Alvos.** Mínimo de 24x24 px em todo controle (exceto link dentro de texto corrido) e de 44 px na tela do operador de quadra.
- **Reflow.** Sem rolagem horizontal da página a partir de 320 px (400% de zoom em 1280 px) nem em 640 px (200%); tabelas e a chave rolam dentro de uma região focável.

### Como é testado

`pnpm e2e` roda três specs de acessibilidade em `apps/e2e/tests` (ver "Testes E2E"):

- `wcag.spec.ts`: axe-core (`@axe-core/playwright`, tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`) em todas as rotas públicas e do admin, com dados reais (torneio encerrado com chave e pódio, torneio com partida ao vivo, atleta com pódios, clube, ranking com pontos, listas, abas do torneio, tela do operador), nos temas claro e escuro e nos viewports 1280 e 390.
- `wcag-overlays.spec.ts`: o mesmo axe com cada overlay aberto (menu de tema, toasts, diálogo de resultado em todos os modos, agendamento e agenda automática, encerrar campeonato nos três estados, sheet e modais de atleta, clube, dupla, importação de CSV, formulários de inscrição e de ranking, select aberto), nas mesmas quatro combinações.
- `wcag-targeted.spec.ts`: o que o axe não vê: títulos únicos, ordem dos cabeçalhos, landmarks, rótulos de verdade (não placeholder), tabelas, skip link, indicador de foco com 2px e 3:1, setas nas abas, fluxos só com teclado (menu de tema, lançar resultado, cadastrar atleta), foco preso/devolvido e `Escape` em sete overlays, erros de formulário ligados ao campo, movimento reduzido, reflow em 320 e 640 px, alvos de 24 e 44 px, regiões `aria-live`.

A falha de uma violação do axe imprime regra, impacto, critério WCAG, seletor, HTML e link de ajuda. `support/axe.ts` tem a lista `ALLOWED_VIOLATIONS` para falsos positivos justificados: cada entrada é um nó (regra + trecho do seletor) com motivo e critério; nunca se desliga uma regra inteira, e `color-contrast` nunca é desligada. Hoje há três entradas, todas `aria-hidden-focus` no shell com um overlay modal do Radix aberto (o `Select` e o menu de tema, só nas auditorias "select aberto" e "menu de tema"): o Radix põe `aria-hidden` no shell e prende o foco no overlay, então nada do shell é alcançável, e um teste de foco comprova isso ("menu e lista abertos prendem o foco"). `WCAG_REPORT=<arquivo>` grava uma linha JSON por violação, para contar tudo de uma vez.

### Limites e o que falta

- O axe cobre cerca de um terço dos critérios; o resto é verificado pelo `wcag-targeted.spec.ts` só no que foi listado acima.
- **Passada manual com leitor de tela (NVDA, JAWS, VoiceOver, TalkBack) ainda não foi feita.** Os testes comprovam nomes, papéis, estados e ordem na árvore de acessibilidade, não como cada leitor os fala.
- Também faltam à mão: navegação só por teclado em um navegador real com extensões desligadas, zoom de 200% de texto (não só de página) em todas as telas, modo de alto contraste do Windows, `prefers-contrast`, legendas/alternativas para as imagens de compartilhamento (PNG gerados no servidor) e revisão do vocabulário em linguagem simples.
- O gráfico do dashboard (Recharts) é decorativo para tecnologia assistiva; a tabela oculta é a alternativa.
- Critérios do WCAG 2.2 que o time adotou como meta (alvo de 24 px) estão testados; os demais da 2.2 (por exemplo, autenticação acessível) não se aplicam enquanto não houver login.
- `wcag-print.spec.ts`: axe com a mídia `print` emulada na chave do torneio encerrado e no ranking (botões, abas e cabeçalho somem do papel) e checagem dos PNG de compartilhamento (status, tipo e dimensões). Os PNG não têm DOM; o axe não se aplica a eles.

## Testes E2E

Os testes de ponta a ponta ficam em `apps/e2e` (Playwright, só Chromium) e rodam com `pnpm e2e`. Eles não fazem parte de `pnpm turbo run check-types lint test build`: só o `check-types` e o `lint` do pacote entram nesse comando.

- **Isolamento.** O E2E não toca no ambiente de desenvolvimento. Usa o banco `birdieatlas_e2e` (o `support/global-setup.ts` recusa nomes sem "e2e" e o `db:reset` já recusa hosts não locais), a API na porta 3201 e o web na 3200. O banco é criado, migrado e populado a cada execução com os scripts da API (`db:create`, `db:reset`, `db:seed --profile small`). O web roda em build de produção (`next build` com `NEXT_DIST_DIR=.next-e2e` e `next start`), para não pisar no `.next` do desenvolvimento.
- **Dados.** O seed é aleatório (sufixos nos slugs) e os testes não dependem dele: cada spec cria os próprios dados pela API (`support/factories.ts`), com nomes e slugs únicos, e só usa a interface onde ela é o objeto do teste. Specs rodam em paralelo (2 workers); o spec `guard`, que liga e desliga o modo admin da API inteira, roda sozinho no projeto `guard`, depois do `main`.
- **Cobertura.** Portal público (home, busca, perfil, torneio encerrado com campeão, ranking e CSV, compartilhar, 404), ciclo de vida do torneio no admin (inscrições, sorteio, resultados pelo diálogo, encerrar, `TOURNAMENT_LOCKED`, reabrir), inscrições pela interface, cadastros (atletas, importação de CSV, clubes, duplas), rankings e regras de pontos no admin, relatórios CSV, agenda automática, placar ao vivo com SSE, tema, guard de modo admin, fumaça de acessibilidade e a auditoria WCAG (ver "Acessibilidade"). Comportamento ainda não implementado fica como `test.fixme` com o motivo.
- **CI.** O job `e2e` do GitHub Actions sobe um Postgres como serviço, instala o Chromium (`playwright install --with-deps`), roda `pnpm e2e` e, se falhar, envia o relatório HTML e os traces como artefato.

## Convenções

### TypeScript

- `strict: true` em todos os pacotes.
- Sem `any`: use tipos específicos ou `unknown`.
- `interface` para objetos públicos, `type` para composições.
- Valores `as const` no lugar de `enum` do TypeScript.
- Imports relativos com extensão `.js` na API (NodeNext).

### Web

- Páginas são Server Components por padrão. `'use client'` só com estado, eventos, efeitos ou TanStack Query.
- Páginas públicas são Server Components. O admin usa TanStack Query em tudo, via `apiFetch`; nunca `fetch` cru para a API.
- Formulários validam com os schemas de `packages/validators`.
- Reutilize `components/ui` e `components/shared`. Nunca crie uma segunda sidebar, shell ou layout administrativo: a área admin usa o layout de `app/admin`.
- Toda tela trata carregamento, erro, vazio e sucesso.
- Sem dados simulados: telas mostram apenas dados reais da API.
- Acessibilidade: campo com `Field`, escolha exclusiva com `ChoiceGroup`, abas com `Tabs`, diálogo e painel com `Dialog`/`Sheet`, ícone sem texto com `aria-label`, tabela com `<th scope>` e legenda. Tela nova mantém `wcag.spec.ts`, `wcag-overlays.spec.ts` e `wcag-targeted.spec.ts` verdes (ver "Acessibilidade").

### API

- Todo input é validado com Zod antes da lógica de negócio.
- Regras puras ficam em `src/domain`, com testes; rotas só orquestram.
- Operações críticas com várias escritas usam transação.

### Banco de dados

- Mudanças de schema só por migration gerada: `db:generate` e depois `db:migrate`. `db:push` é proibido.
- `db:reset` apaga e recria o banco a partir das migrations. Ele recusa produção e hosts não locais.
- Backup: `pnpm db:backup` grava `backups/<banco>-<data>.dump` (`pg_dump -Fc` no contêiner); `pnpm db:restore <arquivo> --yes` apaga os schemas `public` e `drizzle` e restaura numa transação só, depois de um backup automático do estado atual (backup antigo: rode `db:migrate` em seguida). `backups/` fica fora do Git (dados pessoais). Detalhes em `docs/SETUP.md`.
- Índices em chaves estrangeiras e colunas de busca frequente; constraints de integridade (unique, FK, check).

### Textos

- Arquivos em UTF-8, com acentuação correta em português em todos os textos de interface e documentação.

### Git

- Conventional Commits.
- Branches `feat/...`, `fix/...`, `docs/...`, `chore/...`, `test/...` ou `refactor/...`. Fluxo completo em [`workflow.md`](../workflow.md). Nunca commitar direto na `main`: todo trabalho entra por PR.

## Critério de pronto

Uma entrega só está pronta quando:

- A rota está acessível pela navegação correta, sem rotas, layouts ou menus redundantes.
- Está alinhada ao schema e ao contrato real da API.
- Valida dados no cliente e no servidor.
- Trata carregamento, erro, vazio e sucesso.
- Passa `pnpm turbo run check-types lint test build`.
- Tem testes para a lógica de domínio nova.
- Teve os textos revisados quanto à acentuação.
- Atualizou esta especificação e o `PROGRESS.md` quando mudou comportamento ou contrato.

## Planejado

O que ainda não existe, em ordem aproximada. O detalhe está no [`PROGRESS.md`](../PROGRESS.md).

- **Versão online (aprovada em 14/11/2026, plano em [`PLANO_ONLINE.md`](PLANO_ONLINE.md)):** custo zero, sem domínio próprio. Entra no ar com o PIN de admin endurecido; depois, Better Auth (no lugar do Clerk, que exige domínio próprio) com os papéis `federation_admin`, `tournament_organizer`, `referee`, `club_manager`, `athlete` e `public`, checados no guard global. Tudo o que depende de identidade (auditoria de aprovação e de resultados, gestão de usuários e papéis, notificações) espera por ele. O atleta guarda só nome, ano de nascimento e os dados esportivos (sem e-mail nem data completa).
- **Partidas:** autoria dos resultados (quem lançou; o histórico de quando e o quê já existe); barramento do placar ao vivo entre instâncias (hoje em memória).
- **Ranking:** cache só se houver lentidão medida (Redis fora do plano: uma instância e tráfego baixo).
- **Admin:** relatórios exportáveis além dos CSVs atuais (inscritos, ranking, resultados, classificação, atletas), notificações (dependem de provedor de e-mail/WhatsApp e de login), gestão de usuários e papéis.
- **Infraestrutura:** Vercel Hobby (web), Render Free (API, uma instância), Neon Free (PostgreSQL), GitHub Actions (CI, migrations, deploy e backup cifrado em repositório privado), rate limiting. Sem uploads. E-mail (Resend) só se houver destinatários identificados e domínio.
- **Qualidade:** push notifications (dependem de HTTPS e da build online), passada manual de acessibilidade com leitores de tela (a automatizada já cobre WCAG 2.1 AA).
