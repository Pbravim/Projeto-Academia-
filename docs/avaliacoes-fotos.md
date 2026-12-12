# Contrato dos IDs de fotos de avaliação

`FotoAvaliacao.id` é um UUID opaco e imutável. Um reenvio com o mesmo conteúdo para a mesma avaliação retorna o mesmo ID; o mesmo conteúdo em outra avaliação recebe outro ID.

O ID identifica a foto dentro da avaliação e deve permanecer estável quando a #93 criar uma correção ou histórico. A #95 deve referenciar os IDs existentes junto com a avaliação e o vínculo original, sem copiar o binário nem ampliar o escopo de acesso. Uma foto nova recebe um novo ID.

O JSON expõe somente `{ id, tipo, tamanho }`. Hash, bytes e armazenamento privado não fazem parte do contrato. A leitura continua exigindo JWT, vínculo e avaliação correspondentes e uma autorização vigente para o papel solicitado.

## Limites de transferência (macro de dezembro, 2026-12-11)

O envio e a leitura de foto de avaliação, e a leitura da foto concedida por item (#95), passam pelos mesmos limites dos anexos do chat (#100). O código está em `apps/api/src/transferencias-binarias/`.

- **Throttle por conta e por rota:** 20 envios e 60 leituras por minuto. Acima disso, a resposta é 429.
- **1 transferência por conta de cada vez:** vale somando chat e fotos. Uma segunda transferência simultânea da mesma conta recebe 429 com `Retry-After`.
- **Semáforo único por processo:** no máximo `CHAT_ANEXOS_SIMULTANEOS` transferências (padrão 6), somando chat e fotos. Acima disso, a resposta é 503 com `Retry-After`.
  - O semáforo é um só porque o recurso protegido, a memória do processo, também é um só. Decisão do usuário em 2026-12-11; instâncias por área só multiplicariam o teto.
  - O e2e `test/transferencias-binarias.e2e-spec.ts` falha se uma área ganhar instância própria.
- **Troca de protocolo:** uma rota que passe a enviar direto ao armazenamento (URL pré-assinada, tus) deixa de usar o `SemaforoAnexosInterceptor`. Uma que passe a usar streaming sem buffer deve reavaliar a capacidade padrão.

### Armazenamento em partes (#122)

O binário fica em `partes_foto_avaliacao`, em partes de 1 MiB (até 20 por foto), como os anexos do chat (#100). A linha de `fotos_avaliacao` guarda só ID, tipo, tamanho e hash.

- **Gravação:** na mesma transação que trava a avaliação. Só a primeira gravação de um conteúdo leva as partes; o reenvio devolve o mesmo ID sem regravar.
- **Leitura:** parte a parte, na mesma transação da autorização. A remontagem é conferida contra o hash do envio: parte ausente responde 404, bytes divergentes nunca são servidos. A foto concedida por item (#95) usa a mesma leitura.
- **Migração:** `20261211150000_fotos_avaliacao_em_partes` fatia as fotos existentes e remove a coluna antiga. IDs e bytes ficam iguais; o e2e `test/fotos-avaliacao-partes.e2e-spec.ts` cobre o upgrade e o `migrate diff` vazio.

Medição com PostgreSQL 16, Prisma 5.22 e fotos de 20 MiB: delta de RSS só da camada Prisma, sem os ~20 MB do multer por envio. A coluna "BYTEA" é de 2026-12-10; a de partes é de 2026-12-11, com o código da #122 (script `mem-fotos-122.cjs`, mesmo método).

| operação | simultâneas | BYTEA (antes) | partes (#122) |
|---|---|---|---|
| gravar | 1 | 200 MB | 30 MB |
| gravar | 6 | 887 MB | 137 MB |
| ler | 1 | 101 MB | 47 MB |
| ler | 6 | 538 MB | 281 MB |

A leitura inclui o buffer remontado de 20 MiB por foto, que a resposta precisa.

**Capacidade do semáforo reavaliada:** o padrão de `CHAT_ANEXOS_SIMULTANEOS` continua 6. O pior caso com 6 transferências de foto caiu de ~1 GB para ~0,3 GB, buffers do multer incluídos, e o limite é compartilhado com o chat, que já tinha esse custo. Subir o padrão só faz sentido com medição do processo inteiro no ambiente de produção.
