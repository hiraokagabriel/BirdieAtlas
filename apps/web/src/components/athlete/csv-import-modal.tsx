'use client'

import { useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiFetch } from '@/lib/api'
import { Upload, Download, CheckCircle2, AlertCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { ChoiceGroup } from '@/components/ui/choice-group'
import { fetchImportCandidates, type ImportCandidate, type ImportPerson } from '@/hooks/use-import-candidates'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

type CsvRow = Record<string, string>

type ImportResult = {
  total: number
  created: number
  imported: number
  failed: number
  createdNames: string[]
  errors: { row: number; reason: string }[]
}

const CODE_RE = /^[1-9]\d{5}$/
const NEW = 'new'

// Só consulta outros perfis para linhas com código válido ou nome + ano de 4 dígitos.
function toPerson(row: CsvRow): ImportPerson | null {
  const code = row.code?.trim() ?? ''
  if (CODE_RE.test(code)) return { code }
  const name = row.name?.trim() ?? ''
  const year = row.birthYear?.trim() ?? ''
  if (name && /^\d{4}$/.test(year)) return { name, birthYear: Number(year) }
  return null
}

async function findCandidates(rows: CsvRow[]): Promise<ImportCandidate[][]> {
  const people = rows.map(toPerson)
  const found = await fetchImportCandidates(people.filter((p): p is ImportPerson => p !== null))
  let k = 0
  return people.map((p) => (p ? (found[k++] ?? []) : []))
}

// Faz parse de uma string CSV simples (sem deps externas)
function parseCsv(text: string): CsvRow[] {
  const lines = text.trim().split('\n').map((l) => l.replace(/\r/g, ''))
  if (lines.length < 2) return []
  const headers = lines[0].split(',')
  return lines.slice(1).map((line) => {
    const values = line.split(',')
    return Object.fromEntries(headers.map((h, i) => [h.trim(), (values[i] ?? '').trim()]))
  })
}

// Gera e faz download de um CSV template
function downloadTemplate() {
  const content = 'name,gender,birthYear,nationality,code\nJoão Silva,M,1995,BR,\nMaria Santos,F,,BR,123456'
  const blob = new Blob([content], { type: 'text/csv' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'template-atletas.csv'
  a.click()
  URL.revokeObjectURL(url)
}

interface Props {
  open: boolean
  onClose: () => void
}

export function CsvImportModal({ open, onClose }: Props) {
  const queryClient = useQueryClient()
  const fileRef = useRef<HTMLInputElement>(null)
  const [rows, setRows] = useState<CsvRow[]>([])
  const [fileName, setFileName] = useState('')
  const [result, setResult] = useState<ImportResult | null>(null)

  const [choices, setChoices] = useState<Record<number, string>>({})

  const candidatesQuery = useQuery({
    // Sem refetch ao voltar à janela: as escolhas sumiriam e o foco do teclado se perderia.
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    queryKey: ['csv-import-candidates', rows],
    queryFn: () => findCandidates(rows),
    enabled: rows.length > 0 && !result,
  })
  const found = (candidatesQuery.data ?? [])
    .map((candidates, index) => ({ candidates, index }))
    .filter((f) => f.candidates.length > 0)
  // Padrão: exatamente 1 candidato já vem marcado para importar.
  const choiceOf = (index: number, candidates: ImportCandidate[]) =>
    choices[index] ?? (candidates.length === 1 ? candidates[0].id : NEW)

  const importMutation = useMutation({
    mutationFn: (data: CsvRow[]) =>
      apiFetch<ImportResult>('/athletes/import-csv', { method: 'POST', json: data }),
    onSuccess: (data) => {
      setResult(data)
      queryClient.invalidateQueries({ queryKey: ['athletes'] })
    },
  })

  function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    setFileName(file.name)
    setResult(null)
    setChoices({})
    const reader = new FileReader()
    reader.onload = (ev) => {
      const text = ev.target?.result as string
      setRows(parseCsv(text))
    }
    reader.readAsText(file, 'UTF-8')
  }

  function handleClose() {
    setRows([])
    setFileName('')
    setResult(null)
    setChoices({})
    importMutation.reset()
    if (fileRef.current) fileRef.current.value = ''
    onClose()
  }

  function submit() {
    const payload = rows.map((row, index) => {
      const rest = Object.fromEntries(Object.entries(row).filter(([k]) => k !== 'code'))
      const choice = choiceOf(index, candidatesQuery.data?.[index] ?? [])
      return choice === NEW ? rest : { ...rest, sourceAthleteId: choice }
    })
    importMutation.mutate(payload)
  }

  const previewHeaders = rows[0] ? Object.keys(rows[0]) : []
  const previewRows = rows.slice(0, 5)

  return (
    <Dialog open={open} onOpenChange={(next) => !next && handleClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Importar atletas via CSV</DialogTitle>
          <DialogDescription>
            Colunas obrigatórias: <code className="rounded bg-muted px-1">name</code>, <code className="rounded bg-muted px-1">gender</code> (M ou F).
          </DialogDescription>
        </DialogHeader>

        <div className="min-w-0 space-y-4">
          <Button type="button" variant="ghost" size="sm" onClick={downloadTemplate} className="-ml-2">
            <Download aria-hidden="true" />
            Baixar template CSV
          </Button>

          {/* Upload: o <input> real fica dentro do rótulo; o foco aparece na área inteira. */}
          {!result && (
            <label className="block cursor-pointer rounded-xl border-2 border-dashed border-field-border p-8 text-center transition-colors hover:bg-muted/40 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring">
              <Upload className="mx-auto mb-2 size-8 text-muted-foreground" aria-hidden="true" />
              <span className="block text-sm font-medium">{fileName || 'Clique para selecionar o arquivo CSV'}</span>
              <span className="mt-1 block text-xs text-muted-foreground">Apenas arquivos .csv</span>
              <input ref={fileRef} type="file" accept=".csv" className="sr-only" onChange={handleFile} />
            </label>
          )}

          {rows.length > 0 && !result && (
            <div className="min-w-0 space-y-2">
              <p className="text-xs font-medium text-muted-foreground">
                Pré-visualização: {rows.length} linha{rows.length !== 1 ? 's' : ''} detectada{rows.length !== 1 ? 's' : ''}
                {rows.length > 5 ? ' (mostrando as primeiras 5)' : ''}
              </p>
              <div tabIndex={0} role="region" aria-label="Pré-visualização do CSV" className="max-h-48 max-w-full min-w-0 overflow-auto rounded-lg border border-border">
                <table className="w-full text-xs">
                  <caption className="sr-only">Primeiras linhas do arquivo CSV</caption>
                  <thead>
                    <tr className="border-b border-border bg-muted/40">
                      {previewHeaders.map((h) => (
                        <th key={h} scope="col" className="px-3 py-2 text-left font-medium text-muted-foreground">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {previewRows.map((row, i) => (
                      <tr key={i}>
                        {previewHeaders.map((h) => (
                          <td key={h} className="px-3 py-1.5 text-foreground">{row[h] || '—'}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {rows.length > 0 && !result && (
            <div aria-live="polite" className="space-y-3">
              {candidatesQuery.isLoading && <Skeleton className="h-14 w-full" />}
              {!candidatesQuery.isLoading && candidatesQuery.isError && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm text-destructive">
                    Não foi possível procurar em outros perfis. Você ainda pode importar o arquivo.
                  </p>
                  <Button type="button" variant="outline" disabled={candidatesQuery.isFetching} onClick={() => candidatesQuery.refetch()}>
                    Tentar de novo
                  </Button>
                </div>
              )}
              {!candidatesQuery.isLoading && found.length > 0 && (
                <section className="space-y-3">
                  <h3 className="text-lg font-semibold">Encontrados em outros perfis ({found.length})</h3>
                  {found.map(({ candidates, index }) => (
                    <ChoiceGroup
                      key={index}
                      legend={`Linha ${index + 2}: ${rows[index].name || 'sem nome'}`}
                      value={choiceOf(index, candidates)}
                      onChange={(v) => setChoices((c) => ({ ...c, [index]: v }))}
                      disabled={importMutation.isPending}
                      options={[
                        ...candidates.map((c) => ({
                          value: c.id,
                          label: `Usar o cadastro de ${c.tenantName} (código ${c.publicCode})`,
                        })),
                        { value: NEW, label: 'Cadastrar como novo' },
                      ]}
                    />
                  ))}
                </section>
              )}
            </div>
          )}

          {importMutation.isError && (
            <p role="alert" className="text-xs font-medium text-destructive">
              Não foi possível importar: {importMutation.error.message}
            </p>
          )}

          {result && (
            <div role="status" className="space-y-3">
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-1.5 text-success">
                  <CheckCircle2 className="size-4" aria-hidden="true" />
                  <span className="text-sm font-semibold">
                    {result.created} importado{result.created !== 1 ? 's' : ''}
                    {result.imported > 0 && ` (${result.imported} vindo${result.imported !== 1 ? 's' : ''} de outro perfil)`}
                  </span>
                </div>
                {result.failed > 0 && (
                  <div className="flex items-center gap-1.5 text-destructive">
                    <AlertCircle className="size-4" aria-hidden="true" />
                    <span className="text-sm font-semibold">{result.failed} com erro</span>
                  </div>
                )}
              </div>
              {result.errors.length > 0 && (
                <ul className="max-h-40 space-y-1 overflow-auto rounded-lg border border-destructive/30 bg-destructive/10 p-3">
                  {result.errors.map((err) => (
                    <li key={err.row} className="text-xs text-destructive">
                      <span className="font-semibold">Linha {err.row}:</span> {err.reason}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={handleClose}>
            {result ? 'Fechar' : 'Cancelar'}
          </Button>
          {rows.length > 0 && !result && (
            <Button type="button" onClick={submit} disabled={importMutation.isPending || candidatesQuery.isFetching}>
              {importMutation.isPending ? 'Importando...' : `Importar ${rows.length} atleta${rows.length !== 1 ? 's' : ''}`}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
