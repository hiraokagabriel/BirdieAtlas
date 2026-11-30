'use client'

import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useImportCandidates, type ImportCandidate } from '@/hooks/use-import-candidates'

interface Props {
  name: string
  birthYear: string
  code: string
  disabled?: boolean
  onImport: (candidate: ImportCandidate) => void
}

const CODE_RE = /^[1-9]d{5}$/

export function ImportSuggestions({ name, birthYear, code, disabled, onImport }: Props) {
  const { data, isLoading, isError, refetch, isFetching } = useImportCandidates({ name, birthYear, code })
  const candidates = data ?? []
  const trimmedCode = code.trim()

  return (
    <div aria-live="polite">
      {isLoading && <Skeleton className="h-14 w-full" />}
      {!isLoading && isError && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-destructive">Não foi possível procurar em outros perfis.</p>
          <Button type="button" variant="outline" disabled={isFetching} onClick={() => refetch()}>
            Tentar de novo
          </Button>
        </div>
      )}
      {!isLoading && !isError && data && candidates.length === 0 && CODE_RE.test(trimmedCode) && (
        <p className="text-sm text-muted-foreground">
          Nenhum atleta com o código {trimmedCode} em outros perfis. Confira o número ou cadastre normalmente.
        </p>
      )}
      {!isLoading && !isError && candidates.length > 0 && (
        <section className="grid gap-2">
          <h3 className="text-lg font-semibold">Já cadastrado em outro perfil</h3>
          <ul className="divide-y divide-border">
            {candidates.map((c) => (
              <li key={c.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                <div className="min-w-0 text-sm">
                  <p className="truncate font-medium">{c.name}</p>
                  <p className="text-xs text-muted-foreground">
                    Código {c.publicCode} · {c.gender === 'M' ? 'Masculino' : 'Feminino'} · {c.tenantName}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className="w-full sm:w-auto"
                  disabled={disabled}
                  aria-label={`Importar ${c.name} de ${c.tenantName}`}
                  onClick={() => onImport(c)}
                >
                  Importar
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
