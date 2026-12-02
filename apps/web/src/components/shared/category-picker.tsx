'use client'

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, ChevronDown, GripVertical } from 'lucide-react'
import { cn } from '@/lib/utils'
import { disciplineLabel } from '@/lib/labels'
import { disciplineShort } from '@/lib/discipline'
import { ChoiceGroup } from '@/components/ui/choice-group'
import { DisciplineIcon } from '@/components/shared/discipline-icon'

export type PickerCategory = { id: string; name: string; discipline: string }

/** A partir de quantas categorias o seletor vira grade Modalidade × Classe (abaixo disso, as pílulas bastam). */
const GRID_FROM = 9
const DISCIPLINE_ORDER = ['MS', 'WS', 'MD', 'WD', 'XD']

/** Classe da categoria: o nome sem a disciplina ("Simples Masculino Sub 17" → "Sub 17"; só a disciplina → "Geral"). */
export function categoryClass(name: string): string {
  const rest = name.replace(/^\s*(simples|duplas?|mistas?|mixed)(\s+(masculin[oa]s?|feminin[oa]s?|mistas?|mistos?))?\s*/i, '').trim()
  return rest || 'Geral'
}

interface Props {
  categories: readonly PickerCategory[]
  value: string
  onChange: (id: string) => void
  /** Conteúdo extra junto da categoria selecionada (ex.: total de inscritos). */
  extra?: (cat: PickerCategory) => ReactNode
  optionClassName?: string
  className?: string
  /** Admin: permite reordenar as classes (linhas) da grade; recebe todas as categorias na nova ordem. */
  onReorder?: (orderedIds: string[]) => void
  /** Reordenação em andamento: os controles ficam desabilitados. */
  reordering?: boolean
}

/** Ids das categorias na ordem das classes (`classes`); dentro da classe e fora da grade, a ordem atual. */
export function orderByClasses(categories: readonly PickerCategory[], classes: readonly string[]): string[] {
  const rank = (c: PickerCategory) => { const i = classes.indexOf(categoryClass(c.name)); return i < 0 ? classes.length : i }
  return categories.map((c, i) => ({ c, i })).sort((a, b) => rank(a.c) - rank(b.c) || a.i - b.i).map(({ c }) => c.id)
}

/**
 * Seletor de categoria do torneio. Até 8 categorias: pílulas. Com mais, a categoria é Modalidade × Classe, então
 * vira um botão com a categoria atual que abre uma grade (colunas = modalidades, linhas = classes; cada célula é a
 * categoria, um radio real; fecha pelo botão ou por Esc). Categoria que não cabe na grade (nome repetido na mesma célula) vai em "Outras".
 */
export function CategoryPicker({ categories, value, onChange, extra, optionClassName, className, onReorder, reordering }: Props) {
  if (categories.length < GRID_FROM) {
    return (
      <ChoiceGroup
        legend="Categoria"
        hideLegend
        className={className}
        options={categories.map((cat) => ({
          value: cat.id,
          label: cat.name,
          content: <><DisciplineIcon discipline={cat.discipline} />{cat.name}{extra?.(cat)}</>,
          labelFromContent: true,
          className: 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground',
        }))}
        value={value}
        onChange={onChange}
        optionClassName={optionClassName ?? 'px-3 text-xs font-semibold'}
      />
    )
  }
  return <CategoryGrid categories={categories} value={value} onChange={onChange} extra={extra} className={className} onReorder={onReorder} reordering={reordering} />
}

function CategoryGrid({ categories, value, onChange, extra, className, onReorder, reordering }: Omit<Props, 'optionClassName'>) {
  const [open, setOpen] = useState(false)
  const [dragged, setDragged] = useState<string | null>(null)
  const base = useId()
  const panelId = `${base}-panel`
  const buttonRef = useRef<HTMLButtonElement>(null)
  const selected = categories.find((c) => c.id === value)

  const { disciplines, classes, cell, others } = useMemo(() => {
    const cell = new Map<string, PickerCategory>()
    const others: PickerCategory[] = []
    const classes: string[] = []
    for (const c of categories) {
      const k = categoryClass(c.name)
      const key = `${k}|${c.discipline}`
      if (cell.has(key)) { others.push(c); continue }
      cell.set(key, c)
      if (!classes.includes(k)) classes.push(k)
    }
    const present = new Set(categories.map((c) => c.discipline))
    const disciplines = [...DISCIPLINE_ORDER.filter((d) => present.has(d)), ...[...present].filter((d) => !DISCIPLINE_ORDER.includes(d))]
    return { disciplines, classes, cell, others }
  }, [categories])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); buttonRef.current?.focus() } }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  // Move a classe `k` para a posição `to` e devolve todas as categorias na nova ordem.
  const moveClass = (k: string, to: number) => {
    const from = classes.indexOf(k)
    if (!onReorder || from < 0 || to < 0 || to >= classes.length || to === from) return
    const next = classes.filter((c) => c !== k)
    next.splice(to, 0, k)
    onReorder(orderByClasses(categories, next))
  }

  // A grade fica aberta ao escolher; fecha pelo botão ou por Esc.
  const choose = (id: string) => onChange(id)

  // Teclado: setas, Home e End só movem o foco (pulando células vazias); Enter ou Espaço escolhem. Assim percorrer
  // a grade não troca a categoria (e não recarrega a lista abaixo) a cada tecla.
  const moveFocus = (cat: PickerCategory, key: string): boolean => {
    const row = classes.indexOf(categoryClass(cat.name))
    const col = disciplines.indexOf(cat.discipline)
    const at = (r: number, c: number) => cell.get(`${classes[r]}|${disciplines[c]}`)
    const walk = (dr: number, dc: number) => {
      for (let r = row + dr, c = col + dc; r >= 0 && r < classes.length && c >= 0 && c < disciplines.length; r += dr, c += dc) {
        const t = at(r, c)
        if (t) return t
      }
      return undefined
    }
    const inRow = disciplines.map((_, c) => at(row, c)).filter((t): t is PickerCategory => Boolean(t))
    const target =
      key === 'ArrowDown' ? walk(1, 0)
      : key === 'ArrowUp' ? walk(-1, 0)
      : key === 'ArrowRight' ? walk(0, 1)
      : key === 'ArrowLeft' ? walk(0, -1)
      : key === 'Home' ? inRow[0]
      : key === 'End' ? inRow[inRow.length - 1]
      : undefined
    if (key !== 'ArrowDown' && key !== 'ArrowUp' && key !== 'ArrowRight' && key !== 'ArrowLeft' && key !== 'Home' && key !== 'End') return false
    if (target) document.getElementById(`${base}-${target.id}`)?.focus()
    return true
  }

  const radio = (cat: PickerCategory, visible: ReactNode, boxClass: string) => (
    <label className="block">
      <input
        type="radio"
        name={`${base}-category`}
        value={cat.id}
        checked={cat.id === value}
        onChange={() => choose(cat.id)}
        id={`${base}-${cat.id}`}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); choose(cat.id); return }
          if (moveFocus(cat, e.key)) e.preventDefault()
        }}
        aria-label={cat.name}
        className="peer sr-only"
      />
      <span
        aria-hidden="true"
        className={cn(
          'flex min-h-(--control-h) cursor-pointer items-center justify-center rounded-md border text-xs font-semibold transition-colors',
          // Contorno afastado 3 px: na célula selecionada (verde) o foco continua legível.
          'peer-focus-visible:outline-2 peer-focus-visible:outline-offset-[3px] peer-focus-visible:outline-ring',
          cat.id === value ? 'border-primary bg-primary text-primary-foreground' : 'border-field-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground',
          boxClass,
        )}
      >
        {visible}
      </span>
    </label>
  )

  return (
    <div className={cn('space-y-2', className)}>
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex min-h-(--control-h) max-w-full items-center gap-2 rounded-md border border-field-border bg-card px-3 text-sm font-semibold hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <span className="sr-only">Categoria: </span>
        {selected && <DisciplineIcon discipline={selected.discipline} />}
        <span className="truncate">{selected?.name ?? 'Escolher categoria'}</span>
        {selected && extra?.(selected)}
        <ChevronDown className={cn('size-4 shrink-0 transition-transform', open && 'rotate-180')} aria-hidden="true" />
        <span className="font-normal text-muted-foreground">· {categories.length} categorias</span>
      </button>

      {open && (
        <fieldset id={panelId} className="min-w-0 space-y-3 rounded-lg border border-border bg-card p-3">
          <legend className="sr-only">Categoria</legend>
          <div className="overflow-x-auto">
            <table className="w-fit border-separate border-spacing-1">
              <thead>
                <tr>
                  <th scope="col" className="text-left text-xs font-semibold text-muted-foreground">Classe</th>
                  {onReorder && <th scope="col"><span className="sr-only">Ordem</span></th>}
                  {disciplines.map((d) => (
                    <th key={d} scope="col" className="min-w-11 text-xs font-semibold sm:min-w-14">
                      <span className="inline-flex flex-col items-center gap-0.5" title={disciplineLabel(d)}>
                        <DisciplineIcon discipline={d} />
                        <abbr title={disciplineLabel(d)} className="no-underline">{disciplineShort(d)}</abbr>
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {classes.map((k, i) => (
                  <tr
                    key={k}
                    // Arraste com o mouse; pelo teclado, os botões subir e descer fazem o mesmo.
                    draggable={!!onReorder && !reordering}
                    onDragStart={onReorder ? (e) => { setDragged(k); e.dataTransfer.effectAllowed = 'move' } : undefined}
                    onDragOver={onReorder ? (e) => { if (dragged) e.preventDefault() } : undefined}
                    onDrop={onReorder ? (e) => { e.preventDefault(); if (dragged) moveClass(dragged, i); setDragged(null) } : undefined}
                    onDragEnd={onReorder ? () => setDragged(null) : undefined}
                    className={cn(dragged === k && 'opacity-50')}
                  >
                    <th scope="row" className="whitespace-nowrap pr-2 text-left text-sm font-semibold">
                      <span className="inline-flex items-center gap-1">
                        {onReorder && <GripVertical className="size-4 shrink-0 cursor-grab text-muted-foreground" aria-hidden="true" />}
                        {k}
                      </span>
                    </th>
                    {onReorder && (
                      <td className="whitespace-nowrap">
                        <span className="inline-flex gap-1">
                          {([['up', i - 1, ArrowUp, 'Subir'], ['down', i + 1, ArrowDown, 'Descer']] as const).map(([dir, to, Icon, verb]) => (
                            <button
                              key={dir}
                              type="button"
                              aria-label={`${verb} ${k}`}
                              disabled={reordering || to < 0 || to >= classes.length}
                              onClick={() => moveClass(k, to)}
                              className="inline-flex size-(--control-h) items-center justify-center rounded-md border border-field-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-40"
                            >
                              <Icon className="size-4" aria-hidden="true" />
                            </button>
                          ))}
                        </span>
                      </td>
                    )}
                    {disciplines.map((d) => {
                      const cat = cell.get(`${k}|${d}`)
                      return (
                        <td key={d}>
                          {cat ? radio(cat, cat.id === value ? '●' : '', '') : <span className="block text-center text-xs text-muted-foreground" aria-hidden="true">—</span>}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {others.length > 0 && (
            <div className="space-y-1">
              <p className="text-xs font-semibold text-muted-foreground">Outras</p>
              <div className="flex flex-wrap gap-2">
                {others.map((cat) => <div key={cat.id}>{radio(cat, cat.name, 'px-3')}</div>)}
              </div>
            </div>
          )}
        </fieldset>
      )}
    </div>
  )
}
