'use client'

import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { apiFetch, ApiError } from '@/lib/api'
import { useImportFromProfile } from '@/hooks/use-import-candidates'
import { ImportSuggestions } from '@/components/athlete/import-suggestions'
import { focusFirstInvalid } from '@/lib/focus-invalid'
import { birthYearError } from '@/lib/birth-year'
import { Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ChoiceGroup } from '@/components/ui/choice-group'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'

interface Props {
  open: boolean
  onClose: () => void
}

const GENDERS = [
  { value: 'M', label: 'Masculino' },
  { value: 'F', label: 'Feminino' },
] as const

type Gender = (typeof GENDERS)[number]['value']

const EMPTY_FORM = { name: '', gender: 'M' as Gender, birthYear: '', nationality: 'BR', code: '' }

export function CreateAthleteModal({ open, onClose }: Props) {
  const queryClient = useQueryClient()
  const [form, setForm] = useState(EMPTY_FORM)
  const [errors, setErrors] = useState<Record<string, string>>({})

  const mutation = useMutation({
    mutationFn: () => {
      const payload: Record<string, string | number> = {
        name: form.name.trim(),
        gender: form.gender,
        nationality: form.nationality || 'BR',
      }
      if (form.birthYear.trim()) payload.birthYear = Number(form.birthYear.trim())
      return apiFetch('/athletes', { method: 'POST', json: payload })
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['athletes'] })
      handleClose()
    },
  })

  const importMutation = useImportFromProfile()

  function handleImport(sourceAthleteId: string) {
    const year = form.birthYear.trim()
    const valid = year && !birthYearError(year)
    importMutation.mutate(
      { sourceAthleteId, ...(valid && { birthYear: Number(year) }) },
      { onSuccess: handleClose },
    )
  }

  function validate() {
    const e: Record<string, string> = {}
    if (!form.name.trim()) e.name = 'Nome é obrigatório'
    const yearError = birthYearError(form.birthYear)
    if (yearError) e.birthYear = yearError
    setErrors(e)
    return Object.keys(e).length === 0
  }

  function handleSubmit(ev: React.FormEvent<HTMLFormElement>) {
    ev.preventDefault()
    if (!validate()) {
      focusFirstInvalid(ev.currentTarget)
      return
    }
    mutation.mutate()
  }

  function handleClose() {
    setForm(EMPTY_FORM)
    setErrors({})
    mutation.reset()
    importMutation.reset()
    onClose()
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && handleClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Novo atleta</DialogTitle>
          <DialogDescription>Campos com * são obrigatórios.</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} noValidate className="grid gap-4">
          <Field label="Nome completo" required error={errors.name}>
            {(props) => (
              <Input
                {...props}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="ex: João Silva"
                autoComplete="off"
              />
            )}
          </Field>

          <ChoiceGroup
            legend="Gênero (obrigatório)"
            options={GENDERS}
            value={form.gender}
            onChange={(gender) => setForm({ ...form, gender })}
            className="space-y-1"
            optionClassName="flex-1"
          />

          <Field label="Ano de nascimento (opcional)" muted error={errors.birthYear}>
            {(props) => (
              <Input
                {...props}
                inputMode="numeric"
                maxLength={4}
                value={form.birthYear}
                onChange={(e) => setForm({ ...form, birthYear: e.target.value })}
                placeholder="ex: 1998"
                autoComplete="off"
              />
            )}
          </Field>

          <Field label="Nacionalidade (opcional, padrão BR)" muted>
            {(props) => (
              <Input
                {...props}
                value={form.nationality}
                onChange={(e) => setForm({ ...form, nationality: e.target.value.toUpperCase() })}
                placeholder="BR"
                maxLength={3}
                className="uppercase"
              />
            )}
          </Field>

          <Field label="Buscar por código em outro perfil (opcional)" muted>
            {(props) => (
              <Input
                {...props}
                inputMode="numeric"
                maxLength={6}
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value.replace(/\D/g, '') })}
                placeholder="ex: 100234"
                autoComplete="off"
              />
            )}
          </Field>

          <ImportSuggestions
            name={form.name}
            birthYear={form.birthYear}
            code={form.code}
            disabled={importMutation.isPending}
            onImport={(c) => handleImport(c.id)}
          />

          {importMutation.isError && (
            <p role="alert" className="text-xs font-medium text-destructive">
              {importMutation.error instanceof ApiError && importMutation.error.code === 'ATHLETE_ALREADY_IN_PROFILE'
                ? 'Este atleta já está neste perfil.'
                : 'Erro ao importar atleta. Tente novamente.'}
            </p>
          )}

          {mutation.isError && (
            <p role="alert" className="text-xs font-medium text-destructive">
              Erro ao criar atleta. Tente novamente.
            </p>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={handleClose}>
              Cancelar
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              <Check aria-hidden="true" />
              {mutation.isPending ? 'Criando...' : 'Criar atleta'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
