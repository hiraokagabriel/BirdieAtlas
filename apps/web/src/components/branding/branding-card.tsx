'use client'

import { useState, type CSSProperties } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Check, ImagePlus, Loader2, Save, Trash2 } from 'lucide-react'
import type { TournamentBranding } from '@birdie-atlas/validators'
import { API_URL, apiFetch } from '@/lib/api'
import { blobToBase64, type CroppedImage } from '@/lib/image-crop'
import { brandTokens, DEFAULT_BRANDING, PAGE_BG, primaryProblem, type BrandMode } from '@/lib/branding'
import { Button } from '@/components/ui/button'
import { Field, FIELD_CONTROL_CLASS } from '@/components/ui/field'
import { ImageCropDialog } from './image-crop-dialog'

type Props = { tournamentId: string; branding: TournamentBranding | null | undefined; onSaved: () => void }

const HEX = /^#[0-9a-fA-F]{6}$/
const LOGO_ASPECTS = [{ label: 'Quadrado (1:1)', value: 1 }, { label: 'Horizontal (3:1)', value: 3 }, { label: 'Vertical (2:3)', value: 2 / 3 }]

/** Seletor de cor com o código hexadecimal ao lado; avisa se a cor não dá contraste suficiente no tema. */
function ColorField({ label, mode, value, onChange }: { label: string; mode: BrandMode; value: string; onChange: (value: string) => void }) {
  const valid = HEX.test(value)
  const problem = valid ? primaryProblem(value, mode) : 'Use o formato #RRGGBB.'
  return (
    <div className="space-y-1">
      <Field label={label} error={problem ?? undefined}>
        {(props) => (
          <div className="flex items-center gap-2">
            <input
              type="color"
              aria-label={`${label}: abrir seletor de cor`}
              value={valid ? value.toLowerCase() : '#000000'}
              onChange={(e) => onChange(e.target.value)}
              className="h-(--control-h) w-12 shrink-0 cursor-pointer rounded-md border border-field-border bg-transparent p-1"
            />
            <input {...props} value={value} maxLength={7} spellCheck={false} onChange={(e) => onChange(e.target.value)} className={`${FIELD_CONTROL_CLASS} font-mono`} />
          </div>
        )}
      </Field>
    </div>
  )
}

/** Prévia de um tema: fundo da página, logo, título, botão e realce com as cores derivadas. */
function Preview({ mode, primary, logo }: { mode: BrandMode; primary: string; logo: string | null }) {
  const valid = HEX.test(primary)
  const tokens = brandTokens(valid ? primary.toLowerCase() : DEFAULT_BRANDING[mode].primary, mode)
  const style = { background: PAGE_BG[mode], color: mode === 'light' ? '#16201a' : '#eef2ee', ...tokens } as CSSProperties
  return (
    <div style={style} className="space-y-2 rounded-lg border border-border p-3" role="img" aria-label={`Prévia do tema ${mode === 'light' ? 'claro' : 'escuro'}`}>
      <div className="flex items-center gap-2">
        {logo && (
          // eslint-disable-next-line @next/next/no-img-element -- logo do campeonato
          <img src={logo} alt="" className="size-8 rounded object-contain" />
        )}
        <span className="text-sm font-semibold" style={{ color: 'var(--primary)' }}>Nome do campeonato</span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-md px-3 py-1 text-xs font-medium" style={{ background: 'var(--primary)', color: 'var(--primary-foreground)' }}>Botão</span>
        <span className="rounded-md px-3 py-1 text-xs font-medium" style={{ background: 'var(--accent)', color: 'var(--accent-foreground)' }}>Realce</span>
      </div>
    </div>
  )
}

export function BrandingCard({ tournamentId, branding, onSaved }: Props) {
  const start = branding ?? DEFAULT_BRANDING
  const [light, setLight] = useState(start.light.primary)
  const [dark, setDark] = useState(start.dark.primary)
  const [logoId, setLogoId] = useState<string | null>(start.logoImageId ?? null)
  const [cropOpen, setCropOpen] = useState(false)
  const [saved, setSaved] = useState(false)

  const invalid = !HEX.test(light) || !HEX.test(dark) || !!primaryProblem(light, 'light') || !!primaryProblem(dark, 'dark')
  const logoUrl = logoId ? `${API_URL}/images/${logoId}` : null

  const save = useMutation({
    mutationFn: (body: TournamentBranding | null) => apiFetch(`/tournaments/${tournamentId}`, { method: 'PUT', json: { branding: body } }),
    onSuccess: () => { setSaved(true); onSaved() },
  })

  async function upload(image: CroppedImage) {
    const data = await blobToBase64(image.blob)
    const created = await apiFetch<{ id: string }>('/images', { method: 'POST', json: { mime: 'image/webp', data, width: image.width, height: image.height } })
    setLogoId(created.id)
    setSaved(false)
    setCropOpen(false)
  }
  const change = (setter: (v: string) => void) => (value: string) => { setter(value); setSaved(false) }

  return (
    <section aria-labelledby="setup-branding" className="space-y-4">
      <div>
        <h3 id="setup-branding" className="text-lg">Identidade visual</h3>
        <p className="text-sm text-muted-foreground">
          Cor principal e logo do campeonato, nas páginas públicas do torneio. O sistema calcula as demais cores e confere o contraste de cada tema, claro e escuro.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-3">
          <ColorField label="Cor principal (tema claro)" mode="light" value={light} onChange={change(setLight)} />
          <Preview mode="light" primary={light} logo={logoUrl} />
        </div>
        <div className="space-y-3">
          <ColorField label="Cor principal (tema escuro)" mode="dark" value={dark} onChange={change(setDark)} />
          <Preview mode="dark" primary={dark} logo={logoUrl} />
        </div>
      </div>

      <div className="space-y-2">
        <p className="text-xs font-medium">Logo</p>
        <div className="flex flex-wrap items-center gap-3">
          {logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- logo do campeonato
            <img src={logoUrl} alt="Logo atual do campeonato" className="size-16 rounded-lg border border-border bg-card object-contain" />
          ) : (
            <span className="text-sm text-muted-foreground">Nenhum logo enviado.</span>
          )}
          <Button type="button" variant="outline" size="sm" onClick={() => setCropOpen(true)}>
            <ImagePlus className="size-4" aria-hidden="true" />{logoUrl ? 'Trocar logo' : 'Enviar logo'}
          </Button>
          {logoUrl && (
            <Button type="button" variant="ghost" size="sm" onClick={() => { setLogoId(null); setSaved(false) }}>
              <Trash2 className="size-4" aria-hidden="true" />Remover logo
            </Button>
          )}
        </div>
      </div>

      {save.error && <p role="alert" className="text-sm font-medium text-destructive">{save.error.message}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" disabled={invalid || save.isPending} onClick={() => save.mutate({ light: { primary: light.toLowerCase() }, dark: { primary: dark.toLowerCase() }, logoImageId: logoId })}>
          {save.isPending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Save className="size-4" aria-hidden="true" />}Salvar identidade
        </Button>
        {branding && (
          <Button type="button" variant="outline" disabled={save.isPending} onClick={() => { setLight(DEFAULT_BRANDING.light.primary); setDark(DEFAULT_BRANDING.dark.primary); setLogoId(null); save.mutate(null) }}>
            Voltar ao visual padrão
          </Button>
        )}
        <span role="status" className="text-sm text-muted-foreground">{saved && !save.isPending && !save.error ? <span className="inline-flex items-center gap-1 text-success"><Check className="size-4" aria-hidden="true" />Salvo.</span> : ''}</span>
      </div>

      <ImageCropDialog open={cropOpen} onClose={() => setCropOpen(false)} title="Logo do campeonato" aspects={LOGO_ASPECTS} maxSide={512} onDone={upload} />
    </section>
  )
}
