# Plano: feedback de cliente (02/12/2026)

Origem: uso da produção (`birdieatlas.vercel.app`, perfil `fpb-sp`) em 1440 px e 375 px, no papel de organizador que compra o produto para uso pessoal ou como serviço terceirizado. Itens 1 a 6 aprovados pelo usuário; o 7 (página de apresentação na raiz) foi recusado e fica fora.

Cada item vira uma fatia com PR próprio, na ordem abaixo. Atualize a coluna Situação no PR que entregar o item.

| # | Item | Área | Situação |
|---|---|---|---|
| 1 | Partida e torneio "ao vivo" parados | API + web | ⏳ |
| 2 | "Próximos torneios" em ordem e sem passados | web (home) | ⏳ |
| 3 | Chave mais perto do topo no celular | web (torneio) | ⏳ |
| 4 | Carregamento sem pulos no torneio | web (torneio) | ⏳ |
| 5 | "Administração" sai do cabeçalho público | web (moldura) | ⏳ |
| 6 | Texto repetido na busca | web (home) | ⏳ |

## 1. Partida e torneio "ao vivo" parados

**Visto:** em 02/12 a home mostra "AO VIVO, 4 partidas em quadra" da Copa Paulista (data final 29/11), com placares congelados. Para o público, o sistema parece travado.

**Fazer:**
- "Ao vivo agora" (home e torneio) ignora partida `in_progress` sem ponto novo há mais de 2 h. A regra já existe como fonte única em `packages/validators/src/live.ts` (`LIVE_STALE_MS` e `freshLiveMatches`, com teste), criada na L2 da landing: a API a reaproveita, sem duplicar.
- Torneio `in_progress` depois da data final entra em "Precisa de você" no dashboard como "Encerrar torneio".
- Produção: renovar os dados de demonstração (pendência do `PROGRESS.md`).

**Pronto quando:** partida parada há mais de 2 h não aparece como ao vivo; o dashboard lista o torneio vencido; E2E cobre os dois casos.

**Decidir antes:** o limite de 2 h vale para todos ou é configurável por torneio? Recomendação: fixo em 2 h.

## 2. "Próximos torneios" em ordem e sem passados

**Visto:** a lista sai 26/11, 26/11, 12/12, 19/12, 05/12 e inclui torneios que já passaram.

**Fazer:** só torneios com data final de hoje em diante, em ordem crescente de início. O torneio em andamento aparece no "Ao vivo" e não se repete aqui.

**Pronto quando:** a ordem e o corte por data têm teste (unitário da regra ou E2E da home).

## 3. Chave mais perto do topo no celular

**Visto:** em 375 px, antes da chave vêm busca, progresso, Compartilhar, Baixar imagem e "Ao vivo agora": mais de duas telas de rolagem.

**Fazer:**
- Abas Chaveamento, Inscritos e Agenda logo abaixo do título.
- Compartilhar e Baixar imagem num único botão de ícone (menu) no cabeçalho do torneio, com `aria-label`.
- "Ao vivo agora" vira resumo de uma linha ("4 partidas em quadra"), que abre ao tocar.

**Pronto quando:** em 375 x 812 as abas aparecem sem rolar; WCAG verde; revisão do `birdie-designer`.

## 4. Carregamento sem pulos no torneio

**Visto:** "Conectando…", "Carregando partidas ao vivo…" e "Carregando chave…" aparecem em momentos diferentes e a página pula.

**Fazer:**
- A chave da categoria inicial vem do servidor junto com a página (Server Component), sem esqueleto na primeira visita.
- O bloco ao vivo reserva altura fixa enquanto conecta.

**Pronto quando:** CLS medido no trace abaixo de 0,1 na página do torneio, antes e depois registrados no PR.

## 5. "Administração" sai do cabeçalho público

**Visto:** no celular, "Administração" ocupa o lugar de destaque ao lado do logo e leva o público a uma tela de PIN.

**Fazer:** tirar o link do cabeçalho público; pôr "Área do organizador" no rodapé. Navegação continua só em `apps/web/src/lib/navigation.ts`.

**Pronto quando:** o cabeçalho público não tem o link; o rodapé tem; E2E que usa o link ajustado.

## 6. Texto repetido na busca

**Visto:** o campo diz "Nome, clube ou código" e a linha abaixo diz "Busque por nome ou código".

**Fazer:** remover a linha de ajuda; o rótulo acessível do campo continua.

**Pronto quando:** WCAG verde (campo segue com nome acessível).

## Fora deste plano

- Item 7 (página de apresentação na raiz): recusado.
- Ainda não avaliados: o admin (exige PIN), rede lenta simulada e tema claro no ginásio.
