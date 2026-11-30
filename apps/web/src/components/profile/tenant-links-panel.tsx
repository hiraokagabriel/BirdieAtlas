'use client'

import { useId, useState, type ReactNode } from 'react'
import { Plus } from 'lucide-react'
import { ApiError } from '@/lib/api'
import { useProfileSlug } from '@/lib/use-profile-slug'
import {
  useTenantLinkActions,
  useTenantLinks,
  useTenantOptions,
  type TenantLink,
} from '@/hooks/use-tenant-links'
import { useToast } from '@/hooks/use-toast'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { EmptyNotice, ErrorNotice } from '@/components/public/notices'
import { ROWS } from '@/components/public/rows'

const LINK_ERRORS: Record<string, string> = {
  TENANT_LINK_CYCLE: 'Este vínculo criaria um ciclo entre perfis.',
  TENANT_LINK_EXISTS: 'Já existe um vínculo com este perfil.',
}

interface Confirm {
  id: string
  title: string
  description: string
  action: string
}

function Row({ name, note, children }: { name: ReactNode; note?: string; children?: ReactNode }) {
  return (
    <li className="flex min-h-14 flex-wrap items-center justify-between gap-2 px-4 py-2">
      <span className="min-w-0">
        <span className="block break-words font-semibold">{name}</span>
        {note && <span className="block text-xs text-muted-foreground">{note}</span>}
      </span>
      <span className="flex shrink-0 gap-2">{children}</span>
    </li>
  )
}

function Group({ title, empty, children }: { title: string; empty: string; children: ReactNode[] }) {
  const headingId = useId()
  return (
    <section className="space-y-2 pt-2" aria-labelledby={headingId}>
      <h3 id={headingId} className="text-base font-semibold">{title}</h3>
      {children.length === 0 ? <p className="text-sm text-muted-foreground">{empty}</p> : <ul className={ROWS}>{children}</ul>}
    </section>
  )
}

export function TenantLinksPanel() {
  const perfil = useProfileSlug()
  const { toast } = useToast()
  const links = useTenantLinks()
  const tenants = useTenantOptions()
  const { propose, accept, revoke } = useTenantLinkActions()
  const [linkOpen, setLinkOpen] = useState(false)
  const [childId, setChildId] = useState('')
  const [fieldError, setFieldError] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<Confirm | null>(null)

  const all = links.data ?? []
  const children = all.filter((l) => l.parent.slug === perfil)
  const parents = all.filter((l) => l.child.slug === perfil && l.status === 'accepted')
  const received = all.filter((l) => l.child.slug === perfil && l.status === 'pending')

  const linkedSlugs = new Set(all.flatMap((l) => [l.parent.slug, l.child.slug]))
  const options = (tenants.data ?? []).filter((t) => t.slug !== perfil && !linkedSlugs.has(t.slug))

  const fail = (err: Error) =>
    toast({ variant: 'destructive', title: 'Não foi possível concluir', description: err.message })

  const closeLink = (open: boolean) => {
    setLinkOpen(open)
    if (!open) {
      setChildId('')
      setFieldError(null)
    }
  }

  const submitLink = () => {
    setFieldError(null)
    propose.mutate(childId, {
      onSuccess: () => {
        closeLink(false)
        toast({ title: 'Pedido de vínculo enviado' })
      },
      onError: (err) =>
        setFieldError((err instanceof ApiError && err.code && LINK_ERRORS[err.code]) || err.message),
    })
  }

  const ask = (link: TenantLink, title: string, description: string, action: string) =>
    setConfirm({ id: link.id, title, description, action })

  const run = () => {
    if (!confirm) return
    revoke.mutate(confirm.id, {
      onSuccess: () => {
        setConfirm(null)
        toast({ title: 'Vínculo atualizado' })
      },
      onError: (err) => {
        setConfirm(null)
        fail(err)
      },
    })
  }

  const receivedGroup = (
    <Group title="Pedidos recebidos" empty="Nenhum pedido recebido.">
      {received.map((l) => (
        <Row
          key={l.id}
          name={
            <>
              {l.parent.name}
              <span className="font-normal text-muted-foreground"> quer exibir os torneios públicos deste perfil no próprio portal.</span>
            </>
          }
        >
          <Button
            disabled={accept.isPending}
            onClick={() => accept.mutate(l.id, { onSuccess: () => toast({ title: 'Vínculo aceito' }), onError: fail })}
          >
            Aceitar
          </Button>
          <Button
            variant="outline"
            onClick={() => ask(l, 'Recusar pedido', `Recusar o pedido de ${l.parent.name}?`, 'Recusar')}
          >
            Recusar
          </Button>
        </Row>
      ))}
    </Group>
  )

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl">Perfil</h2>
          <p className="text-sm text-muted-foreground">Vínculos entre este perfil e outros.</p>
        </div>
        <Button onClick={() => setLinkOpen(true)} disabled={links.isPending}>
          <Plus aria-hidden="true" />
          Vincular perfil filho
        </Button>
      </div>

      {links.isError ? (
        <div className="space-y-2">
          <ErrorNotice>Não foi possível carregar os vínculos: {links.error.message}.</ErrorNotice>
          <Button variant="outline" onClick={() => void links.refetch()}>
            Tentar de novo
          </Button>
        </div>
      ) : links.isPending ? (
        <div role="status" aria-busy="true" className="space-y-6">
          <span className="sr-only">Carregando vínculos…</span>
          {[0, 1].map((g) => (
            <div key={g} className="space-y-2 pt-2">
              <Skeleton className="h-5 w-32" />
              <div className={ROWS}>
                {[0, 1].map((i) => (
                  <div key={i} className="flex h-14 items-center justify-between gap-2 px-4">
                    <Skeleton className="h-4 w-48" />
                    <Skeleton className="h-9 w-24" />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : all.length === 0 ? (
        <div role="status">
          <EmptyNotice>
            Um vínculo liga este perfil a outro: o perfil pai exibe os torneios públicos do filho. Use “Vincular perfil filho” para propor o primeiro.
          </EmptyNotice>
        </div>
      ) : (
        <div className="space-y-6">
          {received.length > 0 && receivedGroup}
          <Group title="Perfis filhos" empty="Nenhum perfil filho. Use “Vincular perfil filho” para propor.">
            {children.map((l) => (
              <Row key={l.id} name={l.child.name} note={l.status === 'pending' ? 'Aguardando aceite' : undefined}>
                <Button
                  variant="outline"
                  onClick={() =>
                    l.status === 'pending'
                      ? ask(l, 'Cancelar pedido', `Cancelar o pedido de vínculo com ${l.child.name}?`, 'Cancelar pedido')
                      : ask(l, 'Revogar vínculo', `${l.child.name} deixa de aparecer neste perfil. Revogar o vínculo?`, 'Revogar')
                  }
                >
                  {l.status === 'pending' ? 'Cancelar pedido' : 'Revogar'}
                </Button>
              </Row>
            ))}
          </Group>
          <Group title="Perfis pai" empty="Nenhum perfil pai. Um perfil pai exibe seus torneios públicos; ele propõe e você aceita aqui.">
            {parents.map((l) => (
              <Row key={l.id} name={l.parent.name}>
                <Button
                  variant="outline"
                  onClick={() => ask(l, 'Revogar vínculo', `${l.parent.name} deixa de exibir seus torneios. Revogar o vínculo?`, 'Revogar')}
                >
                  Revogar
                </Button>
              </Row>
            ))}
          </Group>
          {received.length === 0 && receivedGroup}
        </div>
      )}

      <Dialog open={linkOpen} onOpenChange={closeLink}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Vincular perfil filho</DialogTitle>
            <DialogDescription>O perfil escolhido precisa aceitar o pedido.</DialogDescription>
          </DialogHeader>
          <Field
            label="Perfil filho"
            required
            error={fieldError ?? (tenants.isError ? tenants.error.message : undefined)}
            hint={!tenants.isPending && !tenants.isError && options.length === 0 ? 'Não há perfis disponíveis para vincular.' : undefined}
          >
            {(control) => (
              <Select value={childId} onValueChange={setChildId} disabled={tenants.isPending}>
                <SelectTrigger {...control}>
                  <SelectValue placeholder="Selecione um perfil" />
                </SelectTrigger>
                <SelectContent>
                  {options.map((t) => (
                    <SelectItem key={t.id} value={t.id}>
                      {t.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </Field>
          {tenants.isError && (
            <Button type="button" variant="outline" onClick={() => void tenants.refetch()}>
              Tentar de novo
            </Button>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => closeLink(false)}>
              Cancelar
            </Button>
            <Button onClick={submitLink} disabled={!childId || propose.isPending}>
              {propose.isPending ? 'Enviando…' : 'Enviar pedido'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={confirm !== null} onOpenChange={(o) => !o && setConfirm(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{confirm?.title}</DialogTitle>
            <DialogDescription>{confirm?.description}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirm(null)}>
              Voltar
            </Button>
            <Button variant="destructive" onClick={run} disabled={revoke.isPending}>
              {confirm?.action}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
