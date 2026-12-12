CREATE TABLE "midias_exercicio_prescrito" (
  "id" TEXT PRIMARY KEY,
  "personal_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "exercicio_id" TEXT NOT NULL,
  "hash" TEXT NOT NULL,
  "tipo" TEXT NOT NULL,
  "conteudo" BYTEA NOT NULL
);
CREATE UNIQUE INDEX "midias_exercicio_prescrito_personal_id_exercicio_id_hash_key"
  ON "midias_exercicio_prescrito"("personal_id", "exercicio_id", "hash");

ALTER TABLE "exercicios_prescritos"
  ADD COLUMN "proprio" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "instrucoes" VARCHAR(2000),
  ADD COLUMN "midia_url" TEXT,
  ADD COLUMN "midia_id" TEXT REFERENCES "midias_exercicio_prescrito"("id") ON DELETE SET NULL ON UPDATE CASCADE;
