# Contrato dos IDs de fotos de avaliação

`FotoAvaliacao.id` é um UUID opaco e imutável. Um reenvio com o mesmo conteúdo para a mesma avaliação retorna o mesmo ID; o mesmo conteúdo em outra avaliação recebe outro ID.

O ID identifica a foto dentro da avaliação e deve permanecer estável quando a #93 criar uma correção ou histórico. A #95 deve referenciar os IDs existentes junto com a avaliação e o vínculo original, sem copiar o binário nem ampliar o escopo de acesso. Uma foto nova recebe um novo ID.

O JSON expõe somente `{ id, tipo, tamanho }`. Hash, bytes e armazenamento privado não fazem parte do contrato. A leitura continua exigindo JWT, vínculo e avaliação correspondentes e uma autorização vigente para o papel solicitado.
