'use client'

import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, Loader2, Wand2 } from 'lucide-react'
import { CalendarCheck } from '@/components/icons/ba'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { apiFetch } from '@/lib/api'
import { DISCIPLINE_PILL } from '@/lib/discipline'
import type { CourtsResponse } from '@/lib/courts'
import {
  buildAutoScheduleRequest,
  groupAssignmentsByDay,
  validateAutoScheduleForm,
  type AutoScheduleAssignment,
  type AutoScheduleForm,
  type AutoScheduleFormErrors,
  type AutoScheduleRequest,
  type AutoScheduleResponse,
} from '@/lib/auto-schedule'

type Props = {
  tournamentId: string
  /** "YYYY-MM-DD": dia sugerido para o início da agenda. */
  defaultStartDate?: string
  open: boolean
  onClose: () => void
  /** Rótulos das rodadas de cada categoria, na ordem de jogo (posição 0 = rodada 1). Alimenta o modo avançado. */
  roundsByCategory?: Record<string, string[]>
}

const ROUND_OPTIONS = [
  { round: 1, label: 'Final e 3º lugar' },
  { round: 2, label: 'Semifinais' },
  { round: 3, label: 'Quartas de final' },
  { round: 4, label: 'Oitavas de final' },
]

function initialForm(defaultStartDate?: string): AutoScheduleForm {
  const day = defaultStartDate && /^\d{4}-\d{2}-\d{2}$/.test(defaultStartDate) ? defaultStartDate : null
  const today = new Date()
  const fallback = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  return { courts: '2', startAt: `${day ?? fallback}T09:00`, matchMinutes: '40', restMinutes: '15', dayStartsAt: '', dayEndsAt: '', reschedule: false, estimate: false, groupsMinutes: '', knockoutMinutes: '', semifinalMinutes: '', finalMinutes: '', breakStart: '', breakEnd: '', phase: 'all', categoryIds: [], advanced: false, roundStarts: {}, listOnly: false, rounds: [], singleDay: false }
}

function matchLabel(a: { participant1: string | null; participant2: string | null }): string {
  return `${a.participant1 ?? 'A definir'} x ${a.participant2 ?? 'A definir'}`
}

function PreviewCell({ assignment }: { assignment: AutoScheduleAssignment | undefined }) {
  if (!assignment) return <span className="text-muted-foreground" aria-label="Quadra livre">—</span>
  const pill = DISCIPLINE_PILL[assignment.discipline] ?? 'bg-muted text-muted-foreground'
  return (
    <div className="space-y-1 min-w-40">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className={`inline-block rounded-sm border px-2 py-0.5 text-xs font-semibold ${pill}`}>{assignment.categoryName}</span>
        <span className="text-xs text-muted-foreground">{assignment.roundLabel}</span>
      </div>
      <p className="text-sm whitespace-normal">{matchLabel(assignment)}</p>
    </div>
  )
}

export function AutoScheduleDialog({ tournamentId, defaultStartDate, open, onClose, roundsByCategory = {} }: Props) {
  const queryClient = useQueryClient()
  const [form, setForm] = useState<AutoScheduleForm>(() => initialForm(defaultStartDate))
  const [errors, setErrors] = useState<AutoScheduleFormErrors>({})
  const [preview, setPreview] = useState<AutoScheduleResponse | null>(null)
  const [previewRequest, setPreviewRequest] = useState<AutoScheduleRequest | null>(null)
  const [applied, setApplied] = useState<AutoScheduleResponse | null>(null)

  const path = `/tournaments/${tournamentId}/schedule/auto`

  // Quadras do torneio, quando configuradas, viram o valor inicial de "Quadras" (até o usuário editar).
  const courtsQuery = useQuery({
    queryKey: ['courts', tournamentId],
    queryFn: () => apiFetch<CourtsResponse>(`/tournaments/${tournamentId}/courts`),
  })
  const categoriesQuery = useQuery({
    queryKey: ['categories', tournamentId],
    queryFn: () => apiFetch<{ id: string; name: string }[]>(`/tournaments/${tournamentId}/categories`),
  })
  const categories = categoriesQuery.data ?? []
  const courtCount = courtsQuery.data?.courtCount ?? null
  const [courtsEdited, setCourtsEdited] = useState(false)
  if (courtCount !== null && !courtsEdited && form.courts !== String(courtCount)) {
    setForm((prev) => ({ ...prev, courts: String(courtCount) }))
  }

  const previewMutation = useMutation({
    mutationFn: (request: AutoScheduleRequest) => apiFetch<AutoScheduleResponse>(path, { method: 'POST', json: request }),
    onSuccess: (data, request) => {
      setPreview(data)
      setPreviewRequest(request)
    },
  })

  const applyMutation = useMutation({
    // Aplica exatamente o que foi pré-visualizado, só trocando dryRun.
    mutationFn: (request: AutoScheduleRequest) => apiFetch<AutoScheduleResponse>(path, { method: 'POST', json: { ...request, dryRun: false } }),
    onSuccess: (data) => {
      setApplied(data)
      queryClient.invalidateQueries({ queryKey: ['schedule-all', tournamentId] })
      queryClient.invalidateQueries({ queryKey: ['matches'] })
    },
  })

  const days = useMemo(() => (preview ? groupAssignmentsByDay(preview.assignments) : []), [preview])
  const busy = previewMutation.isPending || applyMutation.isPending
  const error = applyMutation.error ?? previewMutation.error

  function update<K extends keyof AutoScheduleForm>(key: K, value: AutoScheduleForm[K]) {
    if (key === 'courts') setCourtsEdited(true)
    setForm((prev) => ({ ...prev, [key]: value }))
    setErrors((prev) => ({ ...prev, [key]: undefined }))
    // Mudou um parâmetro: a pré-visualização antiga não vale mais.
    setPreview(null)
    setPreviewRequest(null)
    previewMutation.reset()
    applyMutation.reset()
  }

  function handlePreview() {
    const found = validateAutoScheduleForm(form)
    setErrors(found)
    if (Object.keys(found).length > 0) return
    applyMutation.reset()
    previewMutation.mutate(buildAutoScheduleRequest(form, true))
  }

  function handleApply() {
    if (previewRequest) applyMutation.mutate(previewRequest)
  }

  function handleClose() {
    if (busy) return
    onClose()
    setCourtsEdited(false)
    // Volta ao início para a próxima abertura.
    setApplied(null)
    setPreview(null)
    setPreviewRequest(null)
    previewMutation.reset()
    applyMutation.reset()
  }

  const fieldProps = (field: keyof AutoScheduleFormErrors) => ({
    'aria-invalid': errors[field] ? true : undefined,
    'aria-describedby': errors[field] ? `auto-schedule-${field}-error` : undefined,
    disabled: busy || applied !== null,
  })
  const fieldError = (field: keyof AutoScheduleFormErrors) =>
    errors[field] ? (
      <p id={`auto-schedule-${field}-error`} className="text-xs text-destructive">{errors[field]}</p>
    ) : null

  const listing = preview?.untimed !== undefined
  const canApply = preview !== null && !listing && preview.assignments.length > 0 && applied === null

  return (
    <Dialog open={open} onOpenChange={(value) => !value && handleClose()}>
      <DialogContent className="sm:max-w-4xl max-h-[90vh] overflow-y-auto overflow-x-hidden [&>*]:min-w-0">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Wand2 className="w-4 h-4" aria-hidden="true" />
            Gerar agenda automática
          </DialogTitle>
          <DialogDescription>
            Estima o horário das partidas respeitando a ordem da chave e o descanso dos atletas. As quadras da prévia são só uma estimativa de horário: a quadra de cada partida é definida na hora de chamá-la, pela mesa ou pelo painel de quadras.
          </DialogDescription>
        </DialogHeader>

        <form
          className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
          onSubmit={(event) => {
            event.preventDefault()
            handlePreview()
          }}
          noValidate
        >
          <div className="space-y-1.5">
            <Label htmlFor="auto-schedule-courts">Quadras</Label>
            <Input
              id="auto-schedule-courts"
              type="number"
              inputMode="numeric"
              min={1}
              max={32}
              value={form.courts}
              onChange={(e) => update('courts', e.target.value)}
              {...fieldProps('courts')}
            />
            {fieldError('courts')}
          </div>
          <div className="space-y-1.5 lg:col-span-1">
            <Label htmlFor="auto-schedule-start">Início</Label>
            <Input
              id="auto-schedule-start"
              type="datetime-local"
              value={form.startAt}
              onChange={(e) => update('startAt', e.target.value)}
              {...fieldProps('startAt')}
            />
            {fieldError('startAt')}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="auto-schedule-duration">Duração da partida (min, opcional)</Label>
            <Input
              id="auto-schedule-duration"
              type="number"
              inputMode="numeric"
              min={5}
              max={240}
              value={form.matchMinutes}
              onChange={(e) => update('matchMinutes', e.target.value)}
              {...fieldProps('matchMinutes')}
            />
            {fieldError('matchMinutes')}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="auto-schedule-rest">Descanso entre partidas (min)</Label>
            <Input
              id="auto-schedule-rest"
              type="number"
              inputMode="numeric"
              min={0}
              max={240}
              value={form.restMinutes}
              onChange={(e) => update('restMinutes', e.target.value)}
              {...fieldProps('restMinutes')}
            />
            {fieldError('restMinutes')}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="auto-schedule-day-start">Início do dia (opcional)</Label>
            <Input
              id="auto-schedule-day-start"
              type="time"
              value={form.dayStartsAt}
              onChange={(e) => update('dayStartsAt', e.target.value)}
              {...fieldProps('dayStartsAt')}
            />
            {fieldError('dayStartsAt')}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="auto-schedule-day-end">Fim do dia (opcional)</Label>
            <Input
              id="auto-schedule-day-end"
              type="time"
              value={form.dayEndsAt}
              onChange={(e) => update('dayEndsAt', e.target.value)}
              {...fieldProps('dayEndsAt')}
            />
            {fieldError('dayEndsAt')}
          </div>
          <div className="sm:col-span-2 lg:col-span-4 flex items-center gap-2">
            <input
              id="auto-schedule-estimate"
              type="checkbox"
              className="size-4 rounded accent-primary"
              checked={form.estimate}
              onChange={(e) => update('estimate', e.target.checked)}
              disabled={busy || applied !== null}
            />
            <Label htmlFor="auto-schedule-estimate" className="font-normal">
              Estimar pela pontuação onde a fase não tem duração própria (ignora a duração da partida)
            </Label>
          </div>
          <p className="sm:col-span-2 lg:col-span-4 text-sm font-medium">Duração por fase (min). A duração por fase vale sempre acima da duração da partida; vazio usa a duração da partida.</p>
          <div className="space-y-1.5">
            <Label htmlFor="auto-schedule-groups-minutes">Grupos</Label>
            <Input id="auto-schedule-groups-minutes" type="number" inputMode="numeric" min={5} max={240} placeholder={form.matchMinutes || '40'} value={form.groupsMinutes} onChange={(e) => update('groupsMinutes', e.target.value)} {...fieldProps('groupsMinutes')} />
            {fieldError('groupsMinutes')}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="auto-schedule-knockout-minutes">Eliminatória (oitavas, quartas...)</Label>
            <Input id="auto-schedule-knockout-minutes" type="number" inputMode="numeric" min={5} max={240} placeholder={form.matchMinutes || '40'} value={form.knockoutMinutes} onChange={(e) => update('knockoutMinutes', e.target.value)} {...fieldProps('knockoutMinutes')} />
            {fieldError('knockoutMinutes')}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="auto-schedule-semifinal-minutes">Semifinal</Label>
            <Input id="auto-schedule-semifinal-minutes" type="number" inputMode="numeric" min={5} max={240} placeholder={form.matchMinutes || '40'} value={form.semifinalMinutes} onChange={(e) => update('semifinalMinutes', e.target.value)} {...fieldProps('semifinalMinutes')} />
            {fieldError('semifinalMinutes')}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="auto-schedule-final-minutes">Final e 3º lugar</Label>
            <Input id="auto-schedule-final-minutes" type="number" inputMode="numeric" min={5} max={240} placeholder={form.matchMinutes || '40'} value={form.finalMinutes} onChange={(e) => update('finalMinutes', e.target.value)} {...fieldProps('finalMinutes')} />
            {fieldError('finalMinutes')}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="auto-schedule-break-start">Pausa, início (opcional)</Label>
            <Input id="auto-schedule-break-start" type="time" value={form.breakStart} onChange={(e) => update('breakStart', e.target.value)} {...fieldProps('breakStart')} />
            {fieldError('breakStart')}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="auto-schedule-break-end">Pausa, fim</Label>
            <Input id="auto-schedule-break-end" type="time" value={form.breakEnd} onChange={(e) => update('breakEnd', e.target.value)} {...fieldProps('breakEnd')} />
            {fieldError('breakEnd')}
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="auto-schedule-phase">Agendar</Label>
            <select
              id="auto-schedule-phase"
              className="h-(--control-h) w-full rounded-md border border-field-border bg-background px-3 text-sm"
              value={form.phase}
              onChange={(e) => update('phase', e.target.value as AutoScheduleForm['phase'])}
              disabled={busy || applied !== null}
            >
              <option value="all">Todas as fases</option>
              <option value="groups">Só a fase de grupos</option>
              <option value="knockout">Só a eliminatória (e chaves simples)</option>
            </select>
          </div>
          <fieldset className="sm:col-span-2 lg:col-span-4" disabled={busy || applied !== null}>
            <legend className="mb-1 text-sm font-medium">Rodadas da eliminatória <span className="font-normal text-muted-foreground">(nenhuma marcada = todas)</span></legend>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {ROUND_OPTIONS.map((r) => (
                <label key={r.round} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="size-4 rounded accent-primary"
                    checked={form.rounds.includes(r.round)}
                    onChange={(e) => update('rounds', e.target.checked ? [...form.rounds, r.round] : form.rounds.filter((n) => n !== r.round))}
                  />
                  {r.label}
                </label>
              ))}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">Com rodadas marcadas, só elas são agendadas (a fase de grupos fica de fora).</p>
            <label className="mt-2 flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-4 rounded accent-primary"
                checked={form.singleDay}
                onChange={(e) => update('singleDay', e.target.checked)}
              />
              Só neste dia: o que não couber no dia de início fica sem horário
            </label>
          </fieldset>
          {categories.length > 1 && (
            <fieldset className="sm:col-span-2 lg:col-span-4" disabled={busy || applied !== null}>
              <legend className="mb-1 text-sm font-medium">Categorias <span className="font-normal text-muted-foreground">(nenhuma marcada = todas)</span></legend>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {categories.map((c) => (
                  <label key={c.id} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="size-4 rounded accent-primary"
                      checked={form.categoryIds.includes(c.id)}
                      onChange={(e) => update('categoryIds', e.target.checked ? [...form.categoryIds, c.id] : form.categoryIds.filter((id) => id !== c.id))}
                    />
                    {c.name}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <div className="sm:col-span-2 lg:col-span-4 flex items-center gap-2">
            <input
              id="auto-schedule-reschedule"
              type="checkbox"
              className="size-4 rounded accent-primary"
              checked={form.reschedule}
              onChange={(e) => update('reschedule', e.target.checked)}
              disabled={busy || applied !== null}
            />
            <Label htmlFor="auto-schedule-reschedule" className="font-normal">
              Reagendar partidas já agendadas (as em andamento e as encerradas nunca mudam)
            </Label>
          </div>
          <div className="sm:col-span-2 lg:col-span-4 flex items-center gap-2">
            <input
              id="auto-schedule-list-only"
              type="checkbox"
              className="size-4 rounded accent-primary"
              checked={form.listOnly}
              onChange={(e) => update('listOnly', e.target.checked)}
              disabled={busy || applied !== null}
            />
            <Label htmlFor="auto-schedule-list-only" className="font-normal">
              Só listar as partidas, sem horário, para montar à mão (apenas categorias sem horário marcado; nada é gravado)
            </Label>
          </div>
          <div className="sm:col-span-2 lg:col-span-4 space-y-3 rounded-lg border border-border p-3">
            <div className="flex items-center gap-2">
              <input
                id="auto-schedule-advanced"
                type="checkbox"
                className="size-4 rounded accent-primary"
                checked={form.advanced}
                onChange={(e) => update('advanced', e.target.checked)}
                disabled={busy || applied !== null}
              />
              <Label htmlFor="auto-schedule-advanced" className="font-normal">
                Modo avançado: definir o início de cada rodada, por categoria
              </Label>
            </div>
            {form.advanced && (
              <div id="auto-schedule-advanced-panel" className="space-y-3">
                <p className="text-xs text-muted-foreground">
                  A rodada começa no horário informado, no dia do início da agenda. Deixe em branco para seguir a ordem normal. O horário é um mínimo: a partida pode sair depois se faltar quadra, descanso ou o fim da rodada anterior.
                </p>
                {categories
                  .filter((c) => form.categoryIds.length === 0 || form.categoryIds.includes(c.id))
                  .map((c) => {
                    const labels = roundsByCategory[c.id] ?? []
                    return (
                      <fieldset key={c.id} className="min-w-0" disabled={busy || applied !== null}>
                        <legend className="mb-1 text-sm font-medium">{c.name}</legend>
                        {labels.length === 0 ? (
                          <p className="text-xs text-muted-foreground">Sem chave gerada.</p>
                        ) : (
                          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                            {labels.map((label, i) => (
                              <div key={i} className="space-y-1">
                                <Label htmlFor={`round-start-${c.id}-${i}`} className="text-xs font-normal">Rodada {i + 1} · {label}</Label>
                                <Input
                                  id={`round-start-${c.id}-${i}`}
                                  type="time"
                                  value={form.roundStarts[c.id]?.[i] ?? ''}
                                  onChange={(e) => {
                                    const times = Array.from({ length: labels.length }, (_, k) => form.roundStarts[c.id]?.[k] ?? '')
                                    times[i] = e.target.value
                                    update('roundStarts', { ...form.roundStarts, [c.id]: times })
                                  }}
                                />
                              </div>
                            ))}
                          </div>
                        )}
                      </fieldset>
                    )
                  })}
              </div>
            )}
          </div>
          <button type="submit" className="sr-only" tabIndex={-1} aria-hidden="true" />
        </form>

        <div aria-live="polite" className="space-y-4">
          {previewMutation.isPending && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              Calculando a proposta...
            </p>
          )}

          {error && (
            <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {error.message}
            </p>
          )}

          {applied && (
            <p role="status" className="flex items-center gap-2 rounded-lg border border-success/30 bg-success/10 px-3 py-2 text-sm text-success">
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              Agenda aplicada: {applied.summary.planned} {applied.summary.planned === 1 ? 'partida agendada' : 'partidas agendadas'}.
            </p>
          )}

          {preview && (
            <div className="space-y-4">
              {preview.untimed ? (
                <p className="text-sm font-medium">
                  {preview.untimed.length} {preview.untimed.length === 1 ? 'partida sem horário' : 'partidas sem horário'}, na ordem de jogo
                </p>
              ) : (
                <p className="text-sm font-medium">
                  {preview.summary.planned} {preview.summary.planned === 1 ? 'partida planejada' : 'partidas planejadas'}
                  {days.length > 0 && <> em {days.length} {days.length === 1 ? 'dia' : 'dias'}</>}
                  {preview.summary.unscheduled > 0 && <>, {preview.summary.unscheduled} sem horário</>}
                </p>
              )}

              {preview.warnings.length > 0 && (
                <ul className="space-y-1 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning">
                  {preview.warnings.map((warning) => (
                    <li key={warning} className="flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                      <span>{warning}</span>
                    </li>
                  ))}
                </ul>
              )}

              {preview.untimed && (
                preview.untimed.length === 0 ? (
                  <div className="rounded-xl border border-border p-8 text-center text-muted-foreground">
                    <CalendarCheck className="w-8 h-8 mx-auto mb-3 opacity-30" aria-hidden="true" />
                    <p className="font-medium">Nenhuma partida para listar</p>
                    <p className="text-sm">Só entram categorias sem nenhum horário marcado.</p>
                  </div>
                ) : (
                  <ol className="divide-y divide-border rounded-xl border border-border">
                    {preview.untimed.map((item) => (
                      <li key={item.matchId} className="px-4 py-3 text-sm">
                        <p className="font-medium">{item.categoryName} · {item.roundLabel}</p>
                        <p className="text-muted-foreground">{matchLabel(item)}</p>
                      </li>
                    ))}
                  </ol>
                )
              )}

              {!preview.untimed && preview.assignments.length === 0 && preview.unscheduled.length === 0 && (
                <div className="rounded-xl border border-border p-8 text-center text-muted-foreground">
                  <CalendarCheck className="w-8 h-8 mx-auto mb-3 opacity-30" aria-hidden="true" />
                  <p className="font-medium">Nenhuma partida para agendar</p>
                  <p className="text-sm">
                    Todas as partidas pendentes já têm horário estimado. Marque «Reagendar» para refazer a agenda.
                  </p>
                </div>
              )}

              {days.map((day) => (
                <section key={day.key} aria-labelledby={`auto-schedule-day-${day.key}`} className="space-y-2">
                  <h3 id={`auto-schedule-day-${day.key}`} className="px-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {day.label}
                  </h3>
                  <div className="overflow-x-auto rounded-xl border border-border">
                    <Table aria-labelledby={`auto-schedule-day-${day.key}`}>
                      <TableHeader>
                        <TableRow>
                          <TableHead scope="col" className="w-20">Horário</TableHead>
                          {day.courts.map((court) => (
                            <TableHead key={court} scope="col">Quadra {court}</TableHead>
                          ))}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {day.rows.map((row) => (
                          <TableRow key={row.time}>
                            <TableHead scope="row" className="text-sm text-foreground tabular-nums">{row.time}</TableHead>
                            {day.courts.map((court) => (
                              <TableCell key={court} className="align-top whitespace-normal">
                                <PreviewCell assignment={row.cells.get(court)} />
                              </TableCell>
                            ))}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </section>
              ))}

              {preview.unscheduled.length > 0 && (
                <section aria-labelledby="auto-schedule-unscheduled" className="space-y-2">
                  <h3 id="auto-schedule-unscheduled" className="px-1 text-xs font-semibold uppercase tracking-wider text-destructive">
                    Sem horário ({preview.unscheduled.length})
                  </h3>
                  <ul className="divide-y divide-border rounded-xl border border-border">
                    {preview.unscheduled.map((item) => (
                      <li key={item.matchId} className="px-4 py-3 text-sm">
                        <p className="font-medium">{item.categoryName} · {item.roundLabel} · {matchLabel(item)}</p>
                        <p className="text-muted-foreground">{item.reason}</p>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={handleClose} disabled={busy}>
            {applied ? 'Fechar' : 'Cancelar'}
          </Button>
          {applied === null && (
            <Button variant="secondary" onClick={handlePreview} disabled={busy}>
              {previewMutation.isPending ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" aria-hidden="true" />Calculando...</> : 'Pré-visualizar'}
            </Button>
          )}
          {applied === null && (
            <Button onClick={handleApply} disabled={busy || !canApply}>
              {applyMutation.isPending ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" aria-hidden="true" />Aplicando...</> : 'Aplicar agenda'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
