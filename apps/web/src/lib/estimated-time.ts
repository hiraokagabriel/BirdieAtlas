// Horário de partida com adversário ainda indefinido: é previsão da agenda, não horário confirmado.
// Sem imports para ser testável sem o alias "@/".

export function isEstimatedTime(m: { kind: string; opponentKnown: boolean; scheduledAt: string | null }): boolean {
  return m.scheduledAt !== null && m.kind !== 'bye' && m.kind !== 'rest' && !m.opponentKnown
}
