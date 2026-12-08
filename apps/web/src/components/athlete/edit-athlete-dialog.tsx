'use client'

import { useId, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Check } from 'lucide-react'
import { apiFetch } from '@/lib/api'
import { birthYearError } from '@/lib/birth-year'
import { focusFirstInvalid } from '@/lib/focus-invalid'
import { useClubOptions } from '@/hooks/use-club-options'
import { Button } from '@/components/ui/button'
import { ChoiceGroup } from '@/components/ui/choice-group'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import type { AthleteRow } from './athletes-view'

const GENDERS = [{ value: 'M', label: 'Masculino' }, { value: 'F', label: 'Feminino' }] as const
const STATUS = [{ value: 'active', label: 'Ativo' }, { value: 'inactive', label: 'Inativo' }] as const

/** Edição de um atleta cadastrado: dados pessoais mínimos, situação e clube atual (que corrige a afiliação ativa). */
export function EditAthleteDialog({ athlete, onClose, onSaved }: { athlete: AthleteRow; onClose: () => void; onSaved: () => void }) {
  const queryClient = useQueryClient()
  const listId = useId()
  const clubs = useClubOptions()
  const [name, setName] = useState(athlete.name)
  const [gender, setGender] = useState<'M' | 'F'>(athlete.gender)
  const [birthYear, setBirthYear] = useState(athlete.birthYear != null ? String(athlete.birthYear) : '')
  const [nationality, setNationality] = useState(athlete.nationality)
  const [status, setStatus] = useState<'active' | 'inactive'>(athlete.active ? 'active' : 'inactive')
  const [club, setClub] = useState(athlete.clubName ?? '')
  const [errors, setErrors] = useState<Record<string, string>>({})

  const save = useMutation({
    mutationFn: async () => {
      await apiFetch(`/athletes/${athlete.id}`, {
        method: 'PUT',
        json: { name: name.trim(), gender, birthYear: birthYear.trim() ? Number(birthYear.trim()) : null, nationality: nationality.trim() || 'BR', active: status === 'active' },
      })
      const wanted = club.trim()
      if (wanted !== (athlete.clubName ?? '')) {
        await apiFetch(`/athletes/${athlete.id}/current-club`, { method: 'PUT', json: wanted ? { clubName: wanted } : { clubId: null } })
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['athletes'] })
      void queryClient.invalidateQueries({ queryKey: ['clubs'] })
      void queryClient.invalidateQueries({ queryKey: ['affiliations', athlete.id] })
      onSaved()
    },
  })

  function submit(ev: React.FormEvent<HTMLFormElement>) {
    ev.preventDefault()
    const found: Record<string, string> = {}
    if (!name.trim()) found['name'] = 'Nome é obrigatório'
    const yearError = birthYearError(birthYear)
    if (yearError) found['birthYear'] = yearError
    setErrors(found)
    if (Object.keys(found).length > 0) return focusFirstInvalid(ev.currentTarget)
    save.mutate()
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !save.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Editar atleta</DialogTitle>
          <DialogDescription>Código {athlete.publicCode}. A mudança vale em todos os torneios e nas páginas públicas.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="grid gap-4">
          <Field label="Nome completo" required error={errors['name']}>
            {(props) => <Input {...props} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />}
          </Field>
          <ChoiceGroup legend="Gênero" options={GENDERS} value={gender} onChange={setGender} className="space-y-1" optionClassName="flex-1" />
          <Field label="Ano de nascimento (opcional)" muted error={errors['birthYear']}>
            {(props) => <Input {...props} inputMode="numeric" maxLength={4} value={birthYear} onChange={(e) => setBirthYear(e.target.value)} autoComplete="off" />}
          </Field>
          <Field label="Nacionalidade" muted>
            {(props) => <Input {...props} maxLength={3} value={nationality} onChange={(e) => setNationality(e.target.value.toUpperCase())} className="uppercase" />}
          </Field>
          <Field label="Clube atual" muted hint="Escolha um clube da lista ou digite um novo. Vazio deixa o atleta sem clube.">
            {(props) => (
              <>
                <Input {...props} list={listId} value={club} onChange={(e) => setClub(e.target.value)} autoComplete="off" />
                <datalist id={listId}>{(clubs.data ?? []).map((c) => <option key={c.id} value={c.name} />)}</datalist>
              </>
            )}
          </Field>
          <ChoiceGroup legend="Situação" options={STATUS} value={status} onChange={setStatus} className="space-y-1" optionClassName="flex-1" />
          {save.isError && <p role="alert" className="text-xs font-medium text-destructive">{save.error.message}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending}>Cancelar</Button>
            <Button type="submit" disabled={save.isPending}>
              <Check aria-hidden="true" />
              {save.isPending ? 'Salvando...' : 'Salvar'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
