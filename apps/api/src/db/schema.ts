import {
  pgTable,
  pgEnum,
  text,
  timestamp,
  integer,
  boolean,
  date,
  real,
  jsonb,
  uniqueIndex,
  index,
  check,
  customType,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import type { AutoScheduleBody, CategoryDrawConfig, RoundScoring, TournamentBranding } from '@birdie-atlas/validators'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const id = () => text('id').primaryKey().notNull()
const timestamps = {
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}
/** Soft delete: registros de negócio nunca são apagados fisicamente (resultados e rankings dependem deles). */
const softDelete = {
  deletedAt: timestamp('deleted_at'),
}
/** Unicidade só entre registros não excluídos, para um slug poder ser reutilizado após exclusão. */
const notDeleted = sql`deleted_at IS NULL`

// ---------------------------------------------------------------------------
// Enums
// ---------------------------------------------------------------------------
export const genderEnum = pgEnum('gender', ['M', 'F'])

export const disciplineEnum = pgEnum('discipline', [
  'MS', 'WS', 'MD', 'WD', 'XD',
])

export const drawTypeEnum = pgEnum('draw_type', [
  'single_elimination', 'round_robin', 'group_then_elimination', 'swiss', 'double_elimination',
])

export const matchStatusEnum = pgEnum('match_status', [
  'pending', 'in_progress', 'completed', 'walkover', 'retired', 'cancelled',
])

export const tournamentStatusEnum = pgEnum('tournament_status', [
  'draft', 'registration_open', 'registration_closed',
  'in_progress', 'completed', 'cancelled',
])

// Oficial pontua nos rankings; amistoso guarda tudo (chaves, resultados, colocação) mas nunca pontua.
export const tournamentKindEnum = pgEnum('tournament_kind', ['official', 'friendly'])

export const tournamentLevelEnum = pgEnum('tournament_level', [
  'local', 'regional', 'state', 'national', 'international',
])

export const rankingStatusEnum = pgEnum('ranking_status', [
  'active', 'inactive', 'archived',
])

export const registrationStatusEnum = pgEnum('registration_status', [
  'pending', 'approved', 'rejected',
])

// Tipo do perfil (tenant): confederação, federação, clube ou privado.
export const tenantTypeEnum = pgEnum('tenant_type', ['confederation', 'federation', 'club', 'private'])

// ---------------------------------------------------------------------------
// Tenants
// ---------------------------------------------------------------------------
export const tenants = pgTable('tenants', {
  id: id(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  country: text('country').notNull().default('BR'),
  logoUrl: text('logo_url'),
  type: tenantTypeEnum('type').notNull().default('federation'),
  adminPinHash: text('admin_pin_hash'),
  ...timestamps,
})

// Vínculo pai ↔ filho entre perfis. Sem soft delete: `revoked` é o fim do ciclo.
export const tenantLinkStatusEnum = pgEnum('tenant_link_status', ['pending', 'accepted', 'revoked'])

export const tenantLinks = pgTable('tenant_links', {
  id: id(),
  parentTenantId: text('parent_tenant_id').notNull().references(() => tenants.id),
  childTenantId: text('child_tenant_id').notNull().references(() => tenants.id),
  status: tenantLinkStatusEnum('status').notNull().default('pending'),
  acceptedAt: timestamp('accepted_at'),
  revokedAt: timestamp('revoked_at'),
  ...timestamps,
}, (table) => [
  check('tenant_links_not_self', sql`${table.parentTenantId} <> ${table.childTenantId}`),
  uniqueIndex('tenant_links_pair_active_unique').on(table.parentTenantId, table.childTenantId)
    .where(sql`status IN ('pending','accepted')`),
  index('tenant_links_child_idx').on(table.childTenantId),
])

// ---------------------------------------------------------------------------
// Clubs
// ---------------------------------------------------------------------------
export const clubs = pgTable('clubs', {
  id: id(),
  name: text('name').notNull(),
  slug: text('slug').notNull(),
  tenantId: text('tenant_id').notNull().references(() => tenants.id),
  city: text('city'),
  state: text('state'),
  logoUrl: text('logo_url'),
  coverUrl: text('cover_url'),
  primaryColor: text('primary_color'),
  secondaryColor: text('secondary_color'),
  active: boolean('active').notNull().default(true),
  ...softDelete,
  ...timestamps,
}, (table) => [
  uniqueIndex('clubs_tenant_slug_unique').on(table.tenantId, table.slug).where(notDeleted),
])

// ---------------------------------------------------------------------------
// Athletes
// ---------------------------------------------------------------------------
export const athletes = pgTable('athletes', {
  id: id(),
  tenantId: text('tenant_id').notNull().references(() => tenants.id),
  // Código público de 6 dígitos (100000..999999); não é dado pessoal. Único global entre originais;
  // cópias importadas repetem o código do original, únicas por perfil.
  publicCode: integer('public_code').notNull(),
  name: text('name').notNull(),
  gender: genderEnum('gender').notNull(),
  // Só o ano: a versão online guarda o mínimo de dados pessoais (sem e-mail nem data completa).
  birthYear: integer('birth_year'),
  nationality: text('nationality').notNull().default('BR'),
  photoUrl: text('photo_url'),
  active: boolean('active').notNull().default(true),
  // Avulso: criado só com o nome para um torneio amistoso (sem cadastro completo). Fica fora da lista de
  // Atletas do admin; o mesmo avulso é reaproveitado pelo nome em outras categorias e amistosos.
  guest: boolean('guest').notNull().default(false),
  // Federação do avulso (atleta não tem tenant): o pareamento pelo nome só casa avulsos da mesma federação.
  guestTenantId: text('guest_tenant_id').references(() => tenants.id),
  // Cópia importada de outro perfil: aponta para o original e o perfil de origem (os dois nulos ou os dois preenchidos).
  importedFromAthleteId: text('imported_from_athlete_id').references((): AnyPgColumn => athletes.id),
  importedFromTenantId: text('imported_from_tenant_id').references(() => tenants.id),
  ...softDelete,
  ...timestamps,
}, (table) => [
  index('athletes_tenant_idx').on(table.tenantId),
  check('athletes_public_code_range', sql`${table.publicCode} BETWEEN 100000 AND 999999`),
  check('athletes_imported_from_pair', sql`(${table.importedFromAthleteId} IS NULL) = (${table.importedFromTenantId} IS NULL)`),
  // Originais: global e sem notDeleted, código de atleta excluído não é reaproveitado.
  uniqueIndex('athletes_public_code_origin_unique').on(table.publicCode).where(sql`imported_from_athlete_id IS NULL`),
  // Cópias: o código repete o do original, mas só uma vez por perfil.
  uniqueIndex('athletes_tenant_public_code_unique').on(table.tenantId, table.publicCode).where(notDeleted),
  index('athletes_public_code_idx').on(table.publicCode),
])

// ---------------------------------------------------------------------------
// Athlete Affiliations
// ---------------------------------------------------------------------------
export const athleteAffiliations = pgTable('athlete_affiliations', {
  id: id(),
  athleteId: text('athlete_id').notNull().references(() => athletes.id),
  clubId: text('club_id').notNull().references(() => clubs.id),
  tenantId: text('tenant_id').notNull().references(() => tenants.id),
  startedAt: date('started_at').notNull(),
  endedAt: date('ended_at'),
  ...timestamps,
})

// ---------------------------------------------------------------------------
// Pairs (Duplas)
// ---------------------------------------------------------------------------
export const pairs = pgTable('pairs', {
  id: id(),
  tenantId: text('tenant_id').notNull().references(() => tenants.id),
  athlete1Id: text('athlete1_id').notNull().references(() => athletes.id),
  athlete2Id: text('athlete2_id').notNull().references(() => athletes.id),
  discipline: disciplineEnum('discipline').notNull(),
  active: boolean('active').notNull().default(true),
  ...softDelete,
  ...timestamps,
})

// ---------------------------------------------------------------------------
// Tournaments
// ---------------------------------------------------------------------------
export const tournaments = pgTable('tournaments', {
  id: id(),
  tenantId: text('tenant_id').notNull().references(() => tenants.id),
  name: text('name').notNull(),
  slug: text('slug').notNull(),
  status: tournamentStatusEnum('status').notNull().default('draft'),
  level: tournamentLevelEnum('level').notNull().default('state'),
  kind: tournamentKindEnum('kind').notNull().default('official'),
  startDate: date('start_date').notNull(),
  endDate: date('end_date').notNull(),
  location: text('location'),
  city: text('city'),
  state: text('state'),
  // Informativo (aparece nas telas); quem fecha as inscrições continua sendo o ciclo de vida.
  registrationDeadline: date('registration_deadline'),
  // Quadras disponíveis no torneio (1..court_count), para chamar partidas. Nulo: não configurado.
  courtCount: integer('court_count'),
  pointsAwarded: boolean('points_awarded').notNull().default(false),
  // Oculto do portal público: só o admin vê (cópias de teste e torneios em preparação).
  hidden: boolean('hidden').notNull().default(false),
  // Parâmetros da última agenda automática aplicada, reutilizados ao agendar vagas preenchidas da eliminatória.
  lastScheduleParams: jsonb('last_schedule_params').$type<Omit<AutoScheduleBody, 'dryRun' | 'reschedule'>>(),
  // Identidade visual do campeonato (cores claro/escuro e logo). Nulo: visual padrão do BirdieAtlas.
  branding: jsonb('branding').$type<TournamentBranding>(),
  ...softDelete,
  ...timestamps,
}, (table) => [
  uniqueIndex('tournaments_tenant_slug_unique').on(table.tenantId, table.slug).where(notDeleted),
])

// ---------------------------------------------------------------------------
// Imagens enviadas (logos), já comprimidas no navegador. Poucas e pequenas: ficam no próprio Postgres.
// ---------------------------------------------------------------------------
const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' })

export const images = pgTable('images', {
  id: id(),
  tenantId: text('tenant_id').notNull().references(() => tenants.id),
  mime: text('mime').notNull(),
  bytes: bytea('bytes').notNull(),
  width: integer('width').notNull(),
  height: integer('height').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
})

// ---------------------------------------------------------------------------
// Pontos de restauração: retrato do torneio (categorias, inscrições, chaves, partidas e resultados) para voltar
// atrás depois de uma mudança grande, como um sorteio. O conteúdo é o JSON de `TournamentSnapshot`.
// ---------------------------------------------------------------------------
export const tournamentSnapshots = pgTable('tournament_snapshots', {
  id: id(),
  tournamentId: text('tournament_id').notNull().references(() => tournaments.id),
  label: text('label').notNull(),
  // 'manual' (botão) ou 'auto' (antes de restaurar ou importar).
  kind: text('kind').notNull().default('manual'),
  data: jsonb('data').notNull(),
  ...softDelete,
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => [
  index('tournament_snapshots_tournament_idx').on(table.tournamentId, table.createdAt),
])

// ---------------------------------------------------------------------------
// Tournament Categories
// ---------------------------------------------------------------------------
export const tournamentCategories = pgTable('tournament_categories', {
  id: id(),
  tournamentId: text('tournament_id').notNull().references(() => tournaments.id),
  discipline: disciplineEnum('discipline').notNull(),
  name: text('name').notNull(),
  drawType: drawTypeEnum('draw_type').notNull().default('single_elimination'),
  maxEntries: integer('max_entries'),
  seedCount: integer('seed_count').notNull().default(4),
  // Sistema de pontuação (ver packages/validators/src/scoring.ts). Padrão: 21 pontos, teto 30, melhor de 3.
  pointsPerSet: integer('points_per_set').notNull().default(21),
  setPointCap: integer('set_point_cap').notNull().default(30),
  setsToWin: integer('sets_to_win').notNull().default(2),
  // Pontuação própria de fases (`groups` ou o número da rodada da chave); fase sem chave segue a das colunas acima.
  roundScoring: jsonb('round_scoring').$type<RoundScoring>(),
  // Configuração padrão do sorteio (grupos, rodadas do suíço, reset da dupla eliminação); o sorteio pode sobrescrever.
  drawConfig: jsonb('draw_config').$type<CategoryDrawConfig>(),
  // Quadras exclusivas da categoria (só ela joga nelas). Nulo: usa as quadras não reservadas do torneio.
  courts: integer('courts').array(),
  // Posição na ordem do torneio (admin reordena as classes da grade). Empate: ordem de criação.
  sortOrder: integer('sort_order').notNull().default(0),
  // Vagas reservadas para colocados de outra categoria (só single_elimination no destino). Ambos nulos ou ambos preenchidos.
  qualifierSourceCategoryId: text('qualifier_source_category_id').references((): AnyPgColumn => tournamentCategories.id),
  qualifierSlotCount: integer('qualifier_slot_count'),
  ...softDelete,
  ...timestamps,
}, (table) => [
  check('categories_qualifier_pair', sql`(${table.qualifierSourceCategoryId} IS NULL AND ${table.qualifierSlotCount} IS NULL) OR (${table.qualifierSourceCategoryId} IS NOT NULL AND ${table.qualifierSlotCount} BETWEEN 1 AND 8 AND ${table.qualifierSourceCategoryId} <> ${table.id})`),
  index('categories_qualifier_source_idx').on(table.qualifierSourceCategoryId),
])

// ---------------------------------------------------------------------------
// Tournament Registrations
// ---------------------------------------------------------------------------
export const tournamentRegistrations = pgTable('tournament_registrations', {
  id: id(),
  categoryId: text('category_id').notNull().references(() => tournamentCategories.id),
  // Singles: athleteId. Duplas: pairId (os atletas vêm da dupla). Exatamente um dos dois.
  athleteId: text('athlete_id').references(() => athletes.id),
  pairId: text('pair_id').references(() => pairs.id),
  seed: integer('seed'),
  status: registrationStatusEnum('status').notNull().default('pending'),
  notes: text('notes'),
  rankingPointsAtEntry: integer('ranking_points_at_entry'),
  finalPlacement: integer('final_placement'),
  // Presença confirmada na mesa no dia do torneio (check-in). Só inscrições aprovadas.
  checkedInAt: timestamp('checked_in_at'),
  // Vaga reservada para o colocado N de outra categoria: sem atleta nem dupla até a origem terminar.
  qualifierPlacement: integer('qualifier_placement'),
  ...softDelete,
  ...timestamps,
}, (table) => [
  check('registrations_athlete_xor_pair', sql`((${table.athleteId} IS NULL) <> (${table.pairId} IS NULL)) OR (${table.qualifierPlacement} IS NOT NULL AND ${table.athleteId} IS NULL AND ${table.pairId} IS NULL)`),
  uniqueIndex('registrations_category_qualifier_unique').on(table.categoryId, table.qualifierPlacement)
    .where(sql`deleted_at IS NULL AND qualifier_placement IS NOT NULL`),
  // Um atleta ou dupla por categoria; inscrições recusadas ou excluídas não ocupam a vaga.
  uniqueIndex('registrations_category_athlete_unique').on(table.categoryId, table.athleteId)
    .where(sql`deleted_at IS NULL AND status <> 'rejected'`),
  uniqueIndex('registrations_category_pair_unique').on(table.categoryId, table.pairId)
    .where(sql`deleted_at IS NULL AND status <> 'rejected'`),
  index('registrations_category_idx').on(table.categoryId),
  index('registrations_status_idx').on(table.status),
])

// ---------------------------------------------------------------------------
// Draws
// ---------------------------------------------------------------------------
export const draws = pgTable('draws', {
  id: id(),
  categoryId: text('category_id').notNull().references(() => tournamentCategories.id),
  generatedAt: timestamp('generated_at').defaultNow().notNull(),
  published: boolean('published').notNull().default(false),
  drawMode: text('draw_mode').notNull().default('random'),
  // Configuração do formato (grupos + eliminatória: { groupCount, advancePerGroup }).
  config: jsonb('config'),
  ...timestamps,
})

// ---------------------------------------------------------------------------
// Matches
// ---------------------------------------------------------------------------
export const matches = pgTable('matches', {
  id: id(),
  drawId: text('draw_id').notNull().references(() => draws.id),
  round: integer('round').notNull(),
  position: integer('position').notNull(),
  registration1Id: text('registration1_id').references(() => tournamentRegistrations.id),
  registration2Id: text('registration2_id').references(() => tournamentRegistrations.id),
  nextMatchId: text('next_match_id'),
  status: matchStatusEnum('status').notNull().default('pending'),
  // Partida cancelada (status 'cancelled'): motivo informado pelo admin; nulo nas demais.
  cancelReason: text('cancel_reason'),
  scheduledAt: timestamp('scheduled_at'),
  courtNumber: integer('court_number'),
  // Quadra prevista pela agenda automática (estimativa); `court_number` só vem quando a mesa chama a partida.
  plannedCourt: integer('planned_court'),
  // Rótulo da fase quando não é o padrão de eliminação simples (ex.: "Rodada 3" no todos contra todos).
  roundLabel: text('round_label'),
  // Grupos + eliminatória: letra do grupo e fase da partida ('group' | 'knockout'). Nulos nos outros formatos.
  groupKey: text('group_key'),
  // Eliminação dupla: slot (1|2) do vencedor em next_match_id e destino do perdedor.
  nextSlot: integer('next_slot'),
  loserNextMatchId: text('loser_next_match_id'),
  loserNextSlot: integer('loser_next_slot'),
  stage: text('stage'),
  // Eliminatória de grupos: origem da vaga vinda de grupo (letra + colocação) enquanto o lado está vazio.
  slot1Source: jsonb('slot1_source').$type<{ groupKey: string; rank: number }>(),
  slot2Source: jsonb('slot2_source').$type<{ groupKey: string; rank: number }>(),
  ...timestamps,
})

// ---------------------------------------------------------------------------
// Match Results
// ---------------------------------------------------------------------------
export const matchResults = pgTable('match_results', {
  id: id(),
  matchId: text('match_id').notNull().references(() => matches.id),
  setNumber: integer('set_number').notNull(),
  score1: integer('score1').notNull(),
  score2: integer('score2').notNull(),
  ...timestamps,
})

// ---------------------------------------------------------------------------
// Match Live States
//
// Placar provisório de uma partida em andamento: a sequência de pontos (1 ou 2 = quem
// marcou). Fica numa tabela própria, separada de match_results, para que dado provisório
// nunca seja lido como resultado por colocação, pontos, ranking ou encerramento.
// `version` sobe a cada escrita e serve de verificação otimista entre operadores.
// ---------------------------------------------------------------------------
export const matchLiveStates = pgTable('match_live_states', {
  id: id(),
  matchId: text('match_id').notNull().references(() => matches.id),
  points: jsonb('points').$type<(1 | 2)[]>().notNull().default(sql`'[]'::jsonb`),
  version: integer('version').notNull().default(0),
  ...timestamps,
}, (table) => [
  uniqueIndex('match_live_states_match_unique').on(table.matchId),
])

// ---------------------------------------------------------------------------
// Histórico de resultados: uma linha por gravação de resultado oficial, com o antes e o depois.
// Só acrescenta (é um registro de auditoria): nunca é editado nem apagado. Sem identidade de
// usuário até o Clerk; a origem (diálogo do admin ou quadra ao vivo) e a quadra identificam a mesa.
// ---------------------------------------------------------------------------
// 'cascade': a partida perdeu o resultado (ou o placar ao vivo) porque o vencedor de uma anterior mudou.
export const resultSourceEnum = pgEnum('result_source', ['dialog', 'live', 'cascade'])

export const matchResultEvents = pgTable('match_result_events', {
  id: id(),
  // Sem FK: refazer a chave apaga as partidas, e o histórico precisa continuar existindo.
  matchId: text('match_id').notNull(),
  source: resultSourceEnum('source').notNull(),
  courtNumber: integer('court_number'),
  previousStatus: matchStatusEnum('previous_status').notNull(),
  previousSets: jsonb('previous_sets').$type<{ setNumber: number; score1: number; score2: number }[]>().notNull(),
  nextStatus: matchStatusEnum('next_status').notNull(),
  nextSets: jsonb('next_sets').$type<{ setNumber: number; score1: number; score2: number }[]>().notNull(),
  /** Partidas seguintes que perderam resultado ou placar ao vivo porque o vencedor mudou (cada uma ganha seu evento 'cascade'). */
  resetMatchCount: integer('reset_match_count').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => [
  index('match_result_events_match_idx').on(table.matchId, table.createdAt),
])

// ---------------------------------------------------------------------------
// Rankings
// ---------------------------------------------------------------------------
export const rankings = pgTable('rankings', {
  id: id(),
  tenantId: text('tenant_id').notNull().references(() => tenants.id),
  name: text('name').notNull(),
  slug: text('slug').notNull(),
  description: text('description'),
  discipline: disciplineEnum('discipline').notNull(),
  year: integer('year').notNull(),
  status: rankingStatusEnum('status').notNull().default('active'),
  countBestResults: integer('count_best_results'),
  minTournamentsRequired: integer('min_tournaments_required').notNull().default(0),
  isPublic: boolean('is_public').notNull().default(true),
  autoInclude: boolean('auto_include').notNull().default(false),
  lastCalculatedAt: timestamp('last_calculated_at'),
  deletedAt: timestamp('deleted_at'),
  ...timestamps,
}, (table) => [
  uniqueIndex('rankings_tenant_slug_unique').on(table.tenantId, table.slug).where(notDeleted),
])

// ---------------------------------------------------------------------------
// Point Rules
// ---------------------------------------------------------------------------
export const pointRules = pgTable('point_rules', {
  id: id(),
  rankingId: text('ranking_id').notNull().references(() => rankings.id),
  tournamentLevel: tournamentLevelEnum('tournament_level').notNull(),
  discipline: disciplineEnum('discipline'),
  category: text('category'),
  multiplier: real('multiplier').notNull().default(1.0),
  participationBonus: real('participation_bonus').notNull().default(0),
  entries: jsonb('entries').notNull().default('[]'),
  deletedAt: timestamp('deleted_at'),
  ...timestamps,
})

// ---------------------------------------------------------------------------
// Ranking Tournaments
// ---------------------------------------------------------------------------
export const rankingTournaments = pgTable('ranking_tournaments', {
  id: id(),
  rankingId: text('ranking_id').notNull().references(() => rankings.id),
  tournamentId: text('tournament_id').notNull().references(() => tournaments.id),
  levelOverride: tournamentLevelEnum('level_override'),
  tournamentMultiplier: real('tournament_multiplier').notNull().default(1.0),
  isScoring: boolean('is_scoring').notNull().default(true),
  notes: text('notes'),
  deletedAt: timestamp('deleted_at'),
  ...timestamps,
})

// ---------------------------------------------------------------------------
// Ranking Entries
// ---------------------------------------------------------------------------
export const rankingEntries = pgTable('ranking_entries', {
  id: id(),
  rankingId: text('ranking_id').notNull().references(() => rankings.id),
  athleteId: text('athlete_id').notNull().references(() => athletes.id),
  athlete2Id: text('athlete2_id').references(() => athletes.id),
  position: integer('position').notNull(),
  previousPosition: integer('previous_position'),
  totalPoints: real('total_points').notNull().default(0),
  tournamentsCount: integer('tournaments_count').notNull().default(0),
  resultsDetail: jsonb('results_detail').notNull().default('[]'),
  manualAdjustment: real('manual_adjustment').notNull().default(0),
  overrideReason: text('override_reason'),
  overrideByUserId: text('override_by_user_id'),
  overrideAt: timestamp('override_at'),
  calculatedAt: timestamp('calculated_at'),
  ...timestamps,
})
