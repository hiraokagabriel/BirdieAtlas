'use client'

import { useEffect, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import type { Paginated } from '@birdie-atlas/types'
import { apiFetch } from '@/lib/api'
import { ExportCsvButton } from '@/components/shared/export-csv-button'
import { AthletesTable } from '@/components/athlete/athletes-table'
import { Pager } from '@/components/shared/pager'
import { ErrorNotice } from '@/components/public/notices'
import { CsvImportModal } from '@/components/athlete/csv-import-modal'
import { CreateAthleteModal } from '@/components/athlete/create-athlete-modal'
import { Upload, UserPlus } from 'lucide-react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { GuestsPanel } from '@/components/athlete/guests-panel'
import { TrashPanel } from '@/components/athlete/trash-panel'
import { BulkActionsBar } from '@/components/athlete/bulk-actions-bar'
import { athletesQuery, DEFAULT_FILTERS, type AthleteFilters } from '@/lib/athlete-admin'
import { useClubOptions } from '@/hooks/use-club-options'

export type AthleteRow = {
  id: string
  publicCode: number
  name: string
  gender: 'M' | 'F'
  birthYear: number | null
  nationality: string
  active: boolean
  clubId: string | null
  clubName: string | null
  affiliationStart: string | null
}

export function AthletesView() {
  const [importOpen, setImportOpen] = useState(false)
  const [createOpen, setCreateOpen] = useState(false)

  const [search, setSearch] = useState('')
  const [filters, setFilters] = useState<AthleteFilters>(DEFAULT_FILTERS)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const clubs = useClubOptions()

  // A busca só vira filtro depois de um respiro; qualquer filtro novo volta para a primeira página.
  useEffect(() => {
    const timer = setTimeout(() => setFilters((f) => (f.search === search.trim() ? f : { ...f, search: search.trim(), page: 1 })), 250)
    return () => clearTimeout(timer)
  }, [search])
  const changeFilters = (patch: Partial<AthleteFilters>) => setFilters((f) => ({ ...f, ...patch, page: patch.page ?? 1 }))

  const { data, isLoading, error } = useQuery<Paginated<AthleteRow>>({
    queryKey: ['athletes', 'admin', filters],
    queryFn: () => apiFetch(`/athletes?${athletesQuery(filters)}`),
    placeholderData: keepPreviousData,
  })

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Atletas</h2>
          <p className="text-muted-foreground">Gerencie os atletas filiados à federação.</p>
        </div>
        <div className="flex flex-wrap items-start gap-2">
          <ExportCsvButton path="/athletes/export.csv" fallbackName="atletas.csv" label="Exportar atletas" />
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-border text-sm font-medium hover:bg-muted transition-colors"
          >
            <Upload className="w-4 h-4" aria-hidden="true" />
            Importar CSV
          </button>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors"
          >
            <UserPlus className="w-4 h-4" aria-hidden="true" />
            Novo atleta
          </button>
        </div>
      </div>

      <Tabs defaultValue="registered">
        <TabsList aria-label="Tipo de atleta">
          <TabsTrigger value="registered">Cadastrados</TabsTrigger>
          <TabsTrigger value="guests">Avulsos</TabsTrigger>
          <TabsTrigger value="trash">Lixeira</TabsTrigger>
        </TabsList>
        <TabsContent value="registered" className="space-y-6 pt-4">
      {error && !data ? (
        <ErrorNotice>Não foi possível carregar os atletas: {error.message}</ErrorNotice>
      ) : isLoading || !data ? (
        <div role="status" className="text-sm text-muted-foreground p-8">Carregando...</div>
      ) : (
        <>
          <AthletesTable
            athletes={data.data}
            total={data.pagination.total}
            search={search}
            onSearchChange={setSearch}
            filters={filters}
            onFiltersChange={changeFilters}
            clubs={clubs.data ?? []}
            selected={selected}
            onSelectedChange={setSelected}
          />
          <Pager pagination={data.pagination} onPageChange={(page) => changeFilters({ page })} />
          <BulkActionsBar ids={[...selected]} onClear={() => setSelected(new Set())} />
        </>
      )}
        </TabsContent>
        <TabsContent value="guests" className="pt-4">
          <GuestsPanel />
        </TabsContent>
        <TabsContent value="trash" className="pt-4">
          <TrashPanel />
        </TabsContent>
      </Tabs>

      <CsvImportModal open={importOpen} onClose={() => setImportOpen(false)} />
      <CreateAthleteModal open={createOpen} onClose={() => setCreateOpen(false)} />
    </div>
  )
}
