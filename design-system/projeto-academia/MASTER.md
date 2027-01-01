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
| Topo e barra de abas | `tabBar` | `#221e1a` | `#0d0c0b` |

- O laranja é a única cor de destaque. No escuro, fundos e cartões são neutros, sem tom esverdeado; verde só como sinal de sucesso.
- Sobre `accent`, o texto é `accentText` (escuro), nunca branco. Texto laranja sobre superfície usa `accentInk`.
- Nenhuma informação depende só da cor.

## Tipografia

Fonte do sistema, com a escala de texto do aparelho ligada. Título de tela 22 a 30 / 800; título de cartão 16 a 20 / 800; texto 15 a 16; apoio 13 a 14; rótulo curto a partir de 12.

## Forma e espaço

- Margem lateral da tela 20; espaço entre cartões 14 a 18; dentro do cartão 8 a 14.
- Cartão: raio 20 a 24, borda de 1, preenchimento 18 a 20, sem sombra. Item de lista: raio 14 a 16. Botão: raio 14 a 16.
- Altura mínima, nunca fixa, em tudo o que tem texto.

## Telas abertas em janela

- Topo escuro (`tabBar`) com o voltar à esquerda e o título abaixo, respeitando a barra de status; o fim da rolagem respeita a barra de gestos (`useAreaSegura`).
- O voltar do Android fecha a janela.
- Carregamento, lista vazia (com o que esperar dali) e erro (com nova tentativa) aparecem em cartão.

## Ícones

Ionicons, ou `Chevron` para a seta de abrir e voltar. Sem emoji.
