import type { FastifyInstance } from 'fastify'
import { and, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { callMatchBodySchema } from '@birdie-atlas/validators'
import { db } from '../db/index.js'
import { matches, tournaments } from '../db/schema.js'
import { checkCall, courtBoard } from '../domain/courts.js'
import { loadCourtsState } from '../services/courts.js'
import { findOwnerTournament, isTournamentLocked, TOURNAMENT_LOCKED_MESSAGE } from '../services/match-result.js'

// Quadras do torneio e "Chamar partida". Regra pura em domain/courts.ts.

const tournamentParams = z.object({ id: z.string().trim().min(1) })
const matchParams = z.object({ matchId: z.string().trim().min(1) })

type Outcome = { status: 200 | 404 | 409 | 422; body: unknown }

const notFound: Outcome = { status: 404, body: { error: 'Partida não encontrada.', code: 'MATCH_NOT_FOUND' } }

export async function courtsRoutes(app: FastifyInstance) {
  // Público (telão e painel): estado de cada quadra; nenhum dado pessoal.
  app.get('/tournaments/:id/courts', async (request, reply) => {
    const { id } = tournamentParams.parse(request.params)
    const [tournament] = await db.select({ courtCount: tournaments.courtCount }).from(tournaments)
      .where(and(eq(tournaments.id, id), isNull(tournaments.deletedAt)))
    if (!tournament) return reply.status(404).send({ error: 'Torneio não encontrado.', code: 'TOURNAMENT_NOT_FOUND' })
    const state = await loadCourtsState(db, id, false)
    const courts = courtBoard(tournament.courtCount ?? 0, state.matches, state.courtsByCategory)
      .map((c) => ({ ...c, freeSince: c.freeSince?.toISOString() ?? null }))
    return { courtCount: tournament.courtCount, courts }
  })

  // Chama a partida para uma quadra: a pedida ou a livre há mais tempo entre as permitidas para a categoria.
  app.post('/draws/matches/:matchId/call', async (request, reply) => {
    const { matchId } = matchParams.parse(request.params)
    const body = callMatchBodySchema.parse(request.body ?? {})

    const outcome = await db.transaction(async (tx): Promise<Outcome> => {
      // Trava a partida e depois o torneio, na mesma ordem do `live/start` (sem deadlock entre os dois);
      // a trava do torneio serializa duas chamadas que disputam a mesma quadra.
      const [found] = await tx.select({ drawId: matches.drawId }).from(matches).where(eq(matches.id, matchId)).for('update')
      if (!found) return notFound
      const owner = await findOwnerTournament(tx, found.drawId)
      if (!owner) return notFound
      const [tournament] = await tx.select({ courtCount: tournaments.courtCount, status: tournaments.status }).from(tournaments)
        .where(eq(tournaments.id, owner.id)).for('update')
      if (!tournament) return notFound
      if (isTournamentLocked(tournament.status)) return { status: 409, body: { error: TOURNAMENT_LOCKED_MESSAGE, code: 'TOURNAMENT_LOCKED' } }
      if (!tournament.courtCount) {
        return { status: 422, body: { error: 'Informe quantas quadras o torneio tem antes de chamar partidas.', code: 'NO_COURTS_CONFIGURED' } }
      }

      const state = await loadCourtsState(tx, owner.id, true)
      const match = state.matches.find((m) => m.id === matchId)
      if (!match) return notFound
      const check = checkCall({ match, courtCount: tournament.courtCount, ...state, requestedCourt: body.courtNumber })
      if (!check.ok) return { status: check.status, body: { error: check.error, code: check.code } }

      await tx.update(matches).set({ courtNumber: check.courtNumber, updatedAt: new Date() }).where(eq(matches.id, matchId))
      return { status: 200, body: { matchId, courtNumber: check.courtNumber } }
    })
    return reply.status(outcome.status).send(outcome.body)
  })
}
