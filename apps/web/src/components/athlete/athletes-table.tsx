'use client'

import { formatDate } from '@/lib/format'
import { useState } from 'react'
import type { AthleteRow } from './athletes-view'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { ChoiceGroup } from '@/components/ui/choice-group'
import { Button } from '@/components/ui/button'
import { activeFilterCount, DEFAULT_FILTERS, type AthleteFilters, type SortKey, type StatusFilter } from '@/lib/athlete-admin'
import type { ClubOption } from '@/hooks/use-club-options'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { AthleteSheet } from './athlete-sheet'
import { Search } from 'lucide-react'
import { Users } from '@/components/icons/ba'
import { ageFromBirthYear } from '@/lib/birth-year'

const genderLabel = { M: 'Masculino', F: 'Feminino' }

function getInitials(name: string): string {
  return name.split(' ').slice(0, 2).map((n) => n[0]).join('').toUpperCase()
}

export type GenderFilter = 'all' | 'M' | 'F'

const GENDER_FILTERS = [
  { value: 'all', label: 'Todos' },
  { value: 'M', label: genderLabel.M },
  { value: 'F', label: genderLabel.F },
] as const

interface AthletesTableProps {
  athletes: AthleteRow[]
  total: number
  /** Texto da caixa de busca (atualiza a cada tecla; `filters.search` só muda depois do atraso). */
  search: string
  onSearchChange: (value: string) => void
  filters: AthleteFilters
  onFiltersChange: (patch: Partial<AthleteFilters>) => void
  clubs: readonly ClubOption[]
  selected: ReadonlySet<string>
  onSelectedChange: (next: Set<string>) => void
}

const STATUS_OPTIONS = [
  { value: 'all', label: 'Todos' },
  { value: 'active', label: 'Ativos' },
  { value: 'inactive', label: 'Inativos' },
] as const

const SELECT_CLASS = 'h-(--control-h) min-w-0 max-w-full rounded-md border border-field-border bg-background px-2.5 text-sm'

// Busca e filtros rodam no servidor: a tabela só mostra a página recebida.
export function AthletesTable({
  athletes: filtered, total, search, onSearchChange, filters, onFiltersChange, clubs, selected, onSelectedChange,
}: AthletesTableProps) {
  const genderFilter = filters.gender
  const onGenderFilterChange = (gender: GenderFilter) => onFiltersChange({ gender })
  const pageIds = filtered.map((a) => a.id)
  const allSelected = pageIds.length > 0 && pageIds.every((id) => selected.has(id))
  const toggle = (id: string) => {
    const next = new Set(selected)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    onSelectedChange(next)
  }
  const toggleAll = () => {
    const next = new Set(selected)
    for (const id of pageIds) {
      if (allSelected) next.delete(id)
      else next.add(id)
    }
    onSelectedChange(next)
  }
  const [selectedAthlete, setSelectedAthlete] = useState<AthleteRow | null>(null)
  return (
    <>
      {/* Filters */}
      <div className="flex items-center gap-3 flex-wrap">
        <div className="relative flex-1 min-w-60">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
          <Input
            type="search"
            aria-label="Buscar atletas por nome ou código"
            placeholder="Nome ou código"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            className="pl-9"
          />
        </div>
        <ChoiceGroup
          legend="Filtrar por gênero"
          hideLegend
          options={GENDER_FILTERS}
          value={genderFilter}
          onChange={onGenderFilterChange}
          optionClassName="px-3 py-1 text-xs font-semibold"
        />
        <div role="status" className="flex items-center gap-1.5 text-sm text-muted-foreground ml-auto">
          <Users className="w-4 h-4" aria-hidden="true" />
          <span>{total} atleta{total !== 1 ? 's' : ''}</span>
        </div>
      </div>

      <div className="flex items-center gap-3 flex-wrap">
        <ChoiceGroup
          legend="Filtrar por situação"
          hideLegend
          options={STATUS_OPTIONS}
          value={filters.status}
          onChange={(status: StatusFilter) => onFiltersChange({ status })}
          optionClassName="px-3 py-1 text-xs font-semibold"
        />
        <label className="flex max-w-full items-center gap-2 text-sm">
          <span className="text-muted-foreground">Clube</span>
          <select className={SELECT_CLASS} value={filters.clubId} onChange={(e) => onFiltersChange({ clubId: e.target.value })}>
            <option value="">Todos</option>
            <option value="none">Sem clube</option>
            {clubs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label className="flex max-w-full items-center gap-2 text-sm">
          <span className="text-muted-foreground">Ordem</span>
          <select className={SELECT_CLASS} value={filters.sort} onChange={(e) => onFiltersChange({ sort: e.target.value as SortKey })}>
            <option value="name">Nome</option>
            <option value="recent">Mais recentes</option>
          </select>
        </label>
        <label className="flex max-w-full items-center gap-2 text-sm">
          <input type="checkbox" className="size-6" checked={filters.missingBirthYear} onChange={(e) => onFiltersChange({ missingBirthYear: e.target.checked })} />
          Sem ano de nascimento
        </label>
        {activeFilterCount(filters) > 0 && (
          <Button type="button" variant="outline" size="sm" onClick={() => onFiltersChange({ gender: DEFAULT_FILTERS.gender, status: DEFAULT_FILTERS.status, clubId: '', missingBirthYear: false, sort: 'name' })}>
            Limpar filtros
          </Button>
        )}
      </div>

      {/* Table */}
      <div className="rounded-xl border border-border overflow-hidden">
        <Table label="Lista de atletas">
          <caption className="sr-only">Atletas filiados à federação. Ative o nome para abrir os detalhes.</caption>
          <TableHeader>
            <TableRow className="bg-muted/40">
              <TableHead className="w-10">
                <input type="checkbox" className="size-6" aria-label="Selecionar todos desta página" checked={allSelected} onChange={toggleAll} />
              </TableHead>
              <TableHead>Código</TableHead>
              <TableHead>Atleta</TableHead>
              <TableHead>Gênero</TableHead>
              <TableHead className="hidden md:table-cell">Idade</TableHead>
              <TableHead>Clube atual</TableHead>
              <TableHead className="hidden md:table-cell">Filiado desde</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="text-center py-12 text-muted-foreground">
                  Nenhum atleta encontrado.
                </TableCell>
              </TableRow>
            ) : (
              filtered.map((athlete) => (
                <TableRow
                  key={athlete.id}
                  className="cursor-pointer"
                  onClick={() => setSelectedAthlete(athlete)}
                >
                  <TableCell onClick={(event) => event.stopPropagation()}>
                    <input type="checkbox" className="size-6" aria-label={`Selecionar ${athlete.name}`} checked={selected.has(athlete.id)} onChange={() => toggle(athlete.id)} />
                  </TableCell>
                  <TableCell className="text-sm tabular-nums text-muted-foreground">{athlete.publicCode}</TableCell>
                  <TableCell>
                    <div className="flex items-center gap-3">
                      <Avatar className="w-8 h-8">
                        <AvatarFallback className="text-xs bg-primary/10 text-primary font-semibold">
                          {getInitials(athlete.name)}
                        </AvatarFallback>
                      </Avatar>
                      <button
                        type="button"
                        aria-haspopup="dialog"
                        onClick={(event) => { event.stopPropagation(); setSelectedAthlete(athlete) }}
                        className="min-h-6 rounded-sm text-left outline-offset-4"
                      >
                        <span className="block font-medium text-sm">{athlete.name}</span>
                      </button>
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant="secondary" className="bg-muted text-muted-foreground">
                      {genderLabel[athlete.gender]}
                    </Badge>
                  </TableCell>
                  <TableCell className="hidden text-sm text-muted-foreground md:table-cell">{ageFromBirthYear(athlete.birthYear)}</TableCell>
                  <TableCell>
                    {athlete.clubName ? (
                      <span className="text-sm font-medium">{athlete.clubName}</span>
                    ) : (
                      <span className="text-sm text-muted-foreground">Sem clube</span>
                    )}
                  </TableCell>
                  <TableCell className="hidden text-sm text-muted-foreground md:table-cell">
                    {athlete.affiliationStart
                      ? formatDate(athlete.affiliationStart)
                      : '—'}
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant="secondary"
                      className={athlete.active ? 'bg-success/10 text-success' : 'bg-muted text-muted-foreground'}
                    >
                      {athlete.active ? 'Ativo' : 'Inativo'}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {/* Profile sheet */}
      <AthleteSheet
        athlete={selectedAthlete}
        open={!!selectedAthlete}
        onClose={() => setSelectedAthlete(null)}
      />
    </>
  )
}
