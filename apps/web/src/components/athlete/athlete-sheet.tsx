'use client'

import { profilePath } from '@/lib/profile'
import { useProfileSlug } from '@/lib/use-profile-slug'
import { formatDate } from '@/lib/format'
import { useQuery } from '@tanstack/react-query'
import { apiFetch } from '@/lib/api'
import type { AthleteRow } from './athletes-view'
import {
  Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription,
} from '@/components/ui/sheet'
import { Badge } from '@/components/ui/badge'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Separator } from '@/components/ui/separator'
import { Skeleton } from '@/components/ui/skeleton'
import { ExternalLink } from 'lucide-react'
import { Building2, Calendar, MapPin } from '@/components/icons/ba'
import { ageFromBirthYear } from '@/lib/birth-year'
import Link from 'next/link'
import { GENDER_PILL } from '@/lib/discipline'

type Affiliation = {
  id: string
  clubId: string
  clubName: string
  city: string | null
  state: string | null
  startedAt: string
  endedAt: string | null
}

function getInitials(name: string) {
  return name.split(' ').slice(0, 2).map((n) => n[0]).join('').toUpperCase()
}

const genderLabel = { M: 'Masculino', F: 'Feminino' }

export function AthleteSheet({
  athlete,
  open,
  onClose,
}: {
  athlete: AthleteRow | null
  open: boolean
  onClose: () => void
}) {
  const perfil = useProfileSlug()
  const { data: affiliations, isLoading } = useQuery({
    queryKey: ['affiliations', athlete?.id],
    queryFn: () => apiFetch<Affiliation[]>(`/athletes/${athlete!.id}/affiliations`),
    enabled: !!athlete?.id,
  })

  return (
    <Sheet open={open} onOpenChange={(v) => !v && onClose()}>
      <SheetContent className="w-full sm:max-w-md overflow-y-auto">
        {athlete && (
          <>
            <SheetHeader className="pb-4">
              <div className="flex items-start gap-4">
                <Avatar className="w-14 h-14">
                  <AvatarFallback className="text-lg bg-primary/10 text-primary font-bold">
                    {getInitials(athlete.name)}
                  </AvatarFallback>
                </Avatar>
                <div className="flex-1 min-w-0">
                  <SheetTitle className="text-xl">{athlete.name}</SheetTitle>
                  <SheetDescription className="mt-0.5">
                    {athlete.clubName ?? 'Sem clube'}
                  </SheetDescription>
                  {/* Link para página pública */}
                  <Link
                    href={profilePath(perfil, `/a/${athlete.id}`)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-6 items-center gap-1 mt-2 text-xs text-primary underline underline-offset-2"
                  >
                    <ExternalLink className="w-3 h-3" />
                    Ver página pública
                    <span className="sr-only"> (abre em nova aba)</span>
                  </Link>
                </div>
              </div>
            </SheetHeader>

            <Separator />

            {/* Info */}
            <div className="px-4 py-4 space-y-3">
              <h3 className="text-[0.8125rem] font-semibold text-muted-foreground ">Informações</h3>
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-sm">
                  <Badge variant="secondary" className={GENDER_PILL[athlete.gender]}>
                    {genderLabel[athlete.gender]}
                  </Badge>
                  <Badge
                    variant="secondary"
                    className={athlete.active ? 'bg-success/10 text-success' : 'bg-muted text-muted-foreground'}
                  >
                    {athlete.active ? 'Ativo' : 'Inativo'}
                  </Badge>
                </div>
                <p className="text-sm text-muted-foreground">
                  Código <span className="font-medium tabular-nums text-foreground">{athlete.publicCode}</span>
                </p>
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Calendar className="w-3.5 h-3.5 shrink-0" />
                  {athlete.birthYear != null
                    ? `Nascido(a) em ${athlete.birthYear} (${ageFromBirthYear(athlete.birthYear)})`
                    : 'Ano de nascimento não informado'}
                </div>
              </div>
            </div>

            <Separator />

            {/* Affiliation history */}
            <div className="px-4 py-4 space-y-3">
              <h3 className="text-[0.8125rem] font-semibold text-muted-foreground ">Histórico de Filiações</h3>
              {isLoading ? (
                <div className="space-y-2">
                  {[1, 2].map((i) => <Skeleton key={i} className="h-16 w-full rounded-lg" />)}
                </div>
              ) : !affiliations?.length ? (
                <p className="text-sm text-muted-foreground">Nenhuma filiação registrada.</p>
              ) : (
                <div className="space-y-2">
                  {affiliations
                    .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime())
                    .map((aff) => (
                      <div
                        key={aff.id}
                        className={`p-3 rounded-lg border ${
                          !aff.endedAt ? 'border-primary/30 bg-primary/5' : 'border-border bg-muted/30'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Building2 className="w-4 h-4 text-muted-foreground shrink-0" />
                            <div>
                              <p className="text-sm font-medium">{aff.clubName}</p>
                              {(aff.city || aff.state) && (
                                <p className="text-xs text-muted-foreground flex items-center gap-1">
                                  <MapPin className="w-3 h-3" />
                                  {[aff.city, aff.state].filter(Boolean).join('/')}
                                </p>
                              )}
                            </div>
                          </div>
                          {!aff.endedAt && (
                            <Badge variant="secondary" className="bg-success/10 text-success text-xs shrink-0">Atual</Badge>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground mt-2">
                          {formatDate(aff.startedAt)}
                          {aff.endedAt ? ` — ${formatDate(aff.endedAt)}` : ' — presente'}
                        </p>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}
