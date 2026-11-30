'use client'

import { Button } from '@/components/ui/button'
import { useImportCandidates, type ImportCandidate } from '@/hooks/use-import-candidates'

interface Props {
  name: string
  birthYear: string
  code: string
  disabled?: boolean
  onImport: (candidate: ImportCandidate) => void
}

export function ImportSuggestions({ name, birthYear, code, disabled, onImport }: Props) {
  const { data, isLoading, isError } = useImportCandidates({ name, birthYear, code })
  const candidates = data ?? []

  return (
    <div aria-live="polite">
      {isLoading && <p className="text-xs text-muted-foreground">Procurando em outros perfis…</p>}
      {!isLoading && isError && (
        <p className="text-xs text-muted-foreground">Não foi possível procurar em outros perfis.</p>
      )}
      {!isLoading && !isError && candidates.length > 0 && (
        <section className="grid gap-2 rounded-md border p-3">
          <h3 className="text-sm font-medium">Já cadastrado em outro perfil</h3>
          <ul className="grid gap-2">
            {candidates.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3">
                <div className="min-w-0 text-sm">
                  <p className="truncate font-medium">{c.name}</p>
                  <p className="text-xs text-muted-foreground">
                    Código {c.publicCode} · {c.gender === 'M' ? 'Masculino' : 'Feminino'} · {c.tenantName}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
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
