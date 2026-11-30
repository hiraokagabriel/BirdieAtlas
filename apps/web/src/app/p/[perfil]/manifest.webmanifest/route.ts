import { buildManifest } from '@/lib/manifest'
import { loadTenant } from '@/lib/public-data'

// Manifesto do perfil: instalado de dentro de /p/<perfil>, o app abre no portal dele.
export async function GET(_request: Request, { params }: { params: Promise<{ perfil: string }> }) {
  const { perfil } = await params
  const tenant = await loadTenant(perfil)
  if (!tenant) return new Response('Perfil não encontrado.', { status: 404 })
  return Response.json(buildManifest({ slug: tenant.slug, name: tenant.name }), {
    headers: { 'Content-Type': 'application/manifest+json' },
  })
}
