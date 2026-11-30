import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // O E2E (apps/e2e) builda em outra pasta para não pisar no `.next` do desenvolvimento.
  distDir: process.env.NEXT_DIST_DIR ?? ".next",

  // Em `next dev`, o Next bloqueia scripts pedidos de outra origem: sem isto, o celular que abre pelo IP da rede
  // carrega a página sem JavaScript. Lista separada por vírgula, ex.: 192.168.15.4. Não afeta `next start`.
  allowedDevOrigins: process.env.ALLOWED_DEV_ORIGINS?.split(",").map((o) => o.trim()).filter(Boolean),

  // Rotas antigas (sem perfil) vão para o perfil padrão. 307 (temporário): o destino depende do ambiente.
  async redirects() {
    const perfil = `/p/${process.env.NEXT_PUBLIC_DEFAULT_PROFILE ?? "fpb-sp"}`;
    return [
      ...["t", "a", "c", "telao"].map((prefix) => ({ source: `/${prefix}/:path*`, destination: `${perfil}/${prefix}/:path*`, permanent: false })),
      { source: "/admin", destination: `${perfil}/admin`, permanent: false },
      { source: "/admin/:path*", destination: `${perfil}/admin/:path*`, permanent: false },
      { source: "/r/:slug", destination: "/p/:slug/ranking", permanent: false },
      { source: "/r/:slug/share-image", destination: "/p/:slug/ranking/share-image", permanent: false },
    ];
  },

  async headers() {
    return [
      // Cabeçalhos de segurança em todas as rotas (o HSTS só vale quando servido por HTTPS).
      // Sem CSP completa por enquanto: o Next injeta scripts inline; frame-ancestors impede embutir o site.
      {
        source: "/:path*",
        headers: [
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
      // O service worker nunca fica em cache: uma versão nova precisa chegar na hora.
      {
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
        ],
      },
    ];
  },
};

export default nextConfig;
