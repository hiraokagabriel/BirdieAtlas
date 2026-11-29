# BirdieAtlas — regras para agentes

A fonte de verdade é [`docs/ESPECIFICACAO_COMPLETA.md`](docs/ESPECIFICACAO_COMPLETA.md). Leia a seção relevante antes de mudar comportamento, contrato ou schema, e atualize-a no mesmo PR. O andamento fica em [`PROGRESS.md`](PROGRESS.md). A ordem dos passos de uma mudança (branch, gates, verificador, revisor, PR) fica em [`workflow.md`](workflow.md).

## Início de sessão

Ao abrir um chat novo, leia nesta ordem antes de agir:

1. [`PROGRESS.md`](PROGRESS.md), seção "Estado atual": o que foi feito, o que falta e as armadilhas do ambiente.
2. [`docs/ESPECIFICACAO_COMPLETA.md`](docs/ESPECIFICACAO_COMPLETA.md): só a seção da área que vai mexer.
3. Conforme a tarefa:
   - versão online: [`docs/PLANO_ONLINE.md`](docs/PLANO_ONLINE.md) (fases) e [`docs/PRODUCAO.md`](docs/PRODUCAO.md) (contas e deploy);
   - UI: [`docs/DESIGN.md`](docs/DESIGN.md), [`docs/PRODUCT.md`](docs/PRODUCT.md), templates em `docs/design/` e decisões em [`docs/REDESIGN.md`](docs/REDESIGN.md);
   - ambiente local: [`docs/SETUP.md`](docs/SETUP.md);
   - acessibilidade manual: [`docs/ACESSIBILIDADE_LEITOR_DE_TELA.md`](docs/ACESSIBILIDADE_LEITOR_DE_TELA.md);
   - contrato HTTP: `docs/api/`.
4. `git log --oneline -20` e `gh pr list` para ver se algo mudou desde a última atualização do `PROGRESS.md`.

Ao terminar uma entrega, atualize a seção "Estado atual" do `PROGRESS.md` no mesmo PR.

## Antes de entregar

- Rode `pnpm turbo run check-types lint test build`: é o que o CI roda.
- Regra de domínio nova vai para `apps/api/src/domain` ou `packages/validators`, com teste.
- Commits em Conventional Commits. Nunca commitar direto na `main`: trabalhe numa branch e abra PR.

## Regras que não se negociam

- TypeScript estrito, sem `any`. Na API, imports relativos terminam em `.js`.
- Todo input da API passa por Zod antes da lógica. Erros seguem `{ error, code?, details? }`, pelo handler único em `apps/api/src/http/errors.ts`.
- Coleções de topo devolvem `{ data, pagination }`.
- Autorização é feita pelo guard global em `apps/api/src/middleware/admin-guard.ts`, nunca dentro do handler. Toda escrita exige modo admin.
- Endpoints públicos nunca devolvem e-mail, CPF, telefone ou data de nascimento: use `publicAthleteColumns`.
- O tenant vem do servidor (`DEFAULT_TENANT_SLUG`). Ignore `tenantId` enviado pelo cliente.
- Registros de negócio usam soft delete (`deletedAt`). Não apague fisicamente.
- Status do torneio só muda pelo ciclo de vida (`packages/validators/src/tournament.ts`), nunca por edição direta.

## Banco de dados

- Schema único em `apps/api/src/db/schema.ts`. Mudou o schema: `db:generate`, revise o SQL, `db:migrate`. `db:push` é proibido.
- `db:reset` apaga o banco local e recria pelas migrations; depois rode `db:seed`. O banco local é descartável.
- `pnpm db:backup` e `pnpm db:restore <arquivo> --yes` (raiz) fazem backup e restauração pelo contêiner. Agente nunca roda `db:restore` no banco `birdie_atlas`; para testar, use `--db birdieatlas_e2e`.
- Em `matches`, a rodada 1 é a final e a rodada de número mais alto é a primeira fase. Use o gerador de `apps/api/src/domain/bracket.ts`; não monte chaves à mão.

## Web

- Next.js 16 difere das versões que você conhece: leia `apps/web/AGENTS.md` e o guia em `node_modules/next/dist/docs/` antes de escrever código web.
- Admin usa TanStack Query com `apiFetch` (`apps/web/src/lib/api.ts`); páginas públicas são Server Components.
- Navegação só em `apps/web/src/lib/navigation.ts`. Nunca crie outra sidebar, shell ou layout administrativo.
- Toda tela trata carregamento, erro, vazio e sucesso, só com dados reais da API.
- Visual segue [`docs/DESIGN.md`](docs/DESIGN.md) (tokens, tipografia, alturas de controle, estados, anti-padrões); templates em `docs/design/`. Cor nova vira token em `globals.css`.
- UI nova mantém o spec WCAG verde (axe + teclado, em `apps/e2e`): campo com `Field`, escolha exclusiva com `ChoiceGroup`, abas com `Tabs`, diálogo com `Dialog`, ícone sem texto com `aria-label`. Rodar: `pnpm --filter @birdie-atlas/e2e exec playwright test wcag --project=main`. Exceção só em `ALLOWED_VIOLATIONS` (`apps/e2e/support/axe.ts`), com motivo e critério; nunca desligar regra inteira.

## Testes E2E

- `pnpm e2e` roda o Playwright de `apps/e2e` (precisa do Postgres: `docker compose up -d`). Primeira vez: `pnpm e2e:install` (só o Chromium). Não faz parte de `pnpm turbo run check-types lint test build`; só o `check-types` e o `lint` do pacote entram lá.
- O E2E usa banco e portas próprios, para não tocar no ambiente de desenvolvimento: banco `birdieatlas_e2e` (apagado e recriado pelo `global-setup`), API na 3201 e web na 3200 (build de produção em `.next-e2e`). Nunca aponte `E2E_DATABASE_URL` para `birdie_atlas`: o setup recusa nomes sem "e2e".
- Cada spec cria os próprios dados pela API (`apps/e2e/support/factories.ts`) e usa locators por papel e rótulo. Teste instável é falha: corrija a causa. Comportamento ainda não implementado vira `test.fixme` com o motivo, nunca asserção enfraquecida.
- Depurar: `pnpm --filter @birdie-atlas/e2e e2e:report` abre o relatório HTML; o trace da primeira repetição fica em `apps/e2e/test-results` (`pnpm --filter @birdie-atlas/e2e exec playwright show-trace <trace.zip>`). `E2E_SKIP_BUILD=1` reaproveita o build do web (rode sem ele quando o código do web mudar).

## Agentes do projeto

- Em `.claude/agents/`, cada agente faz uma coisa, com modelo e esforço (`effort`) no frontmatter. Tabela completa e ordem de uso em [`workflow.md`](workflow.md) ("Agentes por custo"). Resumo:
  - Planejar e localizar: `birdie-planner` (Opus, alto: quebra o pedido em fatias com briefing e agente), `birdie-explorer` (Haiku, baixo: arquivo:linha).
  - Implementar, uma camada por agente: `birdie-test-writer` (Sonnet, médio: teste unitário que falha), `birdie-coder` (Haiku, médio: validators e API), `birdie-migration` (Sonnet, alto: schema e migration, só aplica no banco do E2E), `birdie-web-coder` (Sonnet, médio: `apps/web`), `birdie-e2e-writer` (Sonnet, médio: spec Playwright).
  - Checar: `birdie-gates` (Haiku, baixo: roda gates e resume), `birdie-verifier` (Sonnet, médio: verificação independente), `birdie-designer` (Sonnet, médio: visual), `birdie-reviewer` (Opus, alto: diff contra estas regras), `birdie-ci-triage` (Sonnet, baixo: CI vermelho).
  - Fechar: `birdie-docs` (Sonnet, baixo: `PROGRESS.md` e especificação).
- Quem implementa não é quem verifica: use o verificador depois de cada mudança de comportamento, o revisor antes do PR e o designer em todo PR que muda UI.
- Para poupar contexto: varredura vai para o `birdie-explorer`, log longo para o `birdie-gates`, fatia especificada para o agente da camada. Desenho de solução, contrato e especificação ficam na sessão principal. Não suba modelo ou esforço para compensar briefing vago: melhore o briefing.
- Todo briefing de agente nomeia a branch e proíbe commit, push, `db:push` e mexer no banco `birdie_atlas` e nas portas 3000/3001; verificação pesada usa o banco e as portas do E2E.

## Skills e plugins

- Plugins do projeto em `.claude/settings.json`; skills de terceiros copiadas em `.claude/skills/` (origem, versão e como atualizar em `.claude/skills/README.md`). Este arquivo e a especificação vencem qualquer skill.
- Conflitos conhecidos: erros seguem `{ error, code?, details? }`, não o formato aninhado do `api-and-interface-design`; dados remotos no admin usam TanStack Query, não SWR (`vercel-react-best-practices`); RLS, Supabase Auth e pg_cron do `supabase-postgres-best-practices` não se aplicam (o tenant é filtrado na aplicação); migrations do Drizzle não têm `down`, então a reversão é por expandir e contrair, não pelo "down path" do `deprecation-and-migration`.
- `security-guidance` roda só os avisos por padrão: as revisões por LLM estão desligadas (`ENABLE_CODE_SECURITY_REVIEW=0` no `env` de `.claude/settings.json`) enquanto o projeto roda só localmente. Não religue sem combinar.
- Navegador na verificação: skill `playwright-cli`. Onde ela diz `playwright-cli <comando>`, rode `pnpm --filter @birdie-atlas/e2e exec playwright cli <comando>` (vem com o `@playwright/test` de `apps/e2e`; não há binário global). Arquivos de sessão ficam em `.playwright-cli/`, ignorado pelo Git.

## Ambiente local

- `apps/api/.env` precisa de `DEFAULT_TENANT_SLUG=fpb-sp` e `DEV_ADMIN_MODE=true` (ver `.env.example`).
- PostgreSQL: `docker compose up -d`.
- Textos em português com acentuação correta, arquivos em UTF-8.
