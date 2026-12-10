CREATE TABLE "fotos_avaliacao" (
    "id" TEXT NOT NULL,
    "avaliacao_id" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "tamanho" INTEGER NOT NULL,
    "hash" TEXT NOT NULL,
    "conteudo" BYTEA NOT NULL,

    CONSTRAINT "fotos_avaliacao_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "fotos_avaliacao_avaliacao_id_hash_key"
    ON "fotos_avaliacao"("avaliacao_id", "hash");
CREATE INDEX "fotos_avaliacao_avaliacao_id_idx" ON "fotos_avaliacao"("avaliacao_id");

ALTER TABLE "fotos_avaliacao" ADD CONSTRAINT "fotos_avaliacao_avaliacao_id_fkey"
    FOREIGN KEY ("avaliacao_id") REFERENCES "avaliacoes"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
