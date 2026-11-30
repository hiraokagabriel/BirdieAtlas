# Plano: perfis (multi-tenant real)

Gerado pelo `birdie-planner` em 29/11/2026. Fase A detalhada; Fases B e C só no escopo.

## Decisões do usuário

- Perfis são tenants, com tipo: confederação, federação, clube, privado.
- Fase A: perfis independentes. Fase C: o perfil pai puxa dados públicos de filhos com vínculo aceito, exibindo os torneios e pontuando no ranking do pai.
- Site público com prefixo na URL: `/p/[perfil]/...`.
- PIN de admin por perfil.
- Atletas não são compartilhados. Fase B: importar atleta de outro perfil, sugerindo por nome normalizado + ano de nascimento.
- Todo atleta tem um código público visível: 6 dígitos, 100000–999999 (nunca começa com 0), pseudo-aleatório.

## Decisões tomadas (29/11/2026, recomendações aceitas)

1. Três PRs em sequência: A1 schema, A2 API, A3 web.
2. PIN mestre (`ADMIN_PIN`): cria perfis e troca PIN de qualquer perfil; abre só o admin de perfil **sem** PIN próprio (o `fpb-sp` segue entrando com ele); não abre perfil com PIN próprio.
3. Admin em `/p/[perfil]/admin`, com `/admin/*` redirecionando para `/p/fpb-sp/admin/*`.
4. Slug de torneio e de clube único por perfil (índices trocados no A1).
5. Remover `DELETE /tenants/:id` (A2, fatia 18).
6. Atleta legado presente em dois tenants fica num só (backfill do A1).
7. Na Fase A, só o mestre troca o PIN de um perfil (`PUT /tenants/:id/pin`).

## Contrato

### Tenant por requisição

Cabeçalho `X-Tenant: <slug>`, não prefixo na API (o prefixo exigiria re-registrar 83 endpoints e mexer em 113 chamadas de `apiFetch`). Hook `onRequest` antes do `adminGuardHook` (`index.ts:36`):

1. Rotas globais ficam fora: `/health`, `/tenants*`, `/dev/admin-mode`, `/admin/master-session`.
2. Com `X-Tenant`: resolve o slug; desconhecido dá `404 TENANT_NOT_FOUND`.
3. Recurso no caminho (`:id`, `:tournamentId`, `:categoryId`, `:drawId`, `:matchId`, `:registrationId`, `:rankingId`, `:ruleId`, `:athleteId`, `:opponentId`): o dono precisa ser o tenant da requisição, senão `404 TENANT_MISMATCH`. Sem cabeçalho, o tenant vira o dono (SSE e links de CSV funcionam). Recurso inexistente: o handler responde o 404 dele.
4. Sem cabeçalho e sem recurso: `DEFAULT_TENANT_SLUG` (compatibilidade com web antigo, factories e testes).
5. `request.tenant = { id, slug, pinHash }`, lido por `requestTenantId(request)`, que substitui os ~25 `getDefaultTenantId()`.

IDs no corpo (`athleteId`, `athlete2Id`, `pairId`, `clubId`, `targetAthleteId`, `categoryId`) passam por `assertInTenant(refs, tenantId)`; fora do tenant, 404 com o código do recurso. A comparação fica em `isTenantVisible(requestTenantId, ownerTenantId, method)`, ponto de extensão da Fase C. `PLANO_ONLINE.md:160` precisa ser reescrito.

### PIN por perfil e mestre

- `tenants.admin_pin_hash`: scrypt (`node:crypto`), `scrypt$16384$8$1$<salt>$<hash>`, comparação em tempo constante.
- Token v2: `v2.<tenantId|*>.<prazo36>.<nonce>.<assinatura>`; a assinatura cobre uma impressão do `pinHash`, então trocar o PIN derruba as sessões do perfil. O token só vale no próprio tenant.
- `GET/POST/DELETE /admin/session` por tenant da requisição; `POST` aceita o PIN do perfil, ou o mestre se o perfil não tem PIN. Bloqueio após 5 erros por `${tenantId}:${ip}`; limite de 10/min por IP continua global.
- `POST /admin/master-session { pin }`: token escopo `*`, TTL 15 min, bloqueio por `master:${ip}`.
- `MASTER_ONLY` no guard: `POST /tenants`, `PUT /tenants/:id`, `PUT /tenants/:id/pin`. Sem `ADMIN_PIN` (dev/E2E), `DEV_ADMIN_MODE=true` vale como admin de todo perfil e como mestre.
- `GET /tenants`, `GET /tenants/:id`, `GET /tenants/by-slug/:slug` públicos com `publicTenantColumns` (id, name, slug, type, country, logoUrl), **nunca o hash**. `POST /tenants { name, slug, type, country?, logoUrl?, pin }` dá `201` ou `409 SLUG_TAKEN`. Slug imutável.

### Código público do atleta

- `athletes.public_code integer NOT NULL`, `CHECK (public_code BETWEEN 100000 AND 999999)`, índice único **global** sem `WHERE` (código de excluído não é reaproveitado). Na Fase B, migration troca para `(tenant_id, public_code)` e a cópia importada mantém o código.
- Geração: `crypto.randomInt(100000, 1000000)`, alocação em lote sob `pg_advisory_xact_lock`, repete até completar.
- Backfill: `generate_series` com `ORDER BY random()` (o código não é segredo).
- Busca: `q` com 6 dígitos começando em 1–9 (`isAthleteCode`) também casa `public_code`. Entra em `publicAthleteColumns` (não é dado pessoal).

### Web

- Público em `/p/[perfil]/...` (home, `t/[slug]/*`, `a/[athleteId]/*`, `c/[clubSlug]`, `ranking` no lugar de `/r/[tenantSlug]`, `telao/[slug]`, `admin/...`). `/` lista os perfis, com "Criar perfil".
- Redirects 307 em `next.config.ts`: `/t|a|c/*`, `/telao/*`, `/admin/*` para `/p/${NEXT_PUBLIC_DEFAULT_PROFILE ?? 'fpb-sp'}/...`; `/r/:slug` para `/p/:slug/ranking`.
- `apiFetch` no navegador lê o slug de `location.pathname` e envia `X-Tenant`; no servidor, `apiFetch(path, { tenant })`. Token por perfil: `birdie_admin_token:<slug>`.

## Migration `0019_profiles.sql` (A1)

1. `CREATE TYPE tenant_type AS ENUM ('confederation','federation','club','private')`.
2. `tenants.type` (padrão `federation`) e `tenants.admin_pin_hash` (nulo).
3. `athletes.tenant_id`: nula, backfill por `COALESCE(guest_tenant_id, afiliação ativa mais recente, qualquer afiliação, tenant da primeira inscrição, pairs.tenant_id, tenant mais antigo)`, `SET NOT NULL`, índice.
4. `athletes.public_code`: nula, backfill distinto, `SET NOT NULL`, check e índice único.
5. Slugs: trocar `clubs_slug_unique` e `tournaments_slug_unique` por `(tenant_id, slug) WHERE deleted_at IS NULL`.

`guest_tenant_id` fica redundante (contrair depois). Janela de deploy: API antiga falha ao criar atleta entre migration e deploy; aceitável com dados de demonstração.

## Fatias

Todo briefing: nomeia a branch; proíbe commit, push, troca de branch, `db:push`, banco `birdie_atlas` e portas 3000/3001.

### A1 — `feat/profiles-a1-schema`

| # | Agente | Entrega |
|---|---|---|
| 0 | sessão principal | Especificação (o contrato fica nela e neste plano) |
| 1 | test-writer | `validators`: `tenant.test.ts` (tipos, slug, PIN 8–64, create/update) e `athlete-code.test.ts` (`isAthleteCode`) |
| 2 | test-writer | `domain/athlete-code.test.ts`: `generateAthleteCode`, `candidateCodes`, `pickFreeCodes` |
| 3 | coder | Implementa 1 e 2 |
| 4 | migration | Schema e `0019_profiles.sql`, só no banco do E2E |
| 5 | coder | `services/athlete-codes.ts` (`allocateAthleteCodes`); `POST /athletes` e `import-csv` gravam `tenantId` e `publicCode` |
| 6 | coder | Avulsos (`guests.ts`) e importação de torneio com tenant do torneio e códigos em lote |
| 7 | coder | Seed: dados no `fpb-sp`, `cbb-br` vazio como confederação, códigos únicos |
| 8 | coder | `publicAthleteColumns.publicCode`, `publicTenantColumns` em todo `tenants.ts`, busca por código, perfil devolve código |
| 9 | web-coder | Admin: coluna "Código", código na ficha, busca "Nome ou código" |
| 10 | web-coder | Público: código no perfil do atleta e na busca |
| 11 | e2e-writer | `athlete-code.spec.ts` |

### A2 — `feat/profiles-a2-api`

| # | Agente | Entrega |
|---|---|---|
| 12 | test-writer | `domain/tenant-scope.test.ts`: `pathResourceRefs`, `decideRequestTenant`, `isTenantVisible` |
| 13 | test-writer | `pin-hash.test.ts` e `admin-session.test.ts` (PIN por perfil, mestre, bloqueio por perfil) |
| 14 | coder | `domain/tenant-scope.ts` |
| 15 | coder | `domain/pin-hash.ts`, token v2 em `admin-session.ts` |
| 16 | coder | `TenantDirectory` com cache em `tenant.ts`, `assertInTenant`, hook `tenantScopeHook` antes do guard |
| 17 | coder | Guard por tenant, `MASTER_ONLY`, `/admin/master-session`, testes HTTP de isolamento |
| 18 | coder | `tenants.ts`: `by-slug`, `POST` com PIN, `PUT`, `PUT /:id/pin`, remover `DELETE` |
| 19–21 | coder | Trocar `getDefaultTenantId()` por `requestTenantId` em athletes, affiliations, clubs, pairs, tournaments, registrations, guest-merge, import-tournament (casar atletas só no tenant), rankings, dashboard, players; `assertInTenant` nos IDs do corpo; conferir `ranking-engine.ts`. **Obrigatório:** `GET /tournaments/by-slug` (`tournaments.ts:98`) e `GET /clubs/by-slug` (`clubs.ts:39`) filtrarem por tenant, porque o slug deixou de ser global no A1 |
| 22 | coder | `reports.ts` e teste que falha se rota nova não tiver dono em `pathResourceRefs` |
| 23 | e2e-writer | `profiles-api.spec.ts` e factories com `{ tenant }` |

### A3 — `feat/profiles-a3-web` (depois de A2 e do PR #121)

| # | Agente | Entrega |
|---|---|---|
| 24 | web-coder | `lib/profile.ts`, `X-Tenant` no `apiFetch`, token por perfil |
| 25 | web-coder | `adminNav(perfil)`, `publicNav(perfil)` |
| 26 | web-coder | Mover pastas para `app/p/[perfil]/{(site),telao,admin}` e layouts novos |
| 27 | web-coder | Redirects e `/` com lista de perfis |
| 28 | web-coder | Diálogo "Criar perfil" (PIN mestre só em memória) |
| 29–32 | web-coder | Links e fetch do portal via `profilePath` |
| 33–36 | web-coder | Admin por perfil (gate com nome do perfil, "Trocar perfil") e links |
| 37–40 | e2e-writer | Prefixar rotas nos specs e WCAG; `profiles.spec.ts` |

### Fechamento de cada PR

Gates, E2E completo, WCAG (A1 e A3), `birdie-verifier`, `birdie-reviewer` (nenhum handler sem `requestTenantId`), `birdie-designer` (A1 e A3), `birdie-docs` (`PROGRESS.md`, `PLANO_ONLINE.md:160`, `PRODUCAO.md`).

## Riscos

- Isolamento depende do hook central mais `assertInTenant`: handler esquecido vaza ou grava entre perfis (fatias 22, 23 e revisor obrigatórios).
- `tenants.ts` faz `select()` cru: a projeção pública (fatia 8) entra no mesmo PR da coluna do hash.
- Importação de torneio hoje casa atletas pelo nome em todos os perfis (fatia 21).
- Telão, og:image e links antigos dependem dos redirects; PWA abre na lista de perfis.
- Cache de tenant em memória vale só com uma instância.
- PIN não roda no E2E (`ADMIN_PIN: ''`); fluxos de PIN ficam nos testes HTTP.
- Não verificado: `ranking-engine.ts` (`autoInclude`) e convivência dos segmentos `[perfil]` no Next 16 (a fatia 26 confirma no build).

## Fase B — importar atleta de outro perfil (30/11/2026)

Contrato na especificação (seção Tenant, "Importar atleta de outro perfil"). Decisões: sugestão por `POST` (nada de nome/ano no log); ano da cópia vem do admin, nunca da origem; índice por perfil parcial (`deleted_at IS NULL`); no CSV, linha com 1 candidato já vem marcada para importar. Migration `0020`: `imported_from_athlete_id`/`imported_from_tenant_id` com check de par, `athletes_public_code_origin_unique (public_code) WHERE imported_from_athlete_id IS NULL`, `athletes_tenant_public_code_unique (tenant_id, public_code) WHERE deleted_at IS NULL`, índice simples em `public_code`, e sai `athletes_public_code_unique`. Para a Fase C, a agregação usa `public_code`, não `imported_from`.

## Fase C — perfil pai (30/11/2026)

Dois PRs: C1 vínculos e portal (migration `0021_tenant_links`), C2 ranking do pai (sem migration). Decisões: o pai propõe e o filho aceita, qualquer um revoga; leitura de um nível, grafo pode ser DAG (perfil pai e filho ao mesmo tempo, filho com vários pais), ciclo proibido; `isTenantVisible` não muda — o pai lê filhos só por `GET /tournaments?public=true&children=true` e pelo ranking; o portal do pai linka para o portal do filho. C2: em todo ranking do pai entram os torneios oficiais encerrados dos filhos aceitos, do mesmo ano e de nível com regra; a agregação é por `public_code` com atleta canônico (`pickCanonicalAthlete`: não excluído, do perfil do ranking, original, menor id), sem cópia automática; recálculo ao aceitar/revogar e ao encerrar/reabrir/excluir torneio do filho; escrita do recálculo atômica com lock por ranking.
