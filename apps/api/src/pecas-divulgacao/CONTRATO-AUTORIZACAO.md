# Contrato de autorização para #102

## Identidade e recursos

- O personal titular da peça é `pecas_divulgacao.personal_id`; a conta autenticada sempre vem de `CurrentUser`, nunca do corpo da requisição.
- O consentimento está associado à peça imutável (`pecas_divulgacao.id` e `snapshot`) e aos canais exatos em `canais_peca_divulgacao`. Um canal só está autorizado quando `aceito_em` e `aceito_por_id` estão preenchidos pelo aluno da própria peça. O banco garante a autoria: a FK composta `canais_peca_divulgacao(peca_id, aceito_por_id) → pecas_divulgacao(id, aluno_id)` (MATCH SIMPLE, ignorada enquanto o canal está pendente) recusa aceite gravado por outra conta, e o CHECK `aceito_em IS NULL = aceito_por_id IS NULL` impede aceite sem autor.
- `revogada_em` e `revogada_por_id` serão o estado de revogação atômico da peça. O CHECK `pecas_divulgacao_revogada_pelo_aluno` já exige `revogada_por_id = aluno_id`. Registros de canal e o snapshot permanecem como evidência do aceite; uma revogação não reescreve esses registros.

## Rotas entregues

| Método e rota | Conta | Efeito |
| --- | --- | --- |
| `POST /api/v1/pecas-divulgacao` | Personal titular | Cria a peça imutável a partir das cargas concluídas do vínculo ativo e propõe canais pendentes. |
| `GET /api/v1/pecas-divulgacao/aluno` | Aluno autenticado | Lista peças relacionadas à conta para revisar e aceitar canais. |
| `GET /api/v1/pecas-divulgacao/personal` | Personal autenticado | Lista peças próprias, inclusive após encerrar o vínculo. |
| `POST /api/v1/pecas-divulgacao/:id/canais` | Personal titular | Propõe canais adicionais sem reabrir nem alterar aceites anteriores. |
| `POST /api/v1/pecas-divulgacao/:id/aceites` | Aluno titular | Aceita os rótulos selecionados que foram propostos para a peça. Repetir é idempotente. |
| `GET /api/v1/pecas-divulgacao/:id/arquivo?canal=...` | Personal titular | Revalida a autorização daquele canal e retorna o artefato atual do snapshot. |

O arquivo final é um SVG estático, sem recursos externos nem scripts, com exercício, período e cargas em kg. O app renderiza a mesma estrutura de snapshot em texto para a prévia; o download é solicitado novamente a cada ação e salvo pelo diálogo nativo como `evolucao-carga.svg`.

## Ponto único de autorização do download

Toda chamada a `GET /api/v1/pecas-divulgacao/:id/arquivo?canal=<rótulo>` passa por `PecasDivulgacaoService.autorizarDownload(personalId, pecaId, canal)`. Este gate exige sessão autenticada, titularidade da peça, peça não revogada e aceite daquele canal exato. Ele deliberadamente não exige vínculo ativo e não lê o resumo do vínculo: a permissão da peça continua independente do histórico.

#102 deve gravar a revogação dentro de transação, travando a peça (`SELECT ... FOR UPDATE`) e definindo `revogada_em`/`revogada_por_id` apenas na primeira chamada bem-sucedida. O gate do download deve ler `revogada_em IS NULL` em cada requisição; assim uma nova transferência é bloqueada após a confirmação da revogação. A interface do personal deve consultar a lista novamente/inutilizar o cache após resposta de revogação, e avisos ao personal podem identificar a peça sem incluir dados do aluno.

## Privacidade e respostas

- Leitura/aceite de peça de outra conta e download sem canal autorizado retornam `404`, sem confirmar a existência do recurso.
- Rótulos de canal e título de divulgação são normalizados (NFKC, espaços colapsados) e só então conferidos: vazios, com `@`, UUID ou sequência de 9+ dígitos, duplicados pela chave normalizada ou com mais de 80 caracteres depois da normalização respondem `400`.
- O arquivo é sempre renderizado do JSON imutável `snapshot`, com `image/svg+xml`, `nosniff`, `private, no-store`, nome estático sem IDs e escape XML dos textos.
- A rota de resumo usa sua política vigente de vínculo ativo; ela continua indisponível após o encerramento mesmo quando um download de peça segue autorizado.

## Pontos de revogação para #102

- Escrita: nova rota do aluno titular, em transação ReadCommitted, trava o vínculo de origem (`FOR SHARE`, sem exigir vínculo ativo) e depois a peça (`SELECT ... FOR UPDATE`), grava `revogada_em`/`revogada_por_id` só se ainda nulos e devolve o estado original em replay.
- Bloqueio: `autorizarDownload` (download), `aprovar` (aceite) e `proporCanais` (`POST /:id/canais`, nova proposta de canal) já filtram `revogada_em IS NULL`, na leitura e no `FOR UPDATE`, e respondem `404`; nenhuma outra rota entrega o artefato ou altera canais. A listagem continua devolvendo a peça com `revogadaEm` preenchido.
- Interface: `PecasDivulgacaoAcompanhamento` busca a lista ao abrir e o arquivo a cada toque em "Baixar"; após revogar, basta recarregar a lista (o contrato `PecaDivulgacao.revogadaEm` já existe) e esconder os botões de download quando `revogadaEm` não for nulo.
