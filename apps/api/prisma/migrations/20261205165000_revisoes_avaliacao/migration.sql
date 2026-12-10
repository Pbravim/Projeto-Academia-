ALTER TABLE "avaliacoes" ADD COLUMN "revisao_atual" INTEGER NOT NULL DEFAULT 1;

CREATE TABLE "revisoes_avaliacao" (
  "id" TEXT NOT NULL,
  "avaliacao_id" TEXT NOT NULL,
  "revisao" INTEGER NOT NULL,
  "revisao_resultante" INTEGER NOT NULL,
  "tentativa_id" TEXT NOT NULL,
  "impressao" JSONB NOT NULL,
  "data" DATE NOT NULL,
  "objetivos" TEXT,
  "experiencia" TEXT,
  "limitacoes" TEXT,
  "observacoes" TEXT,
  "peso_kg" DOUBLE PRECISION,
  "altura_cm" DOUBLE PRECISION,
  "circunferencias" JSONB NOT NULL,
  "testes" JSONB NOT NULL,
  "fotos_ids" JSONB NOT NULL,
  "publicada_em" TIMESTAMPTZ NOT NULL,
  "corrigida_em" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "revisoes_avaliacao_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "revisoes_avaliacao_avaliacao_id_fkey" FOREIGN KEY ("avaliacao_id") REFERENCES "avaliacoes"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "revisoes_avaliacao_avaliacao_id_revisao_key" ON "revisoes_avaliacao"("avaliacao_id", "revisao");
CREATE UNIQUE INDEX "revisoes_avaliacao_avaliacao_id_tentativa_id_key" ON "revisoes_avaliacao"("avaliacao_id", "tentativa_id");
CREATE INDEX "revisoes_avaliacao_avaliacao_id_revisao_idx" ON "revisoes_avaliacao"("avaliacao_id", "revisao");

CREATE TABLE "leituras_avaliacao" (
  "avaliacao_id" TEXT NOT NULL,
  "conta_id" TEXT NOT NULL,
  "visto_revisao" INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT "leituras_avaliacao_pkey" PRIMARY KEY ("avaliacao_id", "conta_id"),
  CONSTRAINT "leituras_avaliacao_avaliacao_id_fkey" FOREIGN KEY ("avaliacao_id") REFERENCES "avaliacoes"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "leituras_avaliacao_conta_id_fkey" FOREIGN KEY ("conta_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
