'use client'

import { useEffect, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ApiError, apiFetch } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { ChoiceGroup } from '@/components/ui/choice-group'
import { Field, FIELD_CONTROL_CLASS } from '@/components/ui/field'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

export type EditableGuest = { id: string; name: string; gender: 'M' | 'F' }

type Candidate = {
  id: string; name: string; gender: 'M' | 'F'; birthYear: number | null; guest: boolean; publicCode: number; registrations: string[]
}
type Edit = { name: string; birthYear: number | null; gender: 'M' | 'F' }

const GENDERS = [{ value: 'M', label: 'Masculino' }, { value: 'F', label: 'Feminino' }] as const

/**
 * Amistoso: edita um jogador avulso dentro do torneio (`PUT /athletes/:id/guest`). A edição vale para o jogador
 * em todo lugar. Nome que cai em outro atleta abre a confirmação da mescla, com os dados dele.
 */
export function EditGuestDialog({ guest, onClose }: { guest: EditableGuest | null; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [year, setYear] = useState('')
  const [gender, setGender] = useState<'M' | 'F'>('M')
  const [candidate, setCandidate] = useState<Candidate | null>(null)
  const [yearLoaded, setYearLoaded] = useState(false)

  useEffect(() => {
    setName(guest?.name ?? ''); setGender(guest?.gender ?? 'M'); setYear(''); setCandidate(null); setYearLoaded(false)
    if (!guest) return
    // O ano não vem na inscrição: busca o avulso para preencher o campo.
    void apiFetch<{ birthYear: number | null }>(`/athletes/${guest.id}`).then((a) => { setYear(a.birthYear ? String(a.birthYear) : ''); setYearLoaded(true) }, () => setYearLoaded(true))
  }, [guest])

  const save = useMutation({
    mutationFn: (mergeIntoId?: string) => {
      const edit: Edit & { mergeIntoId?: string } = { name, gender, birthYear: year.trim() ? Number(year) : null, ...(mergeIntoId ? { mergeIntoId } : {}) }
      return apiFetch<{ merged: boolean }>(`/athletes/${guest!.id}/guest`, { method: 'PUT', json: edit })
    },
    // Erro dentro do diálogo; o conflito de nome vira a tela de confirmação.
    onError: (err) => {
      if (err instanceof ApiError && err.code === 'NAME_CONFLICT') setCandidate((err.details as { candidate: Candidate }).candidate)
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['registrations'] })
      void queryClient.invalidateQueries({ queryKey: ['athletes'] })
      onClose()
    },
  })
  useEffect(() => { save.reset() }, [guest]) // eslint-disable-line react-hooks/exhaustive-deps

  const yearInvalid = year.trim() !== '' && !/^\d{4}$/.test(year.trim())
  const showError = save.error && !(save.error instanceof ApiError && save.error.code === 'NAME_CONFLICT')

  return (
    <Dialog open={guest !== null} onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent>
        {candidate ? (
          <>
            <DialogHeader>
              <DialogTitle>Juntar com {candidate.name}?</DialogTitle>
              <DialogDescription>
                Este nome já existe. Juntando, as inscrições e duplas de {guest?.name} passam para {candidate.name}, que fica com os dados abaixo. Não dá para desfazer.
              </DialogDescription>
            </DialogHeader>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-lg border border-border p-4 text-sm">
              <dt className="text-muted-foreground">Nome</dt><dd>{candidate.name}</dd>
              <dt className="text-muted-foreground">Tipo</dt><dd>{candidate.guest ? 'Jogador avulso' : 'Atleta cadastrado'}</dd>
              <dt className="text-muted-foreground">Código</dt><dd>{candidate.publicCode}</dd>
              <dt className="text-muted-foreground">Gênero</dt><dd>{candidate.gender === 'M' ? 'Masculino' : 'Feminino'}</dd>
              <dt className="text-muted-foreground">Nascimento</dt><dd>{candidate.birthYear ?? 'Não informado'}</dd>
              <dt className="text-muted-foreground">Inscrições</dt>
              <dd>{candidate.registrations.length ? <ul>{candidate.registrations.map((r) => <li key={r}>{r}</li>)}</ul> : 'Nenhuma'}</dd>
            </dl>
            {showError && (
              <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
                {save.error.message}
              </div>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => { setCandidate(null); save.reset() }}>Voltar</Button>
              <Button type="button" disabled={save.isPending} onClick={() => save.mutate(candidate.id)}>
                {save.isPending ? 'Juntando…' : 'Juntar'}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); save.mutate(undefined) }} className="space-y-4">
            <DialogHeader>
              <DialogTitle>Editar jogador</DialogTitle>
              <DialogDescription>A alteração vale para este jogador em todos os torneios em que ele está.</DialogDescription>
            </DialogHeader>
            <Field label="Nome e sobrenome" required>
              {(props) => <input {...props} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} className={FIELD_CONTROL_CLASS} />}
            </Field>
            <Field label="Ano de nascimento" hint="Opcional." error={yearInvalid ? 'Use 4 dígitos, como 2008.' : undefined}>
              {(props) => <input {...props} inputMode="numeric" value={year} disabled={!yearLoaded} onChange={(e) => setYear(e.target.value)} className={FIELD_CONTROL_CLASS} />}
            </Field>
            <ChoiceGroup legend="Gênero" options={GENDERS} value={gender} onChange={setGender} />
            {showError && (
              <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
                {save.error.message}
              </div>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
              <Button type="submit" disabled={save.isPending || yearInvalid || !name.trim() || !yearLoaded}>{save.isPending ? 'Salvando…' : 'Salvar'}</Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
