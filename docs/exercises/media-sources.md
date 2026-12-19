# Fontes de mídia para o catálogo de exercícios — decisão por fonte

> **Status: RECOMENDAÇÃO — aguarda decisão do usuário.** Nenhuma fonte foi adotada, nenhuma mídia
> foi baixada e nenhum seed foi alterado. Issue #30, item 2 do escopo.
>
> Data da consulta de todas as fontes: **2026-12-19**. Isto é levantamento técnico, não parecer
> jurídico — os trechos marcados como "interpretação" são leitura minha das licenças.

O tamanho do problema está em [`media-inventory.md`](media-inventory.md): 318 dos 518 exercícios dos
seeds não têm mídia, e os 206 GIFs existentes são considerados de baixa qualidade
(`catalog-maintenance.md` §5).

## Resumo

| Fonte | Licença da MÍDIA | Verificada na fonte primária? | Atribuição exigida | Formato | Compatível com distribuição no app? | Recomendação |
| --- | --- | --- | --- | --- | --- | --- |
| wger | Creative Commons **por item** (na amostra: imagens CC-BY-SA 3, vídeos CC-BY-SA 4) | Sim (README do repo + API pública). A página de licença do site não abriu. | Sim, por item (autor + licença + fonte + indicar alterações) | Imagens PNG estáticas (402); vídeos MP4 H.264 1080p (178). Sem GIF. | Sim, **com condições**: tela de créditos, registro de licença por mídia e derivados sob a mesma licença | Usar como fonte **complementar**, só item a item |
| free-exercise-db (yuhonas) | **Indefinida.** A Unlicense cobre só o JSON; o próprio README diz para não presumir domínio público nas imagens | Sim (README, LICENSE e issues do repo e do upstream) | Nenhuma declarada — mas não há licença válida a cumprir | JPG estático, 2 por exercício | **Não** (origem das imagens: raspadas da internet, sem direito autoral do mantenedor) | **Descartar as imagens.** Os dados JSON seguem utilizáveis |
| ExerciseDB | **Não verificada.** Os termos de uso não abriram (HTTP 429, depois 403) | **Não** para a mídia. Sim para o código do repo (AGPL-3.0) | Não verificada | GIF (v1), PNG + MP4 (v2), servidos por API/CDN | **Não verificado** — tratar como não até ler os termos | **Descartar** até prova em contrário |
| Produção própria | Do próprio projeto (sem terceiro) | Não se aplica | Nenhuma | O que for decidido (GIF/WebP animado/MP4) | Sim, desde que haja autorização de imagem de quem aparece | **Caminho principal** |

## 1. wger

**O que foi consultado**

- README do repositório — <https://github.com/wger-project/wger> (seção "License"), 2026-12-19.
  Texto: "Application Code: AGPL-3.0-or-later" · "Exercise/Ingredient Data: Creative Commons (see
  individual entries)" · "Documentation: CC-BY-SA-4.0".
- Lista de licenças da API — <https://wger.de/api/v2/license/?format=json>, 2026-12-19. Cinco
  entradas: `1` CC-BY-SA 3, `2` CC-BY-SA 4, `3` CC0, `4` CC-BY 4, `5` ODbL. Confere com
  `wger/core/fixtures/licenses.json` no repositório.
- Imagens — <https://wger.de/api/v2/exerciseimage/?format=json&limit=20>, 2026-12-19. `count` = 402.
  Nas 20 primeiras: `license` = 1 (CC-BY-SA 3) em todas; `license_author` = "Everkinetic" em 18 e
  vazio em 2; `license_title`, `license_object_url`, `license_author_url` e
  `license_derivative_source_url` vazios em todas; arquivo `.png`.
- Vídeos — <https://wger.de/api/v2/video/?format=json&limit=20>, 2026-12-19. `count` = 178. Nas 20
  primeiras: `license` = 2 (CC-BY-SA 4), `license_author` = "Goulart", codec H.264, 1920×1080,
  arquivo `.mp4`.

**O que NÃO consegui verificar**

- <https://wger.de/en/software/license> devolveu uma página de desafio anti-bot em vez do texto.
  A redação de atribuição que o wger pede, se houver, ficou sem leitura.
- Só li as 20 primeiras entradas de cada lista. Não afirmo que as 402 imagens e os 178 vídeos têm
  a mesma licença — o README diz justamente que varia por item.
- Não reli o texto legal das licenças CC nesta consulta; as obrigações abaixo são as dos textos em
  <https://creativecommons.org/licenses/by-sa/3.0/> e <https://creativecommons.org/licenses/by-sa/4.0/>.
- Não medi quantos dos nossos 318 exercícios sem mídia têm correspondente no wger.

**Licença e atribuição**

- A licença é a do **item**, lida no campo `license` de cada imagem/vídeo. Código AGPL não se
  aplica à mídia.
- CC-BY-SA exige: creditar o autor, indicar a licença (com link), indicar a fonte e dizer se houve
  alteração. Na prática do app: uma tela de créditos e um registro por mídia
  (`docs/exercises/media-attribution.md`, item 3 da issue).
- Ponto de atenção: 2 das 20 imagens da amostra têm `license_author` vazio e nenhuma traz URL de
  origem. Item sem autor identificável não dá para atribuir corretamente — deve ficar de fora.

**Compatibilidade com distribuição no app** (interpretação)

- CC-BY-SA permite uso comercial e redistribuição. Empacotar a mídia no app, ao lado de código
  proprietário, é em geral tratado como coleção, não como obra derivada — o código do app não
  precisa virar CC.
- O "ShareAlike" recai sobre a **mídia adaptada**: recortar, converter PNG→WebP ou MP4→GIF gera
  material que precisa ser distribuído sob a mesma licença (ou compatível). Ou seja, os arquivos
  convertidos ficariam livres para terceiros reutilizarem.
- CC-BY-SA 3.0 e 4.0 têm textos diferentes; o registro por mídia precisa guardar a versão.

**Formato**

- Imagens: PNG estático (ilustrações Everkinetic) — não é animação. Vídeos: MP4 H.264 1080p,
  precisariam de conversão/redução para o app.

**Recomendação (aguarda decisão do usuário)**

- Fonte **complementar**, aceitável se o usuário topar três condições: (a) tela de créditos no app,
  (b) registro de autor/licença/URL por mídia, (c) mídia convertida liberada sob a mesma CC-BY-SA.
- Importar só itens com `license` e `license_author` preenchidos. Volume pequeno perto do buraco
  (402 imagens e 178 vídeos no total do wger, contra 318 exercícios nossos sem mídia).

## 2. free-exercise-db (yuhonas)

**O que foi consultado**

- Repositório — <https://github.com/yuhonas/free-exercise-db>, 2026-12-19. Licença do repo:
  The Unlicense (<https://github.com/yuhonas/free-exercise-db/blob/main/LICENSE>).
- README, seção "License & Attribution", 2026-12-19:
  - "Exercise Data (JSON): Released into the public domain under The Unlicense, adapted and
    re-worked from the upstream project wrkout/exercises.json."
  - "Exercise Images: These images were originally sourced from an upstream project Do not assume
    they are public domain; review copyright ownership before using them in commercial or
    public-facing projects".
- Issue #2 "License of Images?" — <https://github.com/yuhonas/free-exercise-db/issues/2>. Mantenedor
  (2023-06-27): "I actually have no idea where the images are from or if they are royalty free so
  usage would be at your own risk".
- Issue #13 "images has copyright?" — <https://github.com/yuhonas/free-exercise-db/issues/13>,
  aberta. Em 2026-08 participantes apontam imagens que parecem vir do ExRx.net e pedem a remoção;
  o mantenedor responde que estuda trocar por placeholders (2026-08-02) ou migrar para outra fonte
  (2026-12-14).
- Upstream wrkout/exercises.json, issue #305 —
  <https://github.com/wrkout/exercises.json/issues/305>. Um participante cita o `CONTRIBUTING.md`
  do upstream: as imagens "have been scraped off the internet, therefore l do not own the
  copyright for these images and would advise against using them in commercial projects". (Li a
  citação na issue; não abri o `CONTRIBUTING.md` diretamente.)

**Conclusão**

- A premissa da issue #30 ("Unlicense / public domain — imagens estáticas") vale **só para o JSON**.
  Para as imagens ela está errada: quem publica não é dono e avisa para não presumir domínio
  público.
- Formato: JPG estático, 2 quadros por exercício (ex.: `Air_Bike/0.jpg`, `Air_Bike/1.jpg`, ~63 KB).
- Atribuição exigida: nenhuma declarada. Irrelevante — não há licença que autorize o uso.

**Compatibilidade com distribuição no app:** não.

**Recomendação (aguarda decisão do usuário):** descartar as imagens. Os dados JSON (nomes,
instruções, músculos) continuam utilizáveis sob a Unlicense, se um dia interessarem.

## 3. ExerciseDB

**O que foi consultado**

- Repositório — <https://github.com/ExerciseDB/exercisedb-api>, 2026-12-19. Licença do repo:
  AGPL-3.0 (<https://github.com/ExerciseDB/exercisedb-api/blob/main/LICENSE>). O repo contém só
  `LICENSE` e `README.md`; a mídia não está nele — é servida por API/CDN.
- README, 2026-12-19: anuncia "5,000+ GIF animations", "20,000+ exercise images", "15,000+
  high-quality videos" e aponta os termos de uso para <https://dub.sh/exercisedb-api-tos>.
- Site — <https://exercisedb.dev/>, 2026-12-19 (marca "AscendAPI", "Previously ExerciseDB"):
  "ExerciseDB V1 API (Free Version) 1,500 exercises with GIFs. No sign-up, no API key". A página
  não diz nada sobre licença da mídia, redistribuição ou cache.

**O que NÃO consegui verificar**

- **Os termos de uso.** <https://dub.sh/exercisedb-api-tos> respondeu HTTP 429 e, na nova tentativa,
  HTTP 403. Não li nenhuma cláusula sobre propriedade da mídia, uso comercial, redistribuição,
  cache ou atribuição.
- Portanto **não confirmo nem desminto** a afirmação da issue #30 de que "os gifs não são free to
  use". O que consta é: a AGPL-3.0 do repo cobre o código da API, não a mídia, e nenhuma licença
  aberta para a mídia aparece em nenhuma página que consegui abrir.

**Formato:** GIF na v1; PNG + MP4 na v2 (campos `imageUrl`/`videoUrl` do exemplo do README).

**Compatibilidade com distribuição no app:** não verificada. Sem licença explícita, mídia de
terceiros é "todos os direitos reservados" por padrão — tratar como **não** até alguém ler os termos.

**Recomendação (aguarda decisão do usuário):** descartar. Se o usuário quiser reabrir, o primeiro
passo é ler os termos no navegador e, se for o caso, pedir licença por escrito ao fornecedor.

## 4. Produção própria

- **Licença:** nenhuma de terceiros; o projeto é o titular. Não há fonte externa a consultar.
- **Atribuição exigida:** nenhuma.
- **Formato:** livre. Decidir antes de gravar: GIF (compatível com o que o app já empacota, porém
  pesado), WebP animado ou MP4 curto. O app hoje resolve mídia local por chave em `gifAssets.ts` /
  `thumbAssets.ts`.
- **Compatibilidade:** total, com um cuidado que não é de licença: autorização de uso de imagem
  por escrito de quem aparecer nas gravações (e do local, se identificável).
- **Custo:** é a opção mais trabalhosa — 318 exercícios sem mídia, mais os 206 GIFs atuais a
  refazer.
- **Recomendação (aguarda decisão do usuário):** caminho principal. É coerente com a decisão já
  registrada em `catalog-maintenance.md` §5 (GIFs recriados manualmente) e é a única fonte sem
  risco de licença. Priorizar pelos exercícios mais usados (item 4 da issue).

## Recomendação consolidada (aguarda decisão do usuário)

1. **Produção própria** como fonte principal.
2. **wger** como complemento opcional, item a item, se a tela de créditos e o ShareAlike da mídia
   forem aceitáveis.
3. **free-exercise-db (imagens)** e **ExerciseDB**: fora.

Decisões que ficam com o usuário:

- Aceita atribuição obrigatória no app (tela de créditos) e mídia convertida sob CC-BY-SA? Sem
  isso, o wger sai.
- Formato-alvo da produção própria (GIF, WebP animado ou MP4).
- Alguém lê os termos do ExerciseDB no navegador, ou a fonte fica descartada de vez?

## Achado técnico para o item 3 da issue (curadoria via seeds)

O loader de seeds não atualiza mídia de exercício que já existe: `upsertCatalogExercise`
(`SQLiteExerciseRepository.ts`) grava `media_online`/`media_local` só no `INSERT`; no
`ON CONFLICT ... DO UPDATE` esses campos ficam de fora. Preencher `media_online` num seed de um
exercício já instalado não chega ao aparelho — o item 3 vai precisar de uma migration ou de mudar
o upsert. Nada disso foi alterado aqui.
