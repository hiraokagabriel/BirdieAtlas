import { athletes, tenants } from './schema.js'

/**
 * Colunas de atleta que podem sair em qualquer resposta, inclusive pública.
 * O ano de nascimento fica de fora: só as rotas administrativas de atletas o devolvem.
 */
export const publicAthleteColumns = {
  id: athletes.id,
  publicCode: athletes.publicCode,
  name: athletes.name,
  gender: athletes.gender,
  nationality: athletes.nationality,
  photoUrl: athletes.photoUrl,
  active: athletes.active,
}

/** Colunas de perfil que podem sair em qualquer resposta. `adminPinHash` nunca entra aqui. */
export const publicTenantColumns = {
  id: tenants.id,
  name: tenants.name,
  slug: tenants.slug,
  type: tenants.type,
  country: tenants.country,
  logoUrl: tenants.logoUrl,
}
