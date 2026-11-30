'use client'

import { useRouter } from 'next/navigation'
import { useState, type FormEvent } from 'react'
import { TENANT_TYPES, createTenantSchema, type TenantType } from '@birdie-atlas/validators'
import { Button } from '@/components/ui/button'
import { ChoiceGroup } from '@/components/ui/choice-group'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { ApiError, apiFetch } from '@/lib/api'
import { profilePath } from '@/lib/profile'
import { slugify } from '@/lib/slugify'

const TYPE_OPTIONS = [
  { value: 'confederation', label: 'Confederação' },
  { value: 'federation', label: 'Federação' },
  { value: 'club', label: 'Clube' },
  { value: 'private', label: 'Privado' },
] as const satisfies readonly { value: TenantType; label: string }[]

type FieldName = 'name' | 'slug' | 'pin' | 'confirmPin' | 'masterPin'
type Errors = Partial<Record<FieldName | 'form', string>>


export function CreateProfileDialog() {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [slugEdited, setSlugEdited] = useState(false)
  const [type, setType] = useState<TenantType>(TENANT_TYPES[1])
  const [pin, setPin] = useState('')
  const [confirmPin, setConfirmPin] = useState('')
  const [masterPin, setMasterPin] = useState('')
  const [pinRequired, setPinRequired] = useState<boolean | null>(null)
  const [sessionFailed, setSessionFailed] = useState(false)
  const [errors, setErrors] = useState<Errors>({})
  const [submitting, setSubmitting] = useState(false)

  function loadSession() {
    setSessionFailed(false)
    apiFetch<{ pinRequired: boolean }>('/admin/session')
      .then((s) => setPinRequired(s.pinRequired))
      .catch(() => setSessionFailed(true))
  }

  function onOpenChange(next: boolean) {
    if (submitting) return
    setOpen(next)
    if (next) {
      setErrors({})
      setPinRequired(null)
      loadSession()
    } else {
      setPin('')
      setConfirmPin('')
      setMasterPin('')
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    const next: Errors = {}
    const parsed = createTenantSchema.safeParse({ name, slug, type, pin })
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = issue.path[0]
        if ((key === 'name' || key === 'slug' || key === 'pin') && !next[key]) next[key] = issue.message
      }
    }
    if (pin !== confirmPin) next.confirmPin = 'Os PINs não conferem.'
    if (pinRequired && !masterPin) next.masterPin = 'Informe o PIN mestre.'
    if (!parsed.success || Object.keys(next).length > 0) {
      setErrors(next)
      return
    }

    setErrors({})
    setSubmitting(true)
    try {
      // O token mestre vive só nesta chamada: nunca vai para o localStorage.
      const headers: Record<string, string> = {}
      if (pinRequired) {
        const { token } = await apiFetch<{ token: string }>('/admin/master-session', { method: 'POST', json: { pin: masterPin } })
        headers.Authorization = `Bearer ${token}`
      }
      await apiFetch('/tenants', { method: 'POST', json: parsed.data, headers })
      setOpen(false)
      router.push(profilePath(parsed.data.slug))
      router.refresh()
    } catch (err) {
      if (err instanceof ApiError && err.code === 'SLUG_TAKEN') setErrors({ slug: 'Este endereço já está em uso. Escolha outro.' })
      else if (err instanceof ApiError && err.status === 401) setErrors({ masterPin: 'PIN mestre incorreto.' })
      else setErrors({ form: err instanceof ApiError ? err.message : 'Não foi possível criar o perfil agora. Tente novamente.' })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button>Criar perfil</Button>
      </DialogTrigger>
      <DialogContent closeClassName="size-11">
        <DialogHeader>
          <DialogTitle>Criar perfil</DialogTitle>
          <DialogDescription>Cada perfil tem seus próprios torneios, atletas e PIN de administração.</DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} noValidate className="space-y-3">
          <Field label="Nome" required error={errors.name}>
            {(c) => (
              <Input
                {...c}
                value={name}
                maxLength={120}
                onChange={(e) => {
                  setName(e.target.value)
                  if (!slugEdited) setSlug(slugify(e.target.value))
                }}
              />
            )}
          </Field>
          <Field label="Endereço (slug)" required error={errors.slug} hint={`Endereço do perfil: /p/${slug || '…'}`}>
            {(c) => (
              <Input
                {...c}
                value={slug}
                maxLength={40}
                autoCapitalize="none"
                spellCheck={false}
                onChange={(e) => {
                  setSlugEdited(true)
                  setSlug(e.target.value)
                }}
              />
            )}
          </Field>
          <ChoiceGroup legend="Tipo" options={TYPE_OPTIONS} value={type} onChange={setType} />
          <Field label="PIN do perfil" required error={errors.pin} hint="Mínimo de 8 caracteres.">
            {(c) => <Input {...c} type="password" autoComplete="new-password" value={pin} onChange={(e) => setPin(e.target.value)} />}
          </Field>
          <Field label="Confirmar PIN" required error={errors.confirmPin}>
            {(c) => <Input {...c} type="password" autoComplete="new-password" value={confirmPin} onChange={(e) => setConfirmPin(e.target.value)} />}
          </Field>
          {pinRequired && (
            <Field label="PIN mestre" required error={errors.masterPin} hint="Necessário para criar perfis neste ambiente.">
              {(c) => <Input {...c} type="password" autoComplete="off" value={masterPin} onChange={(e) => setMasterPin(e.target.value)} />}
            </Field>
          )}
          {sessionFailed && (
            <p role="alert" className="text-xs font-medium text-destructive">
              Não foi possível verificar o acesso.{' '}
              <button type="button" className="underline" onClick={loadSession}>
                Tentar de novo
              </button>
            </p>
          )}
          {errors.form && (
            <p role="alert" className="text-xs font-medium text-destructive">
              {errors.form}
            </p>
          )}
          <Button type="submit" className="w-full" disabled={submitting || pinRequired === null}>
            {submitting ? 'Criando…' : 'Criar perfil'}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
