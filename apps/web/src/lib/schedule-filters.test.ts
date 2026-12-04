import { describe, expect, it } from 'vitest'
import { EMPTY_FILTERS, filterSchedule, filtersFromParams, filtersToParams, findConflicts, sanitizeFilters, type ScheduleMatch } from './schedule-filters'

const at = (h: number, m = 0) => new Date(2026, 5, 10, h, m).toISOString()
const mk = (id: string, over: Partial<ScheduleMatch> = {}): ScheduleMatch => ({
  id, status: 'pending', scheduledAt: at(9), courtNumber: 1, categoryId: 'c1', discipline: 'MS',
  athletes: [{ id: `a-${id}`, name: 'Fulano' }], ...over,
})
const f = (over: Partial<typeof EMPTY_FILTERS>) => ({ ...EMPTY_FILTERS, ...over })
const ids = (l: ScheduleMatch[]) => l.map((m) => m.id)

describe('filterSchedule', () => {
  const list = [
    mk('1', { athletes: [{ id: 'j', name: 'João Silva' }, { id: 'p', name: 'Maria' }] }),
    mk('2', { categoryId: 'c2', discipline: 'WS', status: 'completed', scheduledAt: at(14), courtNumber: 2 }),
    mk('3', { scheduledAt: null, courtNumber: null }),
  ]
  it('busca sem acento e sem caixa, inclusive parceiro', () => {
    expect(ids(filterSchedule(list, f({ q: 'joao' })))).toEqual(['1'])
    expect(ids(filterSchedule(list, f({ q: 'MARIA' })))).toEqual(['1'])
  })
  it('categoria, disciplina, situação e quadra', () => {
    expect(ids(filterSchedule(list, f({ categories: ['c2'] })))).toEqual(['2'])
    expect(ids(filterSchedule(list, f({ disciplines: ['WS', 'XD'] })))).toEqual(['2'])
    expect(ids(filterSchedule(list, f({ status: 'completed' })))).toEqual(['2'])
    expect(ids(filterSchedule(list, f({ court: '2' })))).toEqual(['2'])
  })
  it('dia e faixa de horário excluem partidas sem horário', () => {
    expect(ids(filterSchedule(list, f({ day: '2026-06-10' })))).toEqual(['1', '2'])
    expect(ids(filterSchedule(list, f({ from: '12:00' })))).toEqual(['2'])
    expect(ids(filterSchedule(list, f({ to: '09:00' })))).toEqual(['1'])
  })
  it('sem horário e próximas 2 h', () => {
    expect(ids(filterSchedule(list, f({ noTime: true })))).toEqual(['3'])
    expect(ids(filterSchedule(list, f({ next2h: true }), new Date(2026, 5, 10, 8, 0)))).toEqual(['1'])
    expect(ids(filterSchedule(list, f({ next2h: true }), new Date(2026, 5, 10, 10, 0)))).toEqual(['1'])
  })
  it('próximas 2 h: exclui encerradas e inclui atrasadas, mas não as além de 2 h', () => {
    const l = [mk('late', { scheduledAt: at(9), status: 'in_progress' }), mk('done', { scheduledAt: at(9, 30), status: 'completed' }), mk('far', { scheduledAt: at(13) })]
    expect(ids(filterSchedule(l, f({ next2h: true }), new Date(2026, 5, 10, 10, 0)))).toEqual(['late'])
  })
})

describe('findConflicts', () => {
  const x = { id: 'x', name: 'X' }
  it('marca as duas partidas a menos de 30 min', () => {
    const l = [mk('a', { athletes: [x], scheduledAt: at(9) }), mk('b', { athletes: [x], scheduledAt: at(9, 20) }), mk('c', { athletes: [x], scheduledAt: at(10) })]
    expect([...findConflicts(l)].sort()).toEqual(['a', 'b'])
  })
  it('ignora encerradas e sem horário', () => {
    const l = [mk('a', { athletes: [x] }), mk('b', { athletes: [x], status: 'completed' }), mk('c', { athletes: [x], scheduledAt: null })]
    expect(findConflicts(l).size).toBe(0)
  })
  it('filtro "conflitos" usa a lista completa', () => {
    const l = [mk('a', { athletes: [x] }), mk('b', { athletes: [x], scheduledAt: at(9, 10) }), mk('c')]
    expect(ids(filterSchedule(l, f({ conflicts: true })))).toEqual(['a', 'b'])
  })
})

describe('URL', () => {
  it('ida e volta, preservando outras chaves', () => {
    const filters = f({ q: 'ana', categories: ['c1', 'c2'], status: 'pending', from: '08:00', conflicts: true })
    const p = filtersToParams(filters, new URLSearchParams('aba=agenda&q=velho'))
    expect(p.get('aba')).toBe('agenda')
    expect(filtersFromParams(p)).toEqual(filters)
    expect(filtersToParams(EMPTY_FILTERS, p).toString()).toBe('aba=agenda')
  })
  it('público ignora conf', () => {
    const p = new URLSearchParams('conf=1')
    expect(filtersFromParams(p).conflicts).toBe(true)
    expect(filtersFromParams(p, { readonly: true }).conflicts).toBe(false)
  })
  it('sanitizeFilters descarta dia, quadra e categoria inexistentes', () => {
    const out = sanitizeFilters(f({ day: '2026-01-01', court: '9', categories: ['c1', 'zz'] }), { days: ['2026-06-10'], courts: [1], categoryIds: ['c1'] })
    expect(out).toEqual(f({ categories: ['c1'] }))
  })
})
