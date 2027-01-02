# Projeto Academia

As telas nativas usam os tokens de `apps/mobile/src/ui/shared/theme.ts` e os controles em `apps/mobile/src/ui/shared/components`. Preserve os temas claro e escuro, a escala de texto do sistema e os botões com alvo de toque de pelo menos 48 pontos.

Este arquivo descreve o que o app já usa. Os valores vivem em `theme.ts`; em caso de diferença, vale o código.

## Cor

| Papel | Token | Claro | Escuro |
|---|---|---|---|
| Fundo | `background` | `#f4f2f0` | `#121110` |
| Cartão | `card` | `#ffffff` | `#1c1a18` |
| Superfície interna | `cardAlt` | `#edeae7` | `#242220` |
| Borda | `cardBorder` | `#e0dcd8` | `#312e2b` |
| Texto | `textPrimary` | `#1e1b18` | `#edecea` |
| Texto de apoio | `textSecondary` | `#6b6560` | `#a19a94` |
| Destaque (preenchimento) | `accent` | `#f97316` | `#fb8b3c` |
| Destaque (texto pequeno) | `accentInk` | `#a8420a` | `#fb8b3c` |
| Bolha própria na conversa | `bolhaPropria` | `#f97316` | `#d97b3a` |
| Texto da bolha própria | `bolhaPropriaTexto` | `#1a0f05` | `#1a0f05` |
| Texto de exemplo do campo | `inputPlaceholder` | `#6f6862` | `#8d8780` |
| Texto sobre `error` | `errorText` | `#ffffff` | `#1a0f05` |
| Topo e barra de abas | `tabBar` | `#221e1a` | `#0d0c0b` |

- O laranja é a única cor de destaque. No escuro, fundos e cartões são neutros, sem tom esverdeado; verde só como sinal de sucesso.
- Sobre `accent`, o texto é `accentText` (escuro), nunca branco. Texto laranja sobre superfície usa `accentInk`.
- Em área grande no escuro, o `accent` puro ofusca. A bolha própria usa `bolhaPropria`, um passo mais calmo (6,14:1 com o texto); botões continuam em `accent`.
- O `error` do tema claro só passa de 4,5:1 sobre `card`. Mensagem de erro fica em cartão, não direto no fundo nem em `cardAlt`.
- Sobre `error` preenchido (botão de apagar, caixa marcada), o texto é `errorText`: branco no escuro daria só 3,2:1.
- Nenhuma informação depende só da cor.

## Tipografia

Fonte do sistema, com a escala de texto do aparelho ligada. Título de tela 22 a 30 / 800; título de cartão 16 a 20 / 800; texto 15 a 16; apoio 13 a 14; rótulo curto a partir de 12.

## Forma e espaço

- Margem lateral da tela 20; espaço entre cartões 14 a 18; dentro do cartão 8 a 14.
- Cartão: raio 20 a 24, borda de 1, preenchimento 18 a 20, sem sombra. Item de lista: raio 14 a 16. Botão: raio 14 a 16.
- Altura mínima, nunca fixa, em tudo o que tem texto.

## Listas

- Lista longa é virtualizada. Dentro de uma tela que já rola (grupos do catálogo), usa `ListaEmPartes`: 20 itens e um botão "Mostrar mais (faltam N)". O total no cabeçalho, a busca e a seleção valem para a lista inteira.
- Semana: um dia por linha, com o nome inteiro do treino; "Descanso" por extenso só quando é prescrito, e "–" (lido como "Sem treino") no dia sem treino. Sete colunas não cabem em celular estreito.

## Palavras

- Um nome para cada coisa: "1RM estimado" em português e "e1RM" em inglês; "Apagar histórico", nunca "Resetar"; "aba Evolução", nunca "dashboard".
- Número, peso e data saem sempre pelo formatador do idioma, com espaço antes de "kg".

## Telas abertas em janela

- Toda janela de tela inteira usa `JanelaDoApp`: o topo padrão e a mesma faixa inferior e área segura das abas. A pessoa precisa sentir que continua no mesmo app.
- Topo (`TopoDaJanela`): faixa `tabBar` com o voltar à esquerda, uma ação opcional à direita e o título abaixo, respeitando a barra de status. Nenhuma tela desenha um topo próprio.
- Rodapé: faixa `tabBar` com as medidas da barra de abas, cobrindo a área de gestos. Controles fixos embaixo (como a composição da conversa) ficam assentados nela, com ícones em `tabBarText`; nunca num bloco de outra cor.
- Ficam de fora os painéis que sobem de baixo, os diálogos e a visualização de foto ou vídeo em tela cheia.
- O voltar do Android fecha a janela.
- Carregamento, lista vazia (com o que esperar dali) e erro (com nova tentativa) aparecem em cartão.

## Confirmação antes de apagar

- Apagar sempre pergunta antes, com `ConfirmDialog` em `destructive`: o texto diz o que sai e o que fica, e o botão repete o verbo ("Excluir").
- O padrão é o que preserva mais. Apagar algo a mais é uma caixa de seleção entre a mensagem e os botões, sempre desmarcada ao abrir; marcada, a mensagem muda para dizer o que também sai.
- Perda que a pessoa pode não esperar (a sessão em andamento) ganha um aviso próprio em `warningBg`, conferido antes de a pergunta abrir.
- O diálogo nunca passa de 90% da altura: com aviso ou caixa, o corpo rola e os botões ficam fixos embaixo, sempre à vista.
- Caixa de seleção: papel `checkbox` com o estado, a linha inteira toca, altura mínima 48, quadrado de 24. Marcada numa confirmação destrutiva, usa `error`; nas demais, `accent`.
- Botão repetido em cada linha de uma lista ("Excluir") diz no rótulo de acessibilidade a qual item se refere.

## Ícones

Ionicons, ou `Chevron` para a seta de abrir e voltar. Sem emoji. Botão só de ícone é o `BotaoIcone`: alvo de 48 e rótulo de acessibilidade obrigatório.
