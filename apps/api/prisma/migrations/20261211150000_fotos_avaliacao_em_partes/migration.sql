-- #122: o binário da foto de avaliação sai do BYTEA único e passa a partes de 1 MiB,
-- como os anexos do chat (#100). IDs, hash, tipo e tamanho das fotos não mudam.
CREATE TABLE "partes_foto_avaliacao" (
    "foto_id" TEXT NOT NULL,
    "ordem" INTEGER NOT NULL,
    "conteudo" BYTEA NOT NULL,

    CONSTRAINT "partes_foto_avaliacao_pkey" PRIMARY KEY ("foto_id", "ordem"),
    CONSTRAINT "partes_foto_avaliacao_ordem_check" CHECK ("ordem" BETWEEN 0 AND 19),
    CONSTRAINT "partes_foto_avaliacao_conteudo_check"
        CHECK (octet_length("conteudo") BETWEEN 1 AND 1048576)
);

ALTER TABLE "partes_foto_avaliacao" ADD CONSTRAINT "partes_foto_avaliacao_foto_id_fkey"
    FOREIGN KEY ("foto_id") REFERENCES "fotos_avaliacao"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

-- Copia as fotos existentes, fatiando cada uma em partes de 1 MiB na ordem do conteúdo.
INSERT INTO "partes_foto_avaliacao" ("foto_id", "ordem", "conteudo")
SELECT f."id", p."ordem", substring(f."conteudo" FROM p."ordem" * 1048576 + 1 FOR 1048576)
FROM "fotos_avaliacao" f
CROSS JOIN LATERAL generate_series(0, (octet_length(f."conteudo") - 1) / 1048576) AS p("ordem")
WHERE octet_length(f."conteudo") > 0;

ALTER TABLE "fotos_avaliacao" DROP COLUMN "conteudo";
