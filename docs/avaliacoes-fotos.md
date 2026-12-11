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

### Memória medida e armazenamento em partes (adiado)

A foto fica num BYTEA só. Medição de 2026-12-10 com PostgreSQL 16, Prisma 5.22 e fotos de 20 MiB: delta de RSS só da camada Prisma, sem os ~20 MB do multer por envio.

| operação | simultâneas | BYTEA (atual) | partes de 1 MiB (como a #100) |
|---|---|---|---|
| gravar | 1 | 200 MB | 55 MB |
| gravar | 6 | 887 MB | 243 MB |
| gravar | 12 (sem limite) | 1722 MB | 323 MB |
| ler | 1 | 101 MB | 48 MB |
| ler | 6 | 538 MB | 78 MB |

Com o limite de 6, o pior caso de gravações simultâneas fica em ~1 GB, contra 1,7 GB ou mais sem limite. O armazenamento em partes reduziria isso cerca de 3,6 vezes na gravação e 7 vezes na leitura. Ele foi deixado para a issue #122, por decisão do usuário: exige uma tabela nova, a migração das fotos existentes e mudanças na gravação e na leitura.
