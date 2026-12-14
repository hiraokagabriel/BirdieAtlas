'use client'

import { profilePath } from '@/lib/profile'
import { useProfileSlug } from '@/lib/use-profile-slug'
import { useState } from 'react'
import Link from 'next/link'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { TOURNAMENT_LEVELS, TOURNAMENT_LEVEL_LABELS as LEVEL_LABELS, type TournamentBranding, type TournamentLevel } from '@birdie-atlas/validators'
import { isFeminineDiscipline, maxQualifierSlotsFor, scoringLabel, type CategoryDrawConfig, type RoundScoring } from '@birdie-atlas/validators'
import { apiFetch } from '@/lib/api'
import { Save, Plus, Check, AlertTriangle, Pencil, Trash2 } from 'lucide-react'
import { Field, FIELD_CONTROL_CLASS } from '@/components/ui/field'
import { Button } from '@/components/ui/button'
import { TiebreakDialog, usesTiebreak } from './tiebreak-dialog'
import { BrandingCard } from '@/components/branding/branding-card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  CategoryFormFields, DISCIPLINE_LABELS, DRAW_TYPE_LABELS, emptyCategoryForm, fromCategory, toCategoryBody,
  type CategoryFormErrors, type CategoryFormValue,
} from './category-form'

type Tournament = {
  id: string; name: string; slug: string; status: string; level: TournamentLevel
  startDate: string; endDate: string; city: string | null; state: string | null
  location: string | null; tenantId: string; pointsAwarded: boolean; kind?: 'official' | 'friendly'
  registrationDeadline?: string | null
  courtCount?: number | null
  branding?: TournamentBranding | null
}
type Category = {
  id: string; name: string; discipline: string; maxEntries: number | null; seedCount: number; drawType?: string
  pointsPerSet?: number; setPointCap?: number; setsToWin?: number; drawConfig?: CategoryDrawConfig | null; roundScoring?: RoundScoring | null
  courts?: number[] | null
  qualifierSourceCategoryId?: string | null; qualifierSlotCount?: number | null
}

/** "Campeão", "Campeão e vice", "até o 3º": o que as vagas reservadas pedem da categoria de origem. */
function slotCountName(n: number, fem: boolean) { const c = fem ? 'Campeã' : 'Campeão'; return n === 1 ? c : n === 2 ? `${c} e vice` : `até ${fem ? 'a' : 'o'} ${n}${fem ? 'ª' : 'º'}` }
function slotCountOption(n: number, fem: boolean) { return `${n} — ${slotCountName(n, fem)}` }

const inputCls = FIELD_CONTROL_CLASS
const selectCls = `${FIELD_CONTROL_CLASS} cursor-pointer`

interface Props {
  tournament: Tournament
  categories: Category[]
  onRefresh: () => void
}

export function TournamentSetupTab({ tournament, categories, onRefresh }: Props) {
  const perfil = useProfileSlug()
  // ── Dados gerais ──────────────────────────────────────────────
  const [general, setGeneral] = useState({
    name: tournament.name,
    slug: tournament.slug,
    level: tournament.level,
    kind: (tournament.kind ?? 'official') as 'official' | 'friendly',
    startDate: tournament.startDate?.slice(0, 10) ?? '',
    endDate: tournament.endDate?.slice(0, 10) ?? '',
    city: tournament.city ?? '',
    state: tournament.state ?? '',
    location: tournament.location ?? '',
    registrationDeadline: tournament.registrationDeadline?.slice(0, 10) ?? '',
    courtCount: tournament.courtCount != null ? String(tournament.courtCount) : '',
  })
  const courtCountNumber = Number(general.courtCount)
  const courtCountError = general.courtCount.trim() && !(Number.isInteger(courtCountNumber) && courtCountNumber >= 1 && courtCountNumber <= 32)
    ? 'Use um número inteiro de 1 a 32, ou deixe em branco.' : undefined
  const [generalSaved, setGeneralSaved] = useState(false)

  const generalMutation = useMutation({
    mutationFn: () => apiFetch(`/tournaments/${tournament.id}`, { method: 'PUT', json: {
      name: general.name.trim(),
      slug: general.slug.trim(),
      level: general.level,
      kind: general.kind,
      startDate: general.startDate || undefined,
      endDate: general.endDate || undefined,
      city: general.city.trim() || undefined,
      state: general.state.trim().toUpperCase() || undefined,
      location: general.location.trim() || undefined,
      registrationDeadline: general.registrationDeadline || null,
      courtCount: general.courtCount.trim() ? courtCountNumber : null,
    }}),
    onSuccess: () => { setGeneralSaved(true); setTimeout(() => setGeneralSaved(false), 2000); onRefresh() },
  })

  // ── Categorias ────────────────────────────────────────────────
  const [newCat, setNewCat] = useState<CategoryFormValue>(emptyCategoryForm)
  const [newCatErrors, setNewCatErrors] = useState<CategoryFormErrors>({})
  const createCategory = useMutation({
    mutationFn: (body: Record<string, unknown>) => apiFetch(`/tournaments/${tournament.id}/categories`, { method: 'POST', json: body }),
    onSuccess: () => { setNewCat(emptyCategoryForm()); onRefresh() },
  })
  function addCategory() {
    const parsed = toCategoryBody(newCat)
    setNewCatErrors(parsed.ok ? {} : parsed.errors)
    if (parsed.ok) createCategory.mutate(parsed.body)
  }

  const [editing, setEditing] = useState<Category | null>(null)
  const [deleting, setDeleting] = useState<Category | null>(null)
  const [tiebreakOpen, setTiebreakOpen] = useState(false)

  return (
    <div className="space-y-8 max-w-2xl">

      {/* ── Dados gerais ── */}
      <section aria-labelledby="setup-general" className="space-y-4">
        <h3 id="setup-general" className="text-lg">Dados gerais</h3>
        <div className="grid grid-cols-1 gap-3">
          <Field
            label="Tipo"
            hint={general.kind === 'friendly' ? 'Amistoso guarda chaves, resultados e colocação, mas não pontua em rankings.' : 'Oficial pontua nos rankings quando os pontos são distribuídos.'}
          >
            {(props) => (
              <select {...props} value={general.kind} onChange={(e) => setGeneral({ ...general, kind: e.target.value as 'official' | 'friendly' })} className={selectCls}>
                <option value="official">Oficial (pontua)</option>
                <option value="friendly">Amistoso (não pontua)</option>
              </select>
            )}
          </Field>
          <Field label="Nome">
            {(props) => <input {...props} value={general.name} onChange={(e) => setGeneral({ ...general, name: e.target.value })} className={inputCls} />}
          </Field>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Slug">
              {(props) => <input {...props} value={general.slug} onChange={(e) => setGeneral({ ...general, slug: e.target.value })} className={inputCls + ' font-mono'} />}
            </Field>
            <Field label="Nível">
              {(props) => (
                <select {...props} value={general.level} onChange={(e) => setGeneral({ ...general, level: e.target.value as TournamentLevel })} className={selectCls}>
                  {TOURNAMENT_LEVELS.map((l) => <option key={l} value={l}>{LEVEL_LABELS[l]}</option>)}
                </select>
              )}
            </Field>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Data início">
              {(props) => <input {...props} type="date" value={general.startDate} onChange={(e) => setGeneral({ ...general, startDate: e.target.value })} className={inputCls} />}
            </Field>
            <Field label="Data fim">
              {(props) => <input {...props} type="date" value={general.endDate} onChange={(e) => setGeneral({ ...general, endDate: e.target.value })} className={inputCls} />}
            </Field>
          </div>
          <Field label="Prazo de inscrição" muted hint="Informativo: as inscrições fecham quando o torneio muda para Inscrições encerradas.">
            {(props) => <input {...props} type="date" value={general.registrationDeadline} max={general.startDate || undefined} onChange={(e) => setGeneral({ ...general, registrationDeadline: e.target.value })} className={inputCls + ' sm:max-w-xs'} />}
          </Field>
          <Field label="Quadras disponíveis" muted error={courtCountError} hint="De 1 a 32. Em branco: não configurado, e nenhuma partida pode ser chamada para uma quadra.">
            {(props) => <input {...props} type="number" min={1} max={32} inputMode="numeric" value={general.courtCount} onChange={(e) => setGeneral({ ...general, courtCount: e.target.value })} className={inputCls + ' sm:max-w-xs'} />}
          </Field>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Cidade">
              {(props) => <input {...props} value={general.city} onChange={(e) => setGeneral({ ...general, city: e.target.value })} className={inputCls} />}
            </Field>
            <Field label="Estado">
              {(props) => <input {...props} value={general.state} maxLength={2} onChange={(e) => setGeneral({ ...general, state: e.target.value.toUpperCase() })} className={inputCls + ' uppercase'} />}
            </Field>
            <Field label="Local">
              {(props) => <input {...props} value={general.location} onChange={(e) => setGeneral({ ...general, location: e.target.value })} placeholder="ex: Ginásio Central" className={inputCls} />}
            </Field>
          </div>
        </div>
        <div className="flex items-center justify-end gap-3">
          {generalMutation.isError && (
            <p role="alert" className="text-xs font-medium text-destructive">Não foi possível salvar: {generalMutation.error.message}</p>
          )}
          <button
            type="button"
            onClick={() => generalMutation.mutate()}
            disabled={generalMutation.isPending || !!courtCountError}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 disabled:opacity-50 transition-colors"
          >
            {generalSaved ? <Check className="w-4 h-4" aria-hidden="true" /> : <Save className="w-4 h-4" aria-hidden="true" />}
            {generalSaved ? 'Salvo!' : generalMutation.isPending ? 'Salvando...' : 'Salvar dados'}
          </button>
          <span role="status" className="sr-only">{generalSaved ? 'Dados do torneio salvos.' : ''}</span>
        </div>
      </section>

      <div className="border-t border-border" />

      {/* ── Categorias ── */}
      <section aria-labelledby="setup-categories" className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h3 id="setup-categories" className="text-lg">Categorias</h3>
          {categories.some(usesTiebreak) && (
            <Button type="button" variant="outline" size="sm" onClick={() => setTiebreakOpen(true)}>Critério de desempate</Button>
          )}
        </div>

        {categories.length === 0 && (
          <p className="text-sm text-muted-foreground">Nenhuma categoria ainda. Adicione a primeira abaixo.</p>
        )}
        {categories.length > 0 && (
          <ul className="rounded-xl border border-border overflow-hidden">
            {categories.map((cat, i) => (
              <li key={cat.id} className={`flex items-center justify-between gap-3 px-4 py-3 ${i < categories.length - 1 ? 'border-b border-border' : ''}`}>
                <div className="min-w-0">
                  <p className="text-sm font-medium">{cat.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {[
                      DISCIPLINE_LABELS[cat.discipline] ?? cat.discipline,
                      DRAW_TYPE_LABELS[cat.drawType ?? 'single_elimination'],
                      cat.pointsPerSet && cat.setPointCap && cat.setsToWin ? scoringLabel({ pointsPerSet: cat.pointsPerSet, setPointCap: cat.setPointCap, setsToWin: cat.setsToWin }) : null,
                      cat.maxEntries ? `máx ${cat.maxEntries}` : null,
                      cat.qualifierSlotCount && cat.qualifierSourceCategoryId
                        ? `Vagas: ${slotCountName(cat.qualifierSlotCount, isFeminineDiscipline(cat.discipline))} de ${categories.find((c) => c.id === cat.qualifierSourceCategoryId)?.name ?? 'outra categoria'}`
                        : null,
                    ].filter(Boolean).join(' · ')}
                  </p>
                </div>
                <div className="flex shrink-0 gap-1">
                  <Button type="button" variant="ghost" size="icon" aria-label={`Editar ${cat.name}`} onClick={() => setEditing(cat)}>
                    <Pencil className="size-4" aria-hidden="true" />
                  </Button>
                  <Button type="button" variant="ghost" size="icon" aria-label={`Excluir ${cat.name}`} onClick={() => setDeleting(cat)}>
                    <Trash2 className="size-4" aria-hidden="true" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}

        <div role="group" aria-labelledby="setup-new-category" className="rounded-xl border border-border p-4 space-y-3">
          <p id="setup-new-category" className="text-sm font-semibold">Adicionar categoria</p>
          <CategoryFormFields value={newCat} onChange={setNewCat} errors={newCatErrors} />
          <div className="flex items-center justify-end gap-3">
            {createCategory.isError && <p role="alert" className="text-xs font-medium text-destructive">Não foi possível criar: {createCategory.error.message}</p>}
            <button
              type="button"
              onClick={addCategory}
              disabled={createCategory.isPending}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 disabled:opacity-50 transition-colors"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              {createCategory.isPending ? 'Criando...' : 'Criar categoria'}
            </button>
          </div>
        </div>
        <EditCategoryDialog category={editing} categories={categories} tournamentId={tournament.id} courtCount={tournament.courtCount ?? null} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); onRefresh() }} />
        <TiebreakDialog open={tiebreakOpen} onClose={() => setTiebreakOpen(false)} tournamentId={tournament.id} categories={categories} onApplied={onRefresh} />
        <DeleteCategoryDialog category={deleting} onClose={() => setDeleting(null)} onDeleted={() => { setDeleting(null); onRefresh() }} />
      </section>

      <div className="border-t border-border" />

      <BrandingCard tournamentId={tournament.id} branding={tournament.branding} onSaved={onRefresh} />

      <div className="border-t border-border" />

      {/* ── Pontuação ── */}
      <section aria-labelledby="setup-points" className="space-y-3">
        <h3 id="setup-points" className="text-lg">Pontuação de ranking</h3>
        <p className="text-sm text-muted-foreground">
          Quantos pontos cada colocação vale é definido por ranking, no nível do torneio (<span className="font-medium text-foreground">{LEVEL_LABELS[tournament.level]}</span>).
          Configure em <Link href={profilePath(perfil, '/admin/rankings')} className="font-medium text-primary underline underline-offset-2">Rankings</Link>, aba Regras de pontos.
          Quando todas as partidas terminarem, distribua os pontos na aba Chaveamento.
        </p>
        {tournament.pointsAwarded && (
          <div className="flex items-start gap-2 p-3 rounded-lg bg-warning/10 border border-warning/30">
            <AlertTriangle className="w-4 h-4 text-warning shrink-0 mt-0.5" aria-hidden="true" />
            <p className="text-xs text-warning">Os pontos já foram distribuídos. Mudar as regras não recalcula: reabra o campeonato para tirar os pontos dos rankings e distribua de novo.</p>
          </div>
        )}
      </section>
    </div>
  )
}

/** Edição da categoria: os mesmos campos da criação; a API recusa o que não pode mudar (formato com chave, pontuação com resultado). */
function EditCategoryDialog({ category, categories, tournamentId, courtCount, onClose, onSaved }: { category: Category | null; categories: Category[]; tournamentId: string; courtCount: number | null; onClose: () => void; onSaved: () => void }) {
  const [value, setValue] = useState<CategoryFormValue | null>(null)
  const [errors, setErrors] = useState<CategoryFormErrors>({})
  const [loadedFor, setLoadedFor] = useState<string | null>(null)
  const [courtsOn, setCourtsOn] = useState(false)
  const [courts, setCourts] = useState<number[]>([])
  const [courtsError, setCourtsError] = useState<string | null>(null)
  const [qualOn, setQualOn] = useState(false)
  const [qualSource, setQualSource] = useState('')
  const [qualCount, setQualCount] = useState('1')
  const [qualError, setQualError] = useState<string | null>(null)
  const queryClient = useQueryClient()
  if (category && loadedFor !== category.id) {
    setLoadedFor(category.id)
    setValue(fromCategory(category))
    setErrors({})
    setCourtsOn(!!category.courts)
    setCourts((category.courts ?? []).filter((n) => courtCount === null || n <= courtCount))
    setQualOn(!!category.qualifierSourceCategoryId)
    setQualSource(category.qualifierSourceCategoryId ?? '')
    setQualCount(String(category.qualifierSlotCount ?? 1))
    setQualError(null)
  }
  const sources = categories.filter((c) => c.id !== category?.id && c.discipline === category?.discipline)
  const sourceMax = maxQualifierSlotsFor(sources.find((c) => c.id === qualSource)?.drawType ?? 'single_elimination')
  const singleElim = value?.drawType === 'single_elimination'
  const { data: draws } = useQuery({
    queryKey: ['draws', category?.id],
    queryFn: () => apiFetch<unknown[]>(`/tournaments/categories/${category!.id}/draws`),
    enabled: !!category,
  })
  const hasDraw = (draws?.length ?? 0) > 0
  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => apiFetch(`/tournaments/categories/${category!.id}`, { method: 'PATCH', json: body }),
    onSuccess: () => { setLoadedFor(null); queryClient.invalidateQueries({ queryKey: ['qualifier-slots', tournamentId] }); onSaved() },
  })
  function close() { setLoadedFor(null); save.reset(); onClose() }
  function submit() {
    if (!value) return
    const parsed = toCategoryBody(value)
    setErrors(parsed.ok ? {} : parsed.errors)
    const noCourts = courtsOn && courts.length === 0
    setCourtsError(noCourts ? 'Escolha ao menos uma quadra.' : null)
    const qualMissing = qualOn && singleElim && (!qualSource || !(Number(qualCount) >= 1 && Number(qualCount) <= sourceMax))
    setQualError(qualMissing ? (qualSource ? `Essa categoria comporta de 1 a ${sourceMax} vagas.` : 'Escolha a categoria de origem.') : null)
    if (!parsed.ok || noCourts || qualMissing) return
    // A disciplina não muda na edição (a API recusa o campo).
    const body: Record<string, unknown> = { ...parsed.body, courts: courtsOn ? [...courts].sort((a, b) => a - b) : null }
    // Só envia as vagas quando mudaram; fora de eliminação simples a API recusa (422) e o erro aparece no diálogo.
    const wanted = qualOn ? { sourceCategoryId: qualSource, count: Number(qualCount) } : null
    const before = category?.qualifierSourceCategoryId ? { sourceCategoryId: category.qualifierSourceCategoryId, count: category.qualifierSlotCount ?? 1 } : null
    if (wanted?.sourceCategoryId !== before?.sourceCategoryId || wanted?.count !== before?.count) body.qualifierSlots = wanted
    delete body.discipline
    save.mutate(body)
  }
  return (
    <Dialog open={!!category} onOpenChange={(open) => !open && close()}>
      <DialogContent className="sm:max-w-2xl">
        <form onSubmit={(e) => { e.preventDefault(); submit() }} noValidate className="grid gap-4 pb-4">
          <DialogHeader>
            <DialogTitle>Editar categoria</DialogTitle>
            <DialogDescription>{category?.name}</DialogDescription>
          </DialogHeader>
          {value && <CategoryFormFields value={value} onChange={setValue} errors={errors} disciplineLocked />}
          <fieldset className="space-y-2 border-t border-border pt-4">
            <legend className="mb-2 p-0 text-sm font-semibold">Quadras</legend>
            <label className="flex cursor-pointer items-start gap-2 text-sm">
              <input
                type="checkbox"
                checked={courtsOn}
                onChange={(e) => { setCourtsOn(e.target.checked); setCourtsError(null) }}
                className="mt-0.5 size-4 rounded accent-primary"
              />
              <span>
                <span className="font-medium">Quadras exclusivas para esta categoria</span>
                <span className="block text-xs text-muted-foreground">Só esta categoria joga nas quadras escolhidas; as outras usam as quadras não reservadas.</span>
              </span>
            </label>
            {courtsOn && (courtCount === null ? (
              <p role="status" className="text-xs font-medium text-warning">Configure as quadras disponíveis do torneio (aba Configurações, Dados gerais) antes de escolher quadras exclusivas.</p>
            ) : (
              <fieldset className="flex flex-wrap gap-2" aria-describedby={courtsError ? 'category-courts-error' : undefined}>
                <legend className="sr-only">Quadras exclusivas</legend>
                {Array.from({ length: courtCount }, (_, i) => i + 1).map((n) => (
                  <label key={n} className="flex min-h-(--control-h) cursor-pointer items-center gap-2 rounded-md border border-border px-3 text-sm">
                    <input
                      type="checkbox"
                      checked={courts.includes(n)}
                      onChange={(e) => { setCourts(e.target.checked ? [...courts, n] : courts.filter((c) => c !== n)); setCourtsError(null) }}
                      className="size-4 rounded accent-primary"
                    />
                    Quadra {n}
                  </label>
                ))}
              </fieldset>
            ))}
            {courtsError && <p id="category-courts-error" role="alert" className="text-xs font-medium text-destructive">{courtsError}</p>}
          </fieldset>
          <fieldset className="space-y-2 border-t border-border pt-4">
            <legend className="mb-2 p-0 text-sm font-semibold">Vagas de outra categoria</legend>
            <label className="flex cursor-pointer items-start gap-2 text-sm">
              <input
                type="checkbox"
                checked={qualOn}
                disabled={!singleElim || hasDraw}
                onChange={(e) => { setQualOn(e.target.checked); setQualError(null) }}
                className="mt-0.5 size-4 rounded accent-primary"
              />
              <span>
                <span className="font-medium">Reservar vagas para colocados de outra categoria</span>
                <span className="block text-xs text-muted-foreground">
                  {hasDraw
                    ? 'A chave desta categoria já foi sorteada.'
                    : singleElim
                    ? 'As vagas entram no sorteio e ficam abertas até a outra categoria terminar. Para mudar depois de sorteada, refaça o sorteio.'
                    : 'Disponível só em eliminação simples.'}
                </span>
              </span>
            </label>
            {qualOn && singleElim && !hasDraw && (sources.length === 0 ? (
              <p role="status" className="text-xs font-medium text-warning">Não há outra categoria da mesma disciplina neste torneio.</p>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Categoria de origem" muted error={qualError && !qualSource ? qualError : undefined}>
                  {(props) => (
                    <select {...props} value={qualSource} onChange={(e) => { setQualSource(e.target.value); setQualCount('1'); setQualError(null) }} className={selectCls}>
                      <option value="">Selecionar...</option>
                      {sources.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  )}
                </Field>
                <Field label="Quantas vagas" muted error={qualError && qualSource ? qualError : undefined}>
                  {(props) => (
                    <select {...props} value={qualCount} disabled={!qualSource} onChange={(e) => { setQualCount(e.target.value); setQualError(null) }} className={selectCls}>
                      {Array.from({ length: sourceMax }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{slotCountOption(n, isFeminineDiscipline(category?.discipline ?? ''))}</option>)}
                    </select>
                  )}
                </Field>
              </div>
            ))}
          </fieldset>
          {save.isError && <p role="alert" className="text-sm font-medium text-destructive">{save.error.message}</p>}
          {/* Fixo no fim do diálogo: no celular o formulário rola e o botão continua à vista. */}
          <DialogFooter className="sticky bottom-0 z-10 bg-popover">
            <Button type="button" variant="outline" onClick={close} disabled={save.isPending}>Cancelar</Button>
            <Button type="submit" disabled={save.isPending}>{save.isPending ? 'Salvando...' : 'Salvar categoria'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function DeleteCategoryDialog({ category, onClose, onDeleted }: { category: Category | null; onClose: () => void; onDeleted: () => void }) {
  const remove = useMutation({
    mutationFn: () => apiFetch(`/tournaments/categories/${category!.id}`, { method: 'DELETE' }),
    onSuccess: onDeleted,
  })
  function close() { remove.reset(); onClose() }
  return (
    <Dialog open={!!category} onOpenChange={(open) => !open && close()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Excluir categoria?</DialogTitle>
          <DialogDescription>
            {category?.name} sai do torneio. Só é possível sem chave sorteada e sem inscrições.
          </DialogDescription>
        </DialogHeader>
        {remove.isError && <p role="alert" className="text-sm font-medium text-destructive">{remove.error.message}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={close} disabled={remove.isPending}>Cancelar</Button>
          <Button type="button" variant="destructive" onClick={() => remove.mutate()} disabled={remove.isPending}>
            {remove.isPending ? 'Excluindo...' : 'Excluir'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
