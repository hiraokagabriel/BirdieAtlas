'use client'

import { useRef, useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { apiFetch } from '@/lib/api'
import { useProfileSlug } from '@/lib/use-profile-slug'
import { profilePath } from '@/lib/profile'
import { ShieldCheck, ShieldOff } from 'lucide-react'
import { useAdminMode } from '@/hooks/use-admin-mode'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { BrandMark } from '@/components/shared/brand-mark'

// ---------------------------------------------------------------------------
// AdminModeToggle
//
// Botão na barra superior do admin.
// - API sem PIN: aparece só em desenvolvimento e liga/desliga o modo admin global.
// - API com PIN (rede local): o admin inteiro fica atrás do AdminPinGate; o botão só sai da sessão.
// ---------------------------------------------------------------------------

export function AdminModeToggle() {
  const mode = useAdminMode()

  if (mode.isLoading) return null
  if (!mode.pinRequired && process.env.NODE_ENV !== 'development') return null
  if (mode.pinRequired && !mode.isAdmin) return null

  const handleClick = () => (mode.pinRequired ? mode.logout() : mode.toggleGlobal(!mode.isAdmin))

  const title = mode.pinRequired
    ? 'Sessão de admin ativa neste aparelho. Clique para sair.'
    : mode.isAdmin ? 'Modo admin ligado. Clique para desligar.' : 'Modo admin desligado. Clique para ligar.'

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        disabled={mode.isSyncing}
        title={title}
        aria-pressed={mode.pinRequired ? undefined : mode.isAdmin}
        className={cn(
          // Estado do modo admin na barra superior (template admin: "Modo admin" com ✓), não flutuante.
          'inline-flex h-(--control-h) shrink-0 select-none items-center gap-1.5 whitespace-nowrap rounded-md border px-3 text-xs font-semibold transition-colors',
          mode.isSyncing ? 'cursor-wait opacity-60' : 'cursor-pointer',
          mode.isAdmin
            ? 'border-transparent bg-secondary text-secondary-foreground hover:bg-secondary/80'
            : 'border-field-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground',
        )}
      >
        {mode.isAdmin ? <ShieldCheck className="size-4" aria-hidden="true" /> : <ShieldOff className="size-4" aria-hidden="true" />}
        <span>{mode.pinRequired ? 'Sair do modo admin' : 'Modo admin'}</span>
      </button>
      {mode.error && (
        <p role="alert" className="fixed right-4 top-16 z-50 max-w-xs rounded-md border border-destructive bg-card px-3 py-2 text-xs font-medium text-destructive shadow-raised">
          {mode.error}
        </p>
      )}
    </>
  )
}

// ---------------------------------------------------------------------------
// AdminPinGate
//
// Envolve todo o admin. Com PIN na API e sem sessão, nada do admin é montado (nem consultas):
// só a tela do PIN. Sem PIN (desenvolvimento, E2E), passa direto.
// ---------------------------------------------------------------------------

export function AdminPinGate({ children }: { children: React.ReactNode }) {
  const mode = useAdminMode()

  if (mode.isLoading) {
    return <GateShell><p role="status" className="text-sm text-muted-foreground">Carregando...</p></GateShell>
  }
  if (mode.sessionError) {
    // Sem saber se há PIN, não abre o admin.
    return (
      <GateShell>
        <p role="alert" className="text-sm text-destructive">Não foi possível falar com a API: {mode.sessionError}</p>
        <Button variant="outline" onClick={mode.retrySession}>Tentar de novo</Button>
      </GateShell>
    )
  }
  if (mode.pinRequired && !mode.isAdmin) return <GateShell><PinForm login={mode.login} /></GateShell>
  return <>{children}</>
}

function GateShell({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-4">
      <div className="grid w-full max-w-sm gap-4 rounded-xl bg-card p-6 ring-1 ring-foreground/10">
        <div className="flex items-center gap-2 font-heading text-xl font-bold leading-none">
          <BrandMark />
          <span>Birdie<span className="text-primary">Atlas</span></span>
        </div>
        {children}
      </div>
    </main>
  )
}

function PinForm({ login }: { login: ReturnType<typeof useAdminMode>['login'] }) {
  const perfil = useProfileSlug()
  const tenant = useQuery({
    queryKey: ['tenant-by-slug', perfil],
    queryFn: () => apiFetch<{ name: string }>(`/tenants/by-slug/${encodeURIComponent(perfil)}`),
    staleTime: 5 * 60_000,
  })
  const [pin, setPin] = useState('')
  const [emptyError, setEmptyError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    if (!pin.trim()) {
      setEmptyError('Digite o PIN.')
      inputRef.current?.focus()
      return
    }
    setEmptyError(null)
    login.mutate(pin, { onSuccess: () => setPin('') })
  }

  const error = emptyError ?? (login.error ? login.error.message : null)

  return (
    <form onSubmit={handleSubmit} noValidate className="grid gap-4">
      <div className="grid gap-1">
        <h1 className="font-heading text-xl font-bold">Entrar como admin</h1>
        <p className="text-sm font-medium">Perfil: {tenant.data?.name ?? perfil}</p>
        <p className="text-sm text-muted-foreground">A sessão vale 12 horas neste aparelho.</p>
      </div>
      <Field label="PIN de admin" error={error} required>
        {(control) => (
          <Input
            {...control}
            type="password"
            inputMode="numeric"
            autoComplete="off"
            autoFocus
            ref={inputRef}
            value={pin}
            onChange={(e) => setPin(e.target.value)}
          />
        )}
      </Field>
      <Button type="submit" disabled={login.isPending}>
        {login.isPending ? 'Entrando...' : 'Entrar'}
      </Button>
      <div className="flex justify-center gap-4 text-sm">
        <a href={profilePath(perfil)} className="inline-flex min-h-11 items-center text-primary underline decoration-primary/60 underline-offset-4 hover:decoration-primary">Portal público</a>
        <a href="/" className="inline-flex min-h-11 items-center text-primary underline decoration-primary/60 underline-offset-4 hover:decoration-primary">Trocar perfil</a>
      </div>
    </form>
  )
}
