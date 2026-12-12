'use client'

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { DemoBracket, DemoPodium, DemoRanking, DemoScore, DemoSearch } from '@/components/landing/about-demos'
import { LandingVideo } from '@/components/landing/landing-video'
import { useWideScreen } from '@/hooks/use-wide-screen'

// Guia "Como usar o modo público" (docs/PLANO_LANDING.md, 5.2.1). Só a aba ativa monta (Radix), então só o vídeo dela é requisitado.
// Sem os arquivos de vídeo, `LandingVideo` cai no `fallback` animado. Abaixo de `md` o vídeo nem monta (o texto da gravação fica ilegível): só o fallback, e nada é baixado.

const CAPTION = 'Exemplo com dados fictícios'
const fallback = (demo: React.ReactNode) => <div className="w-full max-w-md">{demo}</div>
const video = (wide: boolean, name: string, label: string, demo: React.ReactNode) =>
  wide ? <LandingVideo name={name} label={label} caption={CAPTION} className="max-w-3xl" fallback={fallback(demo)} /> : fallback(demo)

const TOPICS = [
  {
    value: 'busca',
    title: 'Buscar um atleta',
    text: 'Procure pelo nome ou pelo código do atleta e toque no resultado para ver o perfil, as inscrições e os jogos.',
    demo: (wide: boolean) => video(wide, 'publico-busca', 'Demonstração: buscar um atleta pelo nome', <DemoSearch />),
  },
  {
    value: 'chave',
    title: 'Ver a chave e os jogos',
    text: 'Abra um torneio para ver a chave, os horários e as quadras. Toque num jogo para ver o placar e os detalhes.',
    demo: (wide: boolean) => video(wide, 'publico-chave', 'Demonstração: abrir a chave e os jogos de um torneio', <DemoBracket />),
  },
  {
    value: 'ao-vivo',
    title: 'Acompanhar ao vivo',
    text: 'Quando há jogo rolando, o atalho "Ao vivo agora" leva direto ao placar, atualizado ponto a ponto e sem cadastro.',
    demo: (wide: boolean) => video(wide, 'publico-ao-vivo', 'Demonstração: acompanhar um jogo ao vivo', <DemoScore />),
  },
  {
    value: 'ranking',
    title: 'Ranking e pódio',
    text: 'Veja quem lidera o ranking e o pódio de cada categoria. Os pontos somam os resultados de todos os torneios.',
    demo: () => (
      <div className="grid gap-4 md:grid-cols-2">
        <DemoRanking />
        <DemoPodium />
      </div>
    ),
  },
]

export function PublicGuide() {
  const wide = useWideScreen()
  return (
    <section aria-labelledby="landing-guia-titulo" className="w-full max-w-3xl space-y-4">
      <h2 id="landing-guia-titulo" className="text-2xl">Como usar o modo público</h2>
      <Tabs defaultValue={TOPICS[0]!.value}>
        <TabsList aria-label="Tópicos do guia">
          {TOPICS.map((t) => (
            <TabsTrigger key={t.value} value={t.value}>{t.title}</TabsTrigger>
          ))}
        </TabsList>
        {TOPICS.map((t) => (
          <TabsContent key={t.value} value={t.value}>
            <p className="max-w-xl text-muted-foreground">{t.text}</p>
            {t.demo(wide)}
          </TabsContent>
        ))}
      </Tabs>
    </section>
  )
}
