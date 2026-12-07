import type { FastifyInstance } from 'fastify'
import { autoScheduleBodySchema, clearScheduleBodySchema, utcOffsetMinutesFromIso } from '@birdie-atlas/validators'
import { db } from '../db/index.js'
import { resolveDayWindowMinutes } from '../domain/schedule.js'
import { clearSchedule, runAutoSchedule } from '../services/schedule.js'

export async function scheduleRoutes(app: FastifyInstance) {
  // Autorização é do guard global: é um POST, então exige modo admin também na pré-visualização.
  app.post('/tournaments/:id/schedule/auto', async (request, reply) => {
    const { id } = request.params as { id: string }
    const body = autoScheduleBodySchema.parse(request.body ?? {})

    const window = resolveDayWindowMinutes({
      startAt: new Date(body.startAt),
      utcOffsetMinutes: utcOffsetMinutesFromIso(body.startAt),
      dayStartsAt: body.dayStartsAt,
      dayEndsAt: body.dayEndsAt,
    })
    if (window && window.endMin - window.startMin < body.matchMinutes) {
      return reply.status(422).send({
        error: 'A janela diária precisa ser maior que a duração da partida (o início do dia padrão é a hora de início da agenda).',
        code: 'INVALID_DAY_WINDOW',
      })
    }

    // Aplicar lê, planeja e grava na mesma transação, com o torneio travado: a agenda proposta
    // sai do mesmo estado que é gravado, e uma mudança de status concorrente espera ou é recusada.
    const outcome = body.dryRun || body.listOnly
      ? await runAutoSchedule(db, id, body, { lock: false })
      : await db.transaction((tx) => runAutoSchedule(tx, id, body, { lock: true }))

    if (!outcome.ok) return reply.status(outcome.status).send({ error: outcome.error, code: outcome.code })
    return outcome.payload
  })

  // Remove horário e quadra de várias partidas de uma vez (seleção ou filtro da agenda). Só pendentes:
  // ao vivo e encerradas ficam como estão e voltam em `skipped`. Escrita: o guard global exige admin.
  app.post('/tournaments/:id/schedule/clear', async (request, reply) => {
    const { id } = request.params as { id: string }
    const body = clearScheduleBodySchema.parse(request.body)
    const outcome = await db.transaction((tx) => clearSchedule(tx, id, body.matchIds))
    if (!outcome.ok) return reply.status(outcome.status).send({ error: outcome.error, code: outcome.code })
    return outcome.payload
  })
}
