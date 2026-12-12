# Plano: landing page do BirdieAtlas (02/12/2026)

Decidido com o usuário em 02/12/2026, em duas rodadas de perguntas (Q1 a Q14). Este documento é a fonte das decisões da landing page; a implementação segue [`docs/ESPECIFICACAO_COMPLETA.md`](ESPECIFICACAO_COMPLETA.md) (seção "Rotas web") e [`docs/DESIGN.md`](DESIGN.md), que devem ser atualizados no mesmo PR que entregar cada fatia.

Relação com outros planos:

- [`docs/PLANO_FEEDBACK_CLIENTE.md`](PLANO_FEEDBACK_CLIENTE.md): o item 7 de lá ("página de apresentação na raiz") foi recusado naquela forma. Esta landing page é a versão aprovada e o substitui.
- Item 5 do mesmo plano ("Administração" sai do cabeçalho público): combina com o botão "Acesso para membros" desta página. A L3 foi entregue sem o item 5, que segue aberto.

## 1. Objetivo

Uma página na raiz `/` que:

1. **Deixa quem só quer resultados sair em um clique**, sem ler nada.
2. **Leva quem administra para o próprio perfil** (escolha de perfil, depois PIN).
3. **Explica o produto a quem é de fora**, de forma concisa: o que faz, o que consegue fazer e como é feito.

Ela é direta ao ponto: textos curtos, sem depoimentos, preços ou perguntas frequentes. As animações são leves, bonitas e nunca atrapalham a leitura nem a saída rápida.

## 2. Públicos e caminhos

| Público | O que quer | Caminho na página |
|---|---|---|
| Atleta, pai, mãe, torcedor | Ver chave, placar, ranking, próximas partidas | Cartão suspenso → "Sou atleta · quero ver resultados" → busca, perfis ou "Ao vivo agora" |
| Organizador já cadastrado (federação, clube, terceirizado) | Entrar no admin do perfil | Cartão suspenso → "Acesso para membros BirdieAtlas" → escolher perfil → PIN |
| Pessoa de fora (organizador avaliando o produto) | Entender o que o software faz | Link "ou conheça o BirdieAtlas ↓" abaixo do cartão → blocos de apresentação → "Criar perfil" |

O texto dos blocos de apresentação fala com o organizador (Q3). Atletas e pais usam só o cartão.

## 3. Rotas e navegação

### 3.1 Raiz `/`

- A landing page substitui a página atual "Escolha um perfil" em `apps/web/src/app/(public)/page.tsx` (Q1).
- A lista de perfis deixa de ser a página inteira e passa a aparecer dentro do cartão suspenso, nos dois caminhos (atleta e membros).
- `metadata`: título `BirdieAtlas · Torneios de badminton do sorteio ao pódio` e descrição de uma frase sobre o produto. Imagem Open Graph: a mesma identidade das imagens de compartilhamento atuais (`lib/share-image/brand`); entregue na L6 (`app/(landing)/opengraph-image.tsx`, 1200x630).
- Continua `dynamic = 'force-dynamic'` só para os dados vivos (perfis e "Ao vivo agora"). Os blocos de apresentação são estáticos e não chamam a API.

### 3.2 Redirects existentes

- Os redirects 307 de `next.config.ts` (URLs antigas → `/p/<perfil padrão>`) não mudam. Eles não apontam para `/`, então a landing page não os afeta.
- O manifesto da raiz (`lib/manifest.ts`, sem perfil) continua com `start_url: '/'`. O app instalado pela raiz passa a abrir na landing page, que lembra a última escolha (seção 5.4) e leva direto à busca.

### 3.3 Volta à landing page (Q14)

- **Hoje:** no cabeçalho do portal público (`app/p/[perfil]/(site)/layout.tsx`), o logo "BirdieAtlas" aponta para `/` e o nome do perfil aponta para a home do perfil.
- **Decidido:**
  - O logo passa a apontar para a home do perfil (`profilePath(perfil)`).
  - Uma seta pequena e apagada "‹", colada à esquerda do logo, aponta para `/`.
- **Seta:**
  - **Visual:** ícone `ChevronLeft` (lucide), cor `text-muted-foreground`, hover `text-foreground`. Sem fundo e sem borda, para não chamar atenção.
  - **Acessibilidade:** `aria-label="Voltar à página inicial do BirdieAtlas"`. Área de toque de 44 x 44 px (`size-11`), mesmo com o ícone de 16 a 18 px. Foco visível com o anel padrão (`focus-visible:ring-2 ring-ring`).
- **Onde aparece:**
  - Só no portal público (`/p/<perfil>/...`).
  - Não aparece no telão (`/p/<perfil>/telao/...`), que não tem cabeçalho, nem no admin, que tem a própria moldura e onde "Trocar perfil" já cumpre esse papel.
  - Some na impressão (`print:hidden`), como o resto do cabeçalho.
- Navegação continua centralizada em `apps/web/src/lib/navigation.ts` quando o link for item de menu. A seta faz parte do cabeçalho, não do menu, e fica no layout.

## 4. Estrutura da página

De cima para baixo:

1. **Cabeçalho mínimo:** logo "BirdieAtlas" (sem link, porque já estamos na raiz) e o seletor de tema (`ThemeToggle`). Sem menu.
2. **Primeira dobra:** o cartão suspenso (seção 5), ancorado perto do topo (L2: não é centralizado na vertical, porque a troca de estado o faria subir), e abaixo dele o link "ou conheça o BirdieAtlas ↓".
3. **Bloco "O que faz"** (seção 6.1).
4. **Bloco "O que consegue fazer"** (seção 6.2).
5. **Bloco "Como é feito"** (seção 6.3).
6. **Chamada final** (seção 6.4).
7. **Rodapé:** "BirdieAtlas" e o ano, mais "Área do organizador", que abre o caminho de membros no cartão (seção 5.3) e rola até ele. Sem outros links.

Larguras: conteúdo em `max-w-6xl` como o resto do site. Cartão com `max-w-md` (cerca de 448 px).

## 5. Cartão suspenso (Q2, Q9, Q10, Q11, Q13)

### 5.1 Estado inicial: duas opções

- Um cartão (`bg-card`, `border-border`, `rounded-2xl`, sombra suave) centralizado na primeira dobra.
- **Conteúdo:**
  - Título curto: "Badminton do sorteio ao pódio".
  - Dois botões grandes, um em cima do outro, com altura mínima de 56 px e largura total do cartão:
    1. **"Sou atleta · quero ver resultados"**, botão primário (verde-quadra).
    2. **"Acesso para membros BirdieAtlas"**, botão de contorno (`variant="outline"`).
- Abaixo do cartão, fora dele: link de texto "ou conheça o BirdieAtlas ↓", que rola suavemente até o bloco "O que faz" (`scrollIntoView({ behavior: 'smooth' })`, ou `'auto'` com movimento reduzido) e move o foco para o título do bloco.
- **Não bloqueia a página:** não é `Dialog`, não tem fundo escurecido, não prende o foco e não impede a rolagem. É parte do fluxo da página, com um movimento de flutuação.

### 5.2 Caminho "Sou atleta"

O cartão se transforma ali mesmo, com animação (seção 7.3), em:

1. **"← voltar"** no topo, botão de texto discreto que retorna às duas opções.
2. **Busca:** campo `Field` com rótulo visível "Buscar atleta ou código" e botão "Buscar". Clubes ficam na busca do perfil: o estado vazio explica isso e destaca o link "Ver atletas e clubes no perfil". Mensagem de erro: a da API quando é 4xx, a genérica em 5xx ou rede (nova tentativa automática só nesses dois casos). A região `aria-live` leva só texto curto ("3 atletas encontrados", "Buscando…", erro); a lista fica fora dela.
   - **Decisão (L2):** a busca pública (`GET /athletes/search`) é por perfil (`X-Tenant`) e segue assim, sem endpoint novo.
     - com um único perfil, busca nele; sem perfis carregados (carregando ou erro), usa o perfil padrão;
     - com vários, os perfis aparecem na lista e a busca roda no escolhido num seletor "Buscar em" (padrão: perfil padrão);
     - o link "Ver atletas e clubes no perfil" leva a `/p/<slug>?q=`, que também busca clubes;
     - uma busca global entre perfis só vira endpoint novo se o usuário pedir.
3. **Perfis em botões:** um por perfil, com nome e tipo (Federação, Clube…), levando a `/p/<slug>`. Com mais de 6 perfis, mostra os 6 primeiros e "Ver todos" expande a lista dentro do cartão.
4. **"Ao vivo agora →"** (L2: no cliente, até 20 perfis, 4 perfis por vez, uma consulta de torneios em andamento por perfil e uma de partidas por torneio, parando no primeiro achado; os perfis vêm do servidor e o resultado fica em cache de 60 s no TanStack Query; vira endpoint agregado `GET /live/now` se o número de perfis passar de 20 ou a varredura ficar lenta; o espaço do atalho é reservado, sem pular o layout): aparece só se algum perfil tiver torneio com partida ao vivo de verdade. Usa a mesma regra de "partida parada" do item 1 de `PLANO_FEEDBACK_CLIENTE.md` (`freshLiveMatches` em `packages/validators/src/live.ts`), para não mostrar placar congelado. Leva a `/p/<slug>/t/<torneio>`.

Estados obrigatórios (`docs/DESIGN.md` e regra do projeto):

- **Carregando:**
  - esqueleto no formato dos botões de perfil;
  - a busca já fica utilizável, sem esperar os perfis.
- **Erro ao carregar perfis:** "Não foi possível carregar os perfis." com botão "Tentar de novo". A busca continua visível.
- **Nenhum perfil:** "Nenhum perfil publicado ainda." e, para membros, "Criar perfil".
- **Sem nada ao vivo:** o atalho não aparece, sem mensagem.

### 5.2.1 Guia "Como usar o modo público" (fatia do guia do atleta)

Decisão: o caminho do atleta continua com a busca, os perfis e "Ao vivo agora" no cartão, sem atrasar a saída rápida. **Fora do cartão**, abaixo dele e na mesma coluna (`max-w-3xl`), aparece a seção "Como usar o modo público", junto com a troca de estado (animação A4: entrada subindo 16 px com opacidade em 400 ms; sem animação com movimento reduzido ou com a escolha restaurada do `localStorage`). "← voltar" remove a seção; o caminho de membros não a mostra.

- Componente `Tabs` do projeto, quatro abas (título curto, 1 frase de até 25 palavras e uma demonstração por aba): "Buscar um atleta" (vídeo `publico-busca`; fallback `DemoSearch`, campo digitando um nome e resultados aparecendo), "Ver a chave e os jogos" (`publico-chave`; fallback `DemoBracket`), "Acompanhar ao vivo" (`publico-ao-vivo`; fallback `DemoScore`) e "Ranking e pódio" (`DemoRanking` e `DemoPodium`, sem vídeo).
- Vídeos pelo `LandingVideo` (8.3): só a aba ativa monta (Radix desmonta as outras), então só o vídeo dela é requisitado (`preload="none"`). Sem capa: fallback animado. Vídeo com erro: capa e "Vídeo indisponível". **Abaixo de `md` (768 px) o vídeo nem monta** (`useWideScreen`, `matchMedia`, snapshot de servidor `false`): em 375 px o player fica com ~340 px e o texto gravado tem 3 a 4 px, então a aba mostra só o fallback animado (`DemoSearch`, `DemoBracket`, `DemoScore`) e nenhum `.webm`/`.mp4`/capa é requisitado. O guia entra com atraso de uma troca (`SWAP_S`) para não saltar enquanto o cartão cresce, com `mt-8` e centralizado como o cartão.
- Abas por teclado (setas, Home e End). Movimento reduzido: nada anima sozinho.
- Os arquivos `publico-*.{webm,mp4,webp}` em `public/landing` são gravados à parte; sem eles a página não quebra.

### 5.3 Caminho "Acesso para membros BirdieAtlas" (Q11)

O cartão se transforma em:

1. **"← voltar"**.
2. Texto de uma linha: "Escolha o seu perfil para entrar no painel."
3. **Lista de perfis** (mesma fonte e estados da seção 5.2), cada um levando a `/p/<slug>/admin`, onde aparece a tela de PIN que já existe (`AdminPinGate`).
4. No fim, separado por uma linha: **"Criar perfil"**, que abre o `CreateProfileDialog` existente (PIN mestre, só com `ADMIN_PIN`).

Quando a fase 6 (Better Auth) existir, esse caminho passa a levar ao login. Este documento e a especificação devem ser atualizados nesse PR.

### 5.4 Lembrar a escolha (Q13)

- Ao escolher um caminho, grava `localStorage['birdie_landing_choice'] = 'athlete' | 'member'`.
- Ao abrir `/` de novo, o cartão já abre no caminho guardado, sem a animação de entrada do cartão (a flutuação continua).
- "← voltar" apaga a escolha guardada e mostra as duas opções.
- O servidor sempre renderiza o estado inicial (`start`); o React lê o valor e restaura o caminho depois da hidratação, e a troca anima a altura do cartão. Para o `start` não piscar antes disso (flash medido pelo designer: ~40 ms em rede normal, ~2,5 s em rede lenta, CLS 0,015), um script inline síncrono no início da página (`LANDING_CHOICE_SCRIPT`, `lib/landing.ts`) lê o `localStorage` com `try/catch`, valida só `athlete` ou `member` e põe `data-landing-choice` no `<html>`. Com o atributo, o CSS (`globals.css`) deixa o conteúdo do `start` em `visibility: hidden` (continua no fluxo) e reserva a altura do estado restaurado (`reservedCardHeights`, estimada pela quantidade de perfis do servidor). **Resolvido com script inline**: depois da medição, 0 quadros com os botões do `start` visíveis e CLS 0 a 0,0004. "← voltar" remove o atributo. Sem JavaScript o script não roda e nada muda (o `<noscript>` com os links continua). O servidor só emite o script (e as alturas reservadas) com pelo menos 2 perfis carregados: com 0 ou 1 a estimativa erra por dezenas de px, então nada é escondido (comportamento antigo, flash curto aceito). Se o atributo sobrar no `<html>` sem escolha válida (storage limpo em outra aba, navegação pelo app), o efeito de restauração o remove. O projeto não usa CSP de scripts na landing, então não há `nonce`.
- Nada é enviado ao servidor. Não é cookie e não identifica ninguém.

## 6. Blocos de apresentação (Q4, Q6)

Cada bloco tem título, uma frase e uma demonstração. A frase tem no máximo 25 palavras. O texto final é revisado no PR. Abaixo, o rascunho.

### 6.1 O que faz

- **Título:** "Torneios de badminton, do sorteio ao pódio."
- **Frase:** "Inscrições, chaves, agenda, placar ao vivo e ranking num lugar só, para federações, clubes e organizadores."
- **Demonstração:** vídeo curto (seção 8) do fluxo inscrição → sorteio → chave publicada.

### 6.2 O que consegue fazer

Grade de 4 cartões (2 x 2 no computador, 1 coluna no celular), cada um com título, uma frase e uma demonstração:

1. **Chaves em 5 formatos:** eliminação simples, dupla, grupos com eliminatória, todos contra todos e suíço. Demonstração: componente real da chave (`BracketTree`) com dados fictícios, desenhando as linhas rodada por rodada.
2. **Placar ao vivo e telão:** o público acompanha ponto a ponto, no celular ou na TV do ginásio. Demonstração: componente real do placar ao vivo com um placar fictício que conta pontos sozinho.
3. **Ranking que soma tudo:** pontos por torneio, regras por nível, e o perfil pai soma os resultados dos filhos. Demonstração: componente real do ranking com 5 linhas fictícias, as posições trocando uma vez.
4. **Imagens e PDF prontos:** pódio para redes sociais e chaves para imprimir. Demonstração: vídeo curto ou imagem da imagem de pódio sendo baixada.

### 6.3 Como é feito

Quatro passos numerados, em linha no computador e em coluna no celular, que se acendem em sequência quando entram na tela:

1. **Crie o perfil** da federação, do clube ou da organização.
2. **Importe a planilha** de atletas e inscrições, ou cadastre na tela.
3. **Sorteie e publique** as chaves, com cabeças de chave.
4. **Acompanhe ao vivo** e feche o torneio com pódio e pontos.

Cada passo tem um ícone do set próprio (`components/icons/ba.tsx`) e uma frase de até 12 palavras.

### 6.4 Chamada final

- **Título:** "Pronto para o próximo torneio?"
- **Botões:**
  - "Criar perfil", primário, abre o `CreateProfileDialog`;
  - "Ver um perfil de exemplo", contorno, leva ao perfil de demonstração `/p/fpb-sp` enquanto ele existir.

## 7. Animações (Q5, Q8)

### 7.1 Biblioteca

- **Motion removido da landing (L6).** O plano original previa Motion com `LazyMotion`; a medição da seção 9 mostrou que o núcleo da biblioteca (~58 KB gz) estoura a meta de JS e de TBT, então todas as animações foram redesenhadas em **CSS** (`@keyframes` e `transition` em `globals.css`, classes `ba-*`, easing no token `--ease-landing`) com dois hooks pequenos em `hooks/use-in-view.ts` (`useReveal` e `useInView`, ambos `IntersectionObserver`). Não adicionar GSAP, Lottie, AutoAnimate nem Motion sem nova decisão.
- Revelar ao rolar (A4 a A6): o servidor entrega tudo visível; depois da hidratação só blocos abaixo da dobra recebem `data-reveal="hidden"` e passam a `shown` uma vez ao entrar na tela. Sem JavaScript, ou com `prefers-reduced-motion: reduce`, nada é escondido nem animado (o hook não age e a regra global zera transições e animações).
- A troca de estado do cartão (A3) é feita com estado do React: o conteúdo antigo sai em 125 ms (`ba-swap-out`) e o novo entra em 125 ms (`ba-swap-in`); a altura anima por `transition` em `height` medida com `ResizeObserver`.

### 7.2 Exceção ao `DESIGN.md`

O `docs/DESIGN.md` (seção "Movimento") diz: "Sem animação de entrada de página". A landing page é a única exceção aprovada. O PR da fatia L1 deve acrescentar lá:

> Exceção: a landing page (`/`) usa animações de entrada e de demonstração feitas só em CSS (sem biblioteca), até 400 ms cada (a flutuação do cartão é contínua e sutil), sempre desligadas com `prefers-reduced-motion`. Nenhuma outra página ganha animação de entrada.

### 7.3 Lista fechada de animações

| # | Onde | O quê | Duração e curva | Movimento reduzido |
|---|---|---|---|---|
| A1 | Cartão, ao carregar | Entra subindo 16 px. Sem opacidade: o `h1` (LCP) sai do servidor já visível e a página não depende de JS para mostrar o título (ajuste em L1; o plano original previa opacidade 0 a 1) | 400 ms, ease-out | Sem movimento (aparece no lugar) |
| A2 | Cartão, sempre | Flutuação: sobe e desce 4 px | 6 s por ciclo, `easeInOut`, repetição infinita | Desligada |
| A3 | Cartão, ao trocar de estado | O conteúdo antigo sai (opacidade e 8 px) e o novo entra; a altura do cartão anima (L2: `height` medido por `ResizeObserver`, porque `layout` exige `domMax` e distorce o texto) | 250 ms no total (125 ms por metade; a altura anima em 125 ms, junto da entrada) | Troca imediata, sem animar altura |
| A4 | Blocos 6.1 a 6.4, ao entrar na tela | Sobem 24 px com opacidade (`useReveal(0.3)`, uma vez) | 400 ms, ease-out | Aparecem já visíveis |
| A5 | "Como é feito" | Os 4 passos acendem um após o outro (`transition-delay` de `--i` x 120 ms) | 120 ms entre passos, 300 ms cada | Todos acesos de uma vez |
| A6 | Demonstração da chave (6.2.1) | Linhas dos conectores se desenham rodada por rodada (`stroke-dashoffset` com `pathLength=1`) | 300 ms por rodada | Chave já desenhada |
| A7 | Demonstração do placar (6.2.2) | O placar soma 1 ponto a cada 1,5 s até 21 e recomeça | Troca de número em 150 ms | Placar fixo (ex.: 21 a 17) |
| A8 | Demonstração do ranking (6.2.3) | Duas linhas trocam de posição uma vez (`transform` com `transition`) | 400 ms | Lista fixa |

Regras gerais:

- **Nada pisca, gira sem parar ou se move em paralaxe.** A2 é o único movimento contínuo.
- **A7 e A8 só rodam com o bloco visível.** Pausam fora da tela (`useInView`, `IntersectionObserver`) e com a aba em segundo plano (`document.hidden`).
- **Nenhuma animação atrasa o uso.** Os botões do cartão são clicáveis desde o primeiro quadro (A1 não bloqueia clique), e as animações não mudam a posição dos alvos de toque durante a interação.
- **Sem pulo de layout:** toda demonstração reserva altura fixa (CLS menor que 0,1).

## 8. Vídeos curtos (Q4, Q6, Q12)

### 8.1 Quais

| Arquivo | Conteúdo | Bloco |
|---|---|---|
| `landing-fluxo` | Admin: criar categoria → sortear → publicar a chave | 6.1 |
| `landing-podio` | Baixar a imagem com todos os pódios | 6.2.4 |
| `publico-busca` | Público: na `/`, "Sou atleta · quero ver resultados", escolhe o perfil, digita um nome, vê o resultado e abre a página do atleta (estatísticas) | guia do atleta |
| `publico-chave` | Público: home do perfil, abre um torneio, escolhe a categoria, vê a chave e a agenda dos jogos (rolagem suave) | guia do atleta |
| `publico-ao-vivo` | Público: página do torneio com "Ao vivo agora" e o placar subindo ponto a ponto (o operador lança os pontos pela API nos bastidores; a tela do operador não aparece) | guia do atleta |

O `landing-ao-vivo` (operador lançando pontos) foi descartado na L5: a demonstração animada do 6.2.2 basta e nenhum componente o usa.

### 8.2 Como gravar

- **Script:** `apps/e2e/scripts/record-landing-videos.ts` (fica no pacote do E2E para o web não depender de fontes do E2E no type-check e no build), rodado por `pnpm landing:videos` na raiz.
- **Ambiente:** o mesmo do E2E, com banco `birdieatlas_e2e`, API na 3201 e web na 3200. Os dados vêm pelas factories de `apps/e2e/support/factories.ts`, com um perfil inventado ("Liga Aurora de Badminton", criado por `createTenant`), torneios, local e atletas fictícios, com datas plausíveis. Nunca usa o banco `birdie_atlas` nem dados reais.
- **Gravação:** Playwright com `recordVideo`, viewport de 1280 x 720, tema claro, cursor visível. Esperas por estado (locators); as únicas pausas fixas são respiros curtos de leitura na gravação, e a rolagem é suave e só acontece quando o alvo está fora da tela. A página é gravada com `zoom` de 1,28 (equivale a um layout de 1000 px), então o vídeo continua 1280 x 720 nativo, sem upscaling, e o texto da UI fica ~28% maior (o `recordVideo` do Playwright ignora `deviceScaleFactor`, por isso o `zoom`). No celular o vídeo é ilustração: o texto continua pequeno e o texto do bloco carrega a informação.
- **Conversão:** `ffmpeg`, se instalado na máquina, para `webm` (VP9) e `mp4` (H.264), sem áudio, 30 fps, 5 a 10 s, até 1 MB cada, mais uma capa `.webp` do último quadro útil (o resultado: chave publicada, imagem dos pódios; o primeiro quadro do fluxo seria o estado vazio). Sem `ffmpeg`, o script para com mensagem clara e não gera arquivo pela metade.
- **Saída:** `apps/web/public/landing/` (`landing-fluxo.webm`, `.mp4` e `.webp`, e assim por diante), versionado no Git. Total da pasta até 4 MB.
- **Como rodar (L5, gravação pronta):** `docker compose up -d` e `ffmpeg`/`ffprobe` no PATH; depois `pnpm landing:videos` (`E2E_SKIP_BUILD=1` reaproveita o build de `.next-e2e`). O script sobe a API (3201) e o web (3200), recria o banco `birdieatlas_e2e` pelo `global-setup` do E2E, grava os dois cenários e só copia para `apps/web/public/landing/` depois de converter tudo e conferir os limites (1 MB por arquivo, 4 MB no total). Recusa banco sem "e2e" no nome, recusa porta ocupada (em 127.0.0.1, localhost e ::1) e, sem `ffmpeg`, para antes de gerar qualquer coisa. Encerra só os processos que subiu (árvore do pid), inclusive no Ctrl+C, e apaga o diretório temporário. O cursor é desenhado na página (o vídeo do Playwright não mostra o ponteiro) e o final do vídeo segura o último quadro por pelo menos 1 s. A conversão procura o menor CRF que fique abaixo de 600 KB por arquivo.
- **Resultado:** `landing-fluxo` 10 s (webm 343 KB, mp4 424 KB, acelerado 1,1x) e `landing-podio` 5,1 s (webm 94 KB, mp4 62 KB), capas `.webp` de 22 e 17 KB; pasta com cerca de 962 KB, dentro do orçamento de 4 MB.
- **Gravar só alguns (`--only`):** `pnpm landing:videos --only publico-busca,publico-chave` grava só os cenários listados (nome completo ou sufixo: `busca`, `fluxo`; sem a opção grava todos). Os arquivos dos outros cenários não são tocados, e o limite de 4 MB conta a pasta inteira. Dados determinísticos por nome (atletas e torneios fictícios próprios de cada cenário público, para a busca achar um atleta só). O cartão da landing flutua o tempo todo, então os cliques nele usam `force` (o Playwright nunca o vê estável).
- **Resultado dos cenários públicos:** `publico-busca` 7,7 s (webm 229 KB, mp4 233 KB), `publico-chave` 10 s (webm 244 KB, mp4 286 KB, acelerado), `publico-ao-vivo` 8,4 s (webm 85 KB, mp4 69 KB); capas `.webp` de 19 a 21 KB; pasta com cerca de 2,2 MB no total (5 vídeos), dentro de 4 MB.
- **Limitações conhecidas:** os vídeos são gravados só no tema claro (o site tem modo escuro; não se gravam dois temas). A imagem de pódio é retrato dentro de 16:9: as faixas laterais são preenchidas com o branco do `--card` do tema claro. O build usado na gravação usa `NEXT_PUBLIC_SITE_URL=https://liga-aurora.exemplo` (o rodapé da imagem não mostra `localhost`); por isso o script sobrescreve `.next-e2e`, e rodar o E2E depois exige build novo (sem `E2E_SKIP_BUILD`).
- **Quando regerar:** quando a tela gravada mudar. O PR que mudar essas telas deve regerar os vídeos ou abrir pendência no `PROGRESS.md`.

### 8.3 Como exibir

- Componente `LandingVideo` com `<video muted loop playsInline preload="none" poster="…webp">` e `<source>` `webm` e depois `mp4`.
- **Toca só quando visível:** `IntersectionObserver` dá `play()` ao entrar e `pause()` ao sair. Um `AbortError` do `play()` (rolagem rápida) é ignorado; só outros erros caem em "erro ao carregar". Se a pessoa pausou, voltar à tela não retoma sozinho.
- **Pausa (WCAG 2.2.2):** vídeo em loop com mais de 5 s precisa de controle de pausa. Um botão "Pausar"/"Reproduzir" aparece nos dois modos, numa barra sob o quadro (legenda à esquerda, botão à direita, alvo de 44 px), nunca sobre o vídeo, que no celular ficaria 1/3 coberto; ele só troca o rótulo e o ícone, sem desmontar, para não perder o foco do teclado. O `aria-label` começa pelo texto visível (`Pausar <descrição>`, `Reproduzir <descrição>`).
- **Movimento reduzido:** não toca sozinho e sem loop. Mostra só a capa, com o botão "Reproduzir" que toca uma vez.
- **Legenda e tamanho:** quando o vídeo substitui uma demonstração, mantém a legenda "Exemplo com dados fictícios" (nos dois vídeos). O espaço acima do vídeo do fluxo (`pt-4`) pertence ao `LandingVideo`: sem capa nada é reservado. Fluxo e pódio ficam no mesmo eixo, à esquerda. O vídeo do pódio (1280 px) ocupa a linha inteira (até `max-w-3xl`), porque em `max-w-md` o texto gravado ficaria ilegível.
- **Telas estreitas:** quem usa `LandingVideo` com texto gravado pequeno (guia do público) monta o vídeo só a partir de `md`; abaixo disso entra o `fallback` direto, sem requisição de mídia (5.2.1).
- **Acessibilidade:**
  - `aria-label` descrevendo o que o vídeo mostra (ex.: "Demonstração: sortear e publicar uma chave");
  - o texto do bloco já transmite a informação, então o vídeo é complementar;
  - sem som, portanto sem legenda.
- **Erro ao carregar:** fica a capa, a legenda ganha "· Vídeo indisponível" e o botão some. Sem capa, o bloco mostra só o texto, sem caixa vazia.

## 9. Desempenho

Metas medidas com trace do Chrome DevTools, em celular simulado (4G lento, CPU 4x mais lenta), na build de produção:

| Métrica | Meta |
|---|---|
| LCP | < 2,5 s (o título do cartão é o LCP; nada de vídeo ou imagem no topo) |
| CLS | < 0,1 |
| INP / TBT | TBT < 200 ms no laboratório |
| JS a mais da landing page | < 60 KB comprimido (componentes e hooks; sem Motion) |
| Vídeos | `preload="none"`, nenhum baixado antes de rolar |

- Componentes de demonstração: sem `next/dynamic` (o ganho medido foi de ~3 KB gz); depois da L6 as demonstrações são CSS e só animam dentro da tela (IntersectionObserver).
- Fontes e tokens são os já usados pelo site. Nenhuma fonte nova.
- O PR registra antes e depois (LCP, CLS, TBT e bytes de JS) com as condições da medição.

**Resultado da L6 (12/12/2026).** Método: build de produção do E2E (web 3200, API 3201, banco do E2E), Chromium em 375x812 (celular), CPU 4x, 4G lento (latência 150 ms, 1,6 Mbps), cache desligado, mediana de 3 execuções, 4 s de espera após o `load`. TBT aproximado: soma de (duração - 50 ms) das `longtask` depois do FCP; não há Lighthouse nem trace do DevTools. JS a mais = bytes comprimidos de scripts de `/` menos os de `/p/fpb-sp`. Há ruído de ~25 ms entre rodadas e entre builds.

| Métrica | Antes (com Motion) | Depois (CSS, sem Motion) | Meta |
|---|---|---|---|
| JS total gz, `/` | 315,5 KB | 268,5 KB | n/a |
| JS a mais vs `/p/fpb-sp` (240,8 KB) | +74,7 KB | **+27,7 KB** | < 60 KB: ok |
| LCP (h1 do cartão) | 1,2 s | 1,2 s | < 2,5 s: ok |
| CLS | 0 (0,014 com o guia) | 0 | < 0,1: ok |
| TBT, `/` inicial | ~246 ms | 219 ms (219, 245, 217; primeira medição 248 ms) | < 200 ms: **não atingido** |
| TBT, rolada | n/a | 244 ms (primeira medição; não repetida) | < 200 ms: não atingido |
| TBT, após "Sou atleta" com o guia | ~291 ms | 233 ms (232, 248, 233) | < 200 ms: não atingido |
| TBT, `/p/fpb-sp` (referência) | n/a | 226 ms (180, 226, 228) | n/a |

O pacote do Motion saiu do bundle da `/`: nenhum chunk contém `motion-dom`, `LazyMotion` nem `MotionConfig`, e o JS caiu 47 KB. A dependência `motion` deixou de ser importada em todo o `apps/web`; falta só removê-la do `package.json`.

**Ressalva sobre o TBT.** A meta de 200 ms não é alcançável só pela landing: a referência `/p/fpb-sp`, que não tem nenhuma animação, já mede ~226 ms (180 a 228) e o chunk comum do portal (React, Next, TanStack Query, UI) responde pela maior parte. A landing fica na faixa da referência. Medida futura: reduzir o JS comum do portal (divisão de código do que não é usado na primeira dobra, revisão de dependências do layout raiz). Dentro da landing, o guia passou a montar 300 ms depois do clique em "Sou atleta" (`landing-card.tsx`), o que tirou o TBT do cenário com guia de ~327 para 233 ms nas medições.

Tentativas anteriores, descartadas quando o Motion ainda estava na landing: (1) `LazyMotion` com `features` assíncrono (JS +85 KB, TBT ~300 ms); (2) `PublicGuide` com `next/dynamic` (JS +10 KB, TBT ~320 ms); (3) `features` só no primeiro gesto (sem ganho). O caminho que funcionou foi trocar `whileInView`, as entradas e as demonstrações por CSS e `IntersectionObserver` (seção 7.1).

## 10. Acessibilidade

- O spec WCAG (`apps/e2e`) ganha a rota `/` nos estados: inicial; caminho atleta (carregado, carregando, erro, vazio); caminho membros; e blocos rolados. Temas claro e escuro, desktop e celular.
- **Teclado:**
  - ordem natural: cartão (botões), link "conheça", blocos e rodapé;
  - ao trocar de estado no cartão, o foco vai para o primeiro elemento do novo estado (o "← voltar");
  - ao voltar, o foco vai para o botão que abriu aquele caminho.
- **Leitor de tela:** a troca de estado do cartão é anunciada por uma região `aria-live="polite"` com o título do novo estado ("Resultados", "Acesso para membros").
- **Contraste:** todos os textos sobre o cartão e os blocos com tokens aprovados (AA).
- Os componentes de demonstração ficam com `aria-hidden="true"` e `inert`: são ilustração, não interação. O texto do bloco descreve o que mostram.
- Nada de conteúdo só no vídeo.

## 11. Fatias de implementação

Cada fatia é um PR próprio, com gates (`pnpm turbo run check-types lint test build`), spec WCAG verde e revisão do `birdie-designer` (UI) e do `birdie-reviewer`.

| Fatia | Conteúdo | Agente principal | Pronto quando | Status |
|---|---|---|---|---|
| L1 | Esqueleto (o Motion previsto aqui saiu na L6, ver 7.1) da página em `/` com cabeçalho mínimo, cartão (estado inicial, A1, A2), link "conheça" e rodapé; exceção no `DESIGN.md`; seta "‹" e logo do portal (seção 3.3) | `birdie-web-coder` | `/` mostra o cartão; a seta volta à `/`; o logo vai à home do perfil; E2E de navegação; WCAG verde | Feita (#137) |
| L2 | Caminho "Sou atleta" (seção 5.2) com estados, A3 e a escolha guardada (5.4); a decisão da busca resolvida | `birdie-web-coder` (+ `birdie-coder` se houver endpoint novo) | E2E: atleta busca e chega ao perfil em 1 clique; estados de erro, vazio e carregando cobertos | Feita (chegou à `main` com o #172) |
| L3 | Caminho "Membros" (seção 5.3) e "Área do organizador" no rodapé; integração com o item 5 do plano de feedback | `birdie-web-coder` | E2E: membro chega à tela de PIN do perfil escolhido; "Criar perfil" abre o diálogo | Feita (#173); integração com o item 5 do plano de feedback ficou de fora |
| L4 | Blocos 6.1 a 6.4 com textos, componentes de demonstração (A4 a A8) e dados fictícios fixos | `birdie-web-coder` | Blocos visíveis com e sem movimento reduzido; CLS < 0,1 | Feita (#172) |
| L5 | Script de gravação, vídeos e capas em `public/landing/`; componente `LandingVideo` | `birdie-e2e-writer` (script) + `birdie-web-coder` (componente) | Vídeos até 1 MB cada; tocam só visíveis; capa com movimento reduzido | Feita (#174); guia do modo público e vídeos `publico-*` em #175 |
| L6 | Medição de desempenho (seção 9), ajustes e documentação final | `birdie-verifier` + `birdie-docs` | Metas da seção 9 atingidas e registradas; `ESPECIFICACAO_COMPLETA.md` ("Rotas web") e `PROGRESS.md` atualizados | Feita (#176); TBT fora da meta (seção 9); flash da escolha guardada em #177 (em CI) |

### Registro de entrega

- **L1 (#137):** esqueleto da `/` (cartão, A1, A2, link "conheça", rodapé), exceção no `DESIGN.md`, seta "‹" e logo do portal (3.3).
- **L2 (chegou à `main` com o #172):** caminho "Sou atleta" (5.2), A3 e escolha guardada (5.4).
- **L3 (#173, 11/12/2026):** "Acesso para membros" virou botão e transforma o cartão (mesma mecânica A3); a lista de perfis é o mesmo componente do caminho atleta (`profile-picker.tsx`), com links para `/p/<slug>/admin`, e "Criar perfil" fecha o cartão. A escolha `member` é guardada (5.4). "Área do organizador" no rodapé abre o caminho de membros, rola até o cartão e foca o "← voltar". A lista provisória "Escolha um perfil" abaixo do cartão foi removida. Sem JavaScript, o cartão traz em `<noscript>` a lista de perfis com links para `/p/<slug>/admin` (o caminho do atleta exige JavaScript). Clique no rodapé com tecla modificadora segue a âncora `#cartao`. **Fora da fatia:** a integração com o item 5 do plano de feedback ("Administração" no cabeçalho público), ainda aberta.
- **L4 (#172):** blocos 6.1 a 6.4 com demonstrações animadas (A4 a A8) e dados fictícios.
- **L5 (#174, 11/12/2026):** `LandingVideo` e `useReducedMotionAfterMount` (valor real só após a hidratação, sem erro #418). `landing-fluxo` está no bloco 6.1 e `landing-podio` no 6.2.4; `landing-ao-vivo` não é usado. O vídeo é complementar e não é `inert` (o botão precisa de teclado). Sem capa `.webp`, o bloco mostra só o texto (no 6.2.4, a demonstração animada do pódio). Gravação em 8.2.
- **Guia do modo público (#175):** seção 5.2.1 e vídeos `publico-*` (8.1 e 8.2).
- **L6 (#176, 12/12/2026):** imagem Open Graph da raiz (`app/(landing)/opengraph-image.tsx`, 1200x630, `FallbackCard` de `lib/share-image` com o título "Badminton do sorteio ao pódio", sem dados reais) e `twitter: summary_large_image`; Motion removido (7.1). Desempenho na seção 9: LCP, CLS e JS a mais dentro da meta; **TBT fora da meta**, pendente. A dependência `motion` segue no `package.json` de `apps/web`, sem uso.
- **Flash da escolha guardada (#177, em CI, 12/12/2026):** script inline e reserva de altura (5.4).

A ordem L1 → L2 → L3 entrega primeiro a saída rápida, a parte mais usada. L4 e L5 podem andar em paralelo depois de L1, porque não tocam os mesmos arquivos.

## 12. Fora do escopo

- Depoimentos, preços, perguntas frequentes, blog, formulário de contato.
- Login de membros (fase 6 do plano online). Até lá, membros entram pelo PIN do perfil.
- Personalização da landing page por perfil (logo e cor do cliente).
- Tradução para outros idiomas.
- Bibliotecas de animação (o Motion previsto foi removido na L6, 7.1).

## 13. Registro das decisões

| Pergunta | Decisão |
|---|---|
| Q1 | A landing page fica em `/`, substituindo a lista de perfis, que vira parte do cartão |
| Q2 | Cartão suspenso com só duas opções: "Sou atleta · quero ver resultados" e "Acesso para membros BirdieAtlas" |
| Q3 | Texto voltado ao organizador, e a pessoa de fora também consegue ver o que o software faz |
| Q4 | Quatro blocos (o que faz, o que consegue, como é feito, chamada final) com imagens do software, animações concisas e vídeos curtos |
| Q5 | Usar biblioteca de animação gratuita, escolhida após pesquisa |
| Q6 | Mescla de componentes reais, vídeos e animações do próprio programa |
| Q7 | Segue o tema da pessoa e os tokens do `DESIGN.md` |
| Q8 | Motion (MIT) como única biblioteca. Revisada na L6: nenhuma biblioteca, animações em CSS (7.1) |
| Q9 | Cartão não bloqueante, com "ou conheça o BirdieAtlas ↓" abaixo |
| Q10 | "Sou atleta" transforma o cartão em busca, perfis e "Ao vivo agora", com "← voltar" |
| Q11 | "Membros": perfil → PIN, com "Criar perfil" no fim; login quando existir a fase 6 |
| Q12 | Vídeos de 5 a 10 s, `webm` + `mp4`, até 1 MB, gravados pelo Playwright no ambiente do E2E, por script em `apps/e2e/scripts` (decisão revisada na L5, 8.2) |
| Q13 | Última escolha guardada em `localStorage`, com "← voltar" sempre disponível |
| Q14 | Seta discreta "‹" à esquerda do logo, só no portal público; o logo passa a ir à home do perfil |
