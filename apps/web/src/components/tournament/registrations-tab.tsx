'use client'

import { profilePath } from '@/lib/profile'
import { useProfileSlug } from '@/lib/use-profile-slug'
import { CategoryPicker } from '@/components/shared/category-picker'
import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import type { Paginated } from '@birdie-atlas/types'
import type { RegistrationResponse, RegistrationStatus, TournamentStatus } from '@birdie-atlas/validators'
import { apiFetch } from '@/lib/api'
import { ATHLETE_SEARCH_LIMIT, athleteOptionLabel, useAthleteSearch, type AthleteOption } from '@/hooks/use-athlete-search'
import { AlertTriangle, UserPlus, Trash2, Check, X, RotateCcw, Pencil, UserCheck } from 'lucide-react'
import { CalendarClock, Trophy } from '@/components/icons/ba'
import { ExportCsvButton } from '@/components/shared/export-csv-button'
import { ErrorNotice } from '@/components/public/notices'
import { EditRegistrationForm } from '@/components/tournament/edit-registration-form'
import { Field, FIELD_CONTROL_CLASS } from '@/components/ui/field'
import { GuestListForm } from '@/components/tournament/guest-list-form'
import { EditGuestDialog, type EditableGuest } from '@/components/tournament/edit-guest-dialog'
import { Button } from '@/components/ui/button'
import { ClipboardList } from 'lucide-react'

type Category = {
  id: string
  name: string
  discipline: string
}

type Registration = RegistrationResponse

type QualifierSlot = {
  registrationId: string; categoryId: string; sourceCategoryId: string; sourceCategoryName: string
  placement: number; label: string; state: 'open' | 'filled' | 'void'
  participantName: string | null; notes: string | null
}

const STATUS_BADGE: Record<RegistrationStatus, { label: string; className: string }> = {
  pending: { label: 'Pendente', className: 'bg-warning/10 text-warning' },
  approved: { label: 'Aprovada', className: 'bg-success/10 text-success' },
  rejected: { label: 'Recusada', className: 'bg-destructive/10 text-destructive' },
}

const isDoubles = (discipline: string) => ['MD', 'WD', 'XD'].includes(discipline)

// Retorna qual gênero é permitido para o slot 1 de cada disciplina
function allowedGender1(discipline: string): 'M' | 'F' | 'any' {
  if (discipline === 'MS' || discipline === 'MD') return 'M'
  if (discipline === 'WS' || discipline === 'WD') return 'F'
  return 'any' // XD
}

// Para o slot 2 do XD, o gênero deve ser oposto ao do slot 1
function allowedGender2(discipline: string, gender1: 'M' | 'F' | ''): 'M' | 'F' | 'any' {
  if (discipline === 'MD') return 'M'
  if (discipline === 'WD') return 'F'
  if (discipline === 'XD') {
    if (gender1 === 'M') return 'F'
    if (gender1 === 'F') return 'M'
    return 'any'
  }
  return 'any'
}

interface Props {
  tournamentId: string
  tournamentStatus: TournamentStatus
  categories: Category[]
  /** Amistoso: oferece "Colar lista" de jogadores avulsos (sem cadastro). */
  friendly?: boolean
  /** Endereço público do torneio, para "Ver partidas" do inscrito. */
  slug: string
  /** Reordena as classes da grade de categorias (todas as categorias na nova ordem). */
  onReorderCategories?: (orderedIds: string[]) => void
  reorderingCategories?: boolean
}

export function RegistrationsTab({ tournamentId, tournamentStatus, categories, friendly = false, slug, onReorderCategories, reorderingCategories }: Props) {
  const perfil = useProfileSlug()
  // Inscrição aprovada: cada nome (os dois da dupla) abre as partidas daquele atleta na página pública, em nova aba.
  const matchesLink = (status: string, athleteId: string | null | undefined, name: string) =>
    status === 'approved' && athleteId ? (
      <a
        href={profilePath(perfil, `/t/${slug}/jogador/${athleteId}`)}
        target="_blank"
        rel="noreferrer"
        className="inline-flex min-h-6 items-center rounded-sm text-foreground underline decoration-muted-foreground/50 underline-offset-4 hover:decoration-primary"
        aria-label={`${name}: ver partidas (abre em nova aba)`}
      >
        {name}
      </a>
    ) : (
      name
    )

  // Encerrado ou cancelado: a API recusa qualquer alteração, então a tela nem oferece
  const locked = tournamentStatus === 'completed' || tournamentStatus === 'cancelled'
  const queryClient = useQueryClient()
  const [selectedCategoryId, setActiveCategoryId] = useState<string>('')
  // As categorias chegam depois da primeira renderização: sem escolha explícita, usa a primeira
  const activeCategoryId = selectedCategoryId || categories[0]?.id || ''
  const [showForm, setShowForm] = useState(false)
  const [showGuests, setShowGuests] = useState(false)
  const [athlete1, setAthlete1] = useState<AthleteOption | null>(null)
  const [athlete2Id, setAthlete2Id] = useState('')
  const [editingGuest, setEditingGuest] = useState<EditableGuest | null>(null)
  const [search, setSearch] = useState('')
  const athleteId = athlete1?.id ?? ''
  const [seed, setSeed] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [rejectingId, setRejectingId] = useState<string | null>(null)
  const [rejectReason, setRejectReason] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)

  const activeCategory = categories.find((c) => c.id === activeCategoryId)
  const doubles = activeCategory ? isDoubles(activeCategory.discipline) : false
  const discipline = activeCategory?.discipline ?? ''

  // Chave própria: a lista pública usa ['registrations', categoryId] com outro formato de resposta
  const { data, isLoading, error: loadError } = useQuery<Paginated<Registration>>({
    queryKey: ['registrations', 'admin', tournamentId, activeCategoryId],
    queryFn: () => apiFetch(`/registrations/tournament/${tournamentId}?categoryId=${activeCategoryId}&pageSize=100`),
    enabled: !!activeCategoryId,
  })
  const registrations = data?.data ?? []

  // Vagas reservadas para colocados de outra categoria; sem vagas na categoria, o bloco some.
  const slotsQuery = useQuery<QualifierSlot[]>({
    queryKey: ['qualifier-slots', tournamentId],
    queryFn: () => apiFetch(`/tournaments/${tournamentId}/qualifier-slots`),
  })
  const categorySlots = (slotsQuery.data ?? []).filter((s) => s.categoryId === activeCategoryId)
  const approvedCount = registrations.filter((r) => r.status === 'approved').length
  const checkedInCount = registrations.filter((r) => r.status === 'approved' && r.checkedInAt !== null).length
  const total = data?.pagination.total ?? 0

  // Atletas que já ocupam uma vaga na categoria (recusadas liberam a vaga)
  const registeredAthleteIds = new Set(
    registrations
      .filter((r) => r.status !== 'rejected')
      .flatMap((r) => [r.athleteId, r.athlete2Id].filter(Boolean) as string[])
  )

  // Busca no servidor já filtrada pelo gênero permitido em cada slot
  const g1 = allowedGender1(discipline)
  const g2 = allowedGender2(discipline, athlete1?.gender ?? '')
  const slot1 = useAthleteSearch(search, g1 === 'any' ? undefined : g1, { includeGuests: true })
  const slot2 = useAthleteSearch(search, g2 === 'any' ? undefined : g2, { includeGuests: true })

  const athletesForSlot1 = slot1.athletes.filter((a) => !registeredAthleteIds.has(a.id))
  const athletesForSlot2 = slot2.athletes.filter(
    (a) => a.id !== athleteId && !registeredAthleteIds.has(a.id)
  )
  // O atleta escolhido continua no select mesmo se a busca mudar
  if (athlete1 && !athletesForSlot1.some((a) => a.id === athlete1.id)) athletesForSlot1.unshift(athlete1)
  const searchTruncated = slot1.total > ATHLETE_SEARCH_LIMIT || slot2.total > ATHLETE_SEARCH_LIMIT

  const addMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/tournaments/categories/${activeCategoryId}/register`, {
        method: 'POST',
        json: {
          athleteId,
          athlete2Id: doubles && athlete2Id ? athlete2Id : undefined,
          seed: seed ? Number(seed) : undefined,
        },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['registrations'] })
      setAthlete1(null)
      setAthlete2Id('')
      setSeed('')
      setError(null)
      setShowForm(false)
    },
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : 'Erro ao inscrever atleta'
      setError(msg)
    },
  })

  // Sem onError próprio: o erro da API (ex.: REGISTRATION_IN_DRAW) aparece no toast global
  const removeMutation = useMutation({
    mutationFn: (registrationId: string) =>
      apiFetch(`/tournaments/registrations/${registrationId}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['registrations'] }),
  })

  const approveMutation = useMutation({
    mutationFn: (registrationId: string) =>
      apiFetch(`/registrations/${registrationId}/approve`, { method: 'POST', json: {} }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['registrations'] }),
  })

  const statusMutation = useMutation({
    mutationFn: ({ id, status, notes }: { id: string; status: RegistrationStatus; notes?: string }) =>
      apiFetch(`/registrations/${id}`, { method: 'PATCH', json: { status, ...(notes !== undefined ? { notes } : {}) } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['registrations'] })
      setRejectingId(null)
      setRejectReason('')
    },
  })

  // Check-in: presença confirmada na mesa no dia do torneio (só inscrições aprovadas).
  const checkInMutation = useMutation({
    mutationFn: ({ id, present }: { id: string; present: boolean }) =>
      apiFetch(`/registrations/${id}/check-in`, { method: present ? 'POST' : 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['registrations'] }),
  })

  const busy = removeMutation.isPending || approveMutation.isPending || statusMutation.isPending || checkInMutation.isPending

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (!athleteId) { setError('Selecione o atleta'); return }
    if (doubles && !athlete2Id) { setError('Selecione o parceiro para esta disciplina'); return }
    addMutation.mutate()
  }

  // Limpa slot 2 quando muda o atleta 1 (evita par inválido em XD)
  function handleAthlete1Change(id: string) {
    setAthlete1(athletesForSlot1.find((a) => a.id === id) ?? null)
    setAthlete2Id('')
  }

  if (categories.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border p-16 text-center text-sm text-muted-foreground">
        Nenhuma categoria criada neste torneio ainda.
      </div>
    )
  }

  // Label de hint abaixo do select de atleta
  const genderHint: Record<string, string> = {
    MS: 'Apenas atletas masculinos',
    WS: 'Apenas atletas femininas',
    MD: 'Apenas atletas masculinos',
    WD: 'Apenas atletas femininas',
    XD: 'Um atleta masculino e uma feminina',
  }

  return (
    <div className="space-y-4">
      {/* Seletor de categoria */}
      <CategoryPicker
        categories={categories}
        value={activeCategoryId}
        onChange={(id) => { setActiveCategoryId(id); setShowForm(false); setShowGuests(false); setError(null); setAthlete1(null); setAthlete2Id('') }}
        extra={(cat) => activeCategoryId === cat.id && <span>({total})</span>}
        onReorder={onReorderCategories}
        reordering={reorderingCategories}
      />

      {slotsQuery.isLoading ? (
        <p role="status" className="text-xs text-muted-foreground">Carregando vagas de outra categoria...</p>
      ) : slotsQuery.isError && loadError ? null : slotsQuery.isError ? (
        <div className="space-y-2">
          <ErrorNotice>Não foi possível carregar as vagas de outra categoria: {slotsQuery.error.message}</ErrorNotice>
          <Button type="button" variant="outline" onClick={() => void slotsQuery.refetch()}>Tentar de novo</Button>
        </div>
      ) : categorySlots.length > 0 && (
        <section aria-labelledby="qualifier-slots-title" className="rounded-xl border border-border px-4 py-3 space-y-2">
          <h3 id="qualifier-slots-title" className="text-sm font-semibold">Vagas de outra categoria</h3>
          <ul className="space-y-1.5">
            {categorySlots.map((slot) => (
              <li key={slot.registrationId} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                <span className="font-medium">{slot.label}</span>
                {slot.state === 'open' && <span className="inline-flex h-5.5 items-center rounded-sm bg-muted px-2 text-xs text-muted-foreground">A definir</span>}
                {slot.state === 'filled' && <span className="inline-flex h-5.5 items-center rounded-sm bg-success/10 px-2 text-xs text-success">Preenchida: {slot.participantName}</span>}
                {slot.state === 'void' && <span className="inline-flex h-5.5 items-center rounded-sm bg-warning/10 px-2 text-xs text-warning">Virou bye: {slot.notes}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Tabela de inscritos */}
      <div className="rounded-xl border border-border overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border bg-muted/30 px-4 py-3">
          <p className="min-w-0 text-sm font-semibold">
            {activeCategory?.name} —{' '}
            <span className="text-muted-foreground font-normal">
              {isLoading ? '...' : `${total} ${total === 1 ? 'inscrição' : 'inscrições'}`}
            </span>
          </p>
          <div className="flex flex-wrap items-start gap-2">
          <ExportCsvButton path={`/tournaments/${tournamentId}/registrations/export.csv`} fallbackName="inscritos.csv" />
          {locked ? (
            <span className="self-center text-xs text-muted-foreground">Torneio encerrado: inscrições bloqueadas</span>
          ) : (
            <>
            {friendly && (
              <Button type="button" variant="outline" aria-expanded={showGuests} onClick={() => { setShowGuests((v) => !v); setShowForm(false) }}>
                <ClipboardList aria-hidden="true" />
                Colar lista
              </Button>
            )}
            <Button type="button" aria-expanded={showForm} onClick={() => { setShowForm((v) => !v); setShowGuests(false); setError(null) }}>
              <UserPlus aria-hidden="true" />
              Inscrever
            </Button>
            </>
          )}
          </div>
        </div>

        {showGuests && !locked && activeCategory && (
          <GuestListForm categoryId={activeCategory.id} discipline={activeCategory.discipline} onDone={() => setShowGuests(false)} />
        )}

        {/* Formulário inline */}
        {showForm && !locked && (
          <form onSubmit={handleSubmit} className="px-4 py-3 border-b border-border bg-muted/20 space-y-3">
            {discipline && (
              <p className="text-xs text-muted-foreground">
                <span className="font-medium">Regra de gênero:</span> {genderHint[discipline]}
              </p>
            )}
            <Field
              label="Buscar atleta"
              muted
              hint={searchTruncated ? `Mostrando os ${ATHLETE_SEARCH_LIMIT} primeiros resultados. Refine a busca para encontrar outros atletas.` : 'Com 3 letras ou mais, a busca também mostra os jogadores avulsos já inscritos em amistosos.'}
            >
              {(props) => (
                <input
                  {...props}
                  type="search"
                  placeholder="Nome do atleta"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className={FIELD_CONTROL_CLASS}
                />
              )}
            </Field>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Field
                label={doubles ? 'Atleta 1' : 'Atleta'}
                required
                muted
                error={error && !athleteId ? error : undefined}
                hint={athletesForSlot1.length === 0 ? 'Nenhum atleta disponível para esta categoria.' : undefined}
              >
                {(props) => (
                  <select
                    {...props}
                    value={athleteId}
                    onChange={(e) => handleAthlete1Change(e.target.value)}
                    className={FIELD_CONTROL_CLASS}
                  >
                    <option value="">Selecionar...</option>
                    {athletesForSlot1.map((a) => (
                      <option key={a.id} value={a.id}>{athleteOptionLabel(a)}</option>
                    ))}
                  </select>
                )}
              </Field>

              {doubles && (
                <Field label="Atleta 2" required muted error={error && athleteId && !athlete2Id ? error : undefined}>
                  {(props) => (
                    <select
                      {...props}
                      value={athlete2Id}
                      onChange={(e) => setAthlete2Id(e.target.value)}
                      disabled={discipline === 'XD' && !athleteId}
                      className={FIELD_CONTROL_CLASS}
                    >
                      <option value="">
                        {discipline === 'XD' && !athleteId ? 'Selecione o atleta 1 primeiro' : 'Selecionar...'}
                      </option>
                      {athletesForSlot2.map((a) => (
                        <option key={a.id} value={a.id}>{athleteOptionLabel(a)}</option>
                      ))}
                    </select>
                  )}
                </Field>
              )}

              <Field label="Cabeça de chave (opcional)" muted>
                {(props) => (
                  <input
                    {...props}
                    type="number" min={1} placeholder="ex: 1"
                    value={seed}
                    onChange={(e) => setSeed(e.target.value)}
                    className={FIELD_CONTROL_CLASS}
                  />
                )}
              </Field>
            </div>

            {error && athleteId && (doubles ? athlete2Id : true) && (
              <p role="alert" className="text-xs text-destructive font-medium">{error}</p>
            )}

            <div className="flex items-center gap-3">
              <button
                type="submit"
                disabled={addMutation.isPending}
                className="px-4 py-1.5 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 disabled:opacity-50 transition-colors"
              >
                {addMutation.isPending ? 'Inscrevendo...' : 'Confirmar inscrição'}
              </button>
              <button
                type="button"
                onClick={() => { setShowForm(false); setError(null) }}
                className="text-sm text-muted-foreground hover:text-foreground transition-colors"
              >
                Cancelar
              </button>
            </div>
          </form>
        )}

        {/* Lista */}
        {isLoading ? (
          <div role="status" className="p-8 text-center text-sm text-muted-foreground">Carregando...</div>
        ) : loadError && !data ? (
          <div className="p-4">
            <ErrorNotice>Não foi possível carregar as inscrições: {loadError.message}</ErrorNotice>
          </div>
        ) : registrations.length === 0 ? (
          <div className="p-10 text-center text-sm text-muted-foreground">
            Nenhum inscrito nesta categoria ainda.
          </div>
        ) : (
          <>
          {approvedCount > 0 && (
            <p className="border-b border-border px-4 py-2 text-xs text-muted-foreground">
              Presença confirmada: {checkedInCount} de {approvedCount} aprovadas
            </p>
          )}
          {checkInMutation.error && (
            <p role="alert" className="border-b border-border px-4 py-2 text-xs font-medium text-destructive">
              Não foi possível alterar a presença: {checkInMutation.error.message}
            </p>
          )}
          <div className="divide-y divide-border">
            {registrations.map((reg, index) => {
              const badge = STATUS_BADGE[reg.status]
              // Ícone sem texto no admin: alvo do tamanho de controle (36 px, docs/DESIGN.md).
              const iconBtn = 'inline-flex size-(--control-h) shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors disabled:opacity-50'
              return (
                <div key={reg.id} className="px-4 py-3 hover:bg-muted/20 transition-colors">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span className="w-6 text-center text-xs text-muted-foreground tabular-nums shrink-0">{index + 1}</span>

                    {reg.seed ? (
                      <span className="inline-flex items-center gap-1 w-8 shrink-0">
                        <Trophy className="w-3 h-3 text-warning" aria-hidden="true" />
                        <span className="text-xs font-semibold text-warning">
                          <span className="sr-only">Cabeça de chave </span>
                          {reg.seed}
                        </span>
                      </span>
                    ) : (
                      <span className="w-8 shrink-0" />
                    )}

                    <div className="min-w-40 flex-1">
                      <p className={`text-sm font-medium break-words ${reg.status === 'rejected' ? 'line-through text-muted-foreground' : ''}`}>
                        {matchesLink(reg.status, reg.athleteId, reg.athleteName ?? reg.athleteId)}
                        {reg.athleteClub && <span className="font-normal text-muted-foreground"> ({reg.athleteClub})</span>}
                        {reg.athlete2Name && (
                          <span className="text-muted-foreground"> / {matchesLink(reg.status, reg.athlete2Id, reg.athlete2Name)}{reg.athlete2Club && ` (${reg.athlete2Club})`}</span>
                        )}
                      </p>
                      {(reg.athleteGenderMismatch || reg.athlete2GenderMismatch) && (
                        <p className="mt-1 inline-flex items-center gap-1 rounded-sm bg-warning/10 px-2 py-0.5 text-xs font-medium text-warning">
                          <AlertTriangle className="size-3" aria-hidden="true" />
                          Gênero não confere com a categoria:{' '}
                          {[reg.athleteGenderMismatch && reg.athleteName, reg.athlete2GenderMismatch && reg.athlete2Name].filter(Boolean).join(' e ')}
                        </p>
                      )}
                      {friendly && (
                        <div className="mt-1 flex flex-wrap gap-x-3">
                          {([[reg.athleteId, reg.athleteName, reg.athleteGuest, reg.athleteGender], [reg.athlete2Id, reg.athlete2Name, reg.athlete2Guest, reg.athlete2Gender]] as const)
                            .filter(([id, name, guest]) => id && name && guest)
                            .map(([id, name, , gender]) => (
                              <button
                                key={id}
                                type="button"
                                onClick={() => setEditingGuest({ id: id!, name: name!, gender: gender! })}
                                aria-label={`Editar jogador: ${name}`}
                                className="inline-flex min-h-6 items-center gap-1 rounded-sm text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
                              >
                                <Pencil className="size-3" aria-hidden="true" />
                                Editar jogador
                              </button>
                            ))}
                        </div>
                      )}
                    </div>

                    <span className={`text-xs px-2 py-0.5 rounded-sm shrink-0 ${badge.className}`}>{badge.label}</span>

                    {reg.status === 'approved' && reg.athleteId && (
                      // Página pública das partidas (a dupla tem as mesmas partidas nas páginas dos dois).
                      <a
                        href={profilePath(perfil, `/t/${slug}/jogador/${reg.athleteId}`)}
                        target="_blank"
                        rel="noreferrer"
                        className={`${iconBtn} hover:bg-muted hover:text-foreground`}
                        title="Ver partidas"
                        aria-label={`Ver partidas de ${reg.athleteName ?? reg.athleteId}${reg.athlete2Name ? ` / ${reg.athlete2Name}` : ''} (abre em nova aba)`}
                      >
                        <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />
                      </a>
                    )}

                    {reg.status === 'approved' && (locked ? (
                      reg.checkedInAt && <span className="text-xs px-2 py-0.5 rounded-sm shrink-0 bg-success/10 text-success">Presente</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => checkInMutation.mutate({ id: reg.id, present: !reg.checkedInAt })}
                        disabled={busy}
                        aria-pressed={reg.checkedInAt !== null}
                        aria-label={`Presente: ${reg.athleteName ?? reg.athleteId}${reg.athlete2Name ? ` / ${reg.athlete2Name}` : ''}`}
                        title={reg.checkedInAt ? 'Presença confirmada. Clique para desfazer.' : 'Confirmar presença na mesa'}
                        className={`inline-flex min-h-(--control-h) shrink-0 items-center gap-1 rounded-md border px-2.5 text-xs font-medium transition-colors disabled:opacity-50 ${reg.checkedInAt ? 'border-success bg-success/10 text-success' : 'border-border text-muted-foreground hover:text-foreground'}`}
                      >
                        <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                        Presente
                      </button>
                    ))}

                    {!locked && (
                      <div className="flex items-center gap-1 shrink-0">
                        {reg.status === 'pending' && (
                          <button
                            onClick={() => approveMutation.mutate(reg.id)}
                            disabled={busy}
                            className={`${iconBtn} hover:bg-success/10 hover:text-success`}
                            title="Aprovar inscrição"
                            aria-label={`Aprovar inscrição de ${reg.athleteName ?? reg.athleteId}`}
                          >
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                        {reg.status !== 'rejected' && (
                          <button
                            onClick={() => { setRejectingId(reg.id); setRejectReason('') }}
                            disabled={busy}
                            className={`${iconBtn} hover:bg-destructive/10 hover:text-destructive`}
                            title="Recusar inscrição"
                            aria-label={`Recusar inscrição de ${reg.athleteName ?? reg.athleteId}`}
                          >
                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                        {reg.status === 'rejected' && (
                          <button
                            onClick={() => statusMutation.mutate({ id: reg.id, status: 'pending' })}
                            disabled={busy}
                            className={`${iconBtn} hover:bg-muted hover:text-foreground`}
                            title="Reabrir como pendente"
                            aria-label={`Reabrir inscrição de ${reg.athleteName ?? reg.athleteId}`}
                          >
                            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                        <button
                          onClick={() => setEditingId(editingId === reg.id ? null : reg.id)}
                          disabled={busy}
                          aria-expanded={editingId === reg.id}
                          className={`${iconBtn} hover:bg-muted hover:text-foreground`}
                          title="Editar inscrição"
                          aria-label={`Editar inscrição de ${reg.athleteName ?? reg.athleteId}`}
                        >
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          onClick={() => removeMutation.mutate(reg.id)}
                          disabled={busy}
                          className={`${iconBtn} hover:bg-destructive/10 hover:text-destructive`}
                          title="Remover inscrição"
                          aria-label={`Remover inscrição de ${reg.athleteName ?? reg.athleteId}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </div>

                  {reg.status === 'rejected' && reg.notes && (
                    <p className="mt-1 ml-[3.5rem] text-xs text-muted-foreground">Motivo: {reg.notes}</p>
                  )}

                  {editingId === reg.id && !locked && (
                    <EditRegistrationForm registration={reg} categories={categories} tournamentId={tournamentId} onClose={() => setEditingId(null)} />
                  )}

                  {rejectingId === reg.id && (
                    <form
                      className="mt-2 ml-[3.5rem] flex items-center gap-2"
                      onSubmit={(e) => {
                        e.preventDefault()
                        statusMutation.mutate({ id: reg.id, status: 'rejected', notes: rejectReason.trim() })
                      }}
                    >
                      <label htmlFor={`reject-reason-${reg.id}`} className="sr-only">Motivo da recusa</label>
                      <input
                        id={`reject-reason-${reg.id}`}
                        autoFocus
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        placeholder="Motivo da recusa (obrigatório)"
                        maxLength={1000}
                        className="h-(--control-h) flex-1 rounded-md border border-field-border bg-background px-3 text-sm focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />
                      <button
                        type="submit"
                        disabled={busy || !rejectReason.trim()}
                        className="h-(--control-h) px-3 rounded-md bg-destructive text-destructive-foreground text-xs font-medium hover:bg-destructive/90 disabled:opacity-50 transition-colors"
                      >
                        Recusar
                      </button>
                      <button
                        type="button"
                        onClick={() => setRejectingId(null)}
                        className="text-xs text-muted-foreground hover:text-foreground transition-colors"
                      >
                        Cancelar
                      </button>
                    </form>
                  )}
                </div>
              )
            })}
          </div>
          </>
        )}
      </div>
      <EditGuestDialog guest={editingGuest} onClose={() => setEditingGuest(null)} />
    </div>
  )
}
