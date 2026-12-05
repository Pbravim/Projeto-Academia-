CREATE TABLE "avaliacoes" (
    "id" TEXT NOT NULL,
    "vinculo_id" TEXT NOT NULL,
    "data" DATE NOT NULL,
    "objetivos" TEXT,
    "experiencia" TEXT,
    "limitacoes" TEXT,
    "observacoes" TEXT,
    "peso_kg" DOUBLE PRECISION,
    "altura_cm" DOUBLE PRECISION,
    "circunferencias" JSONB NOT NULL DEFAULT '[]',
    "testes" JSONB NOT NULL DEFAULT '[]',
    "publicada_em" TIMESTAMPTZ,

    CONSTRAINT "avaliacoes_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "avaliacoes_vinculo_id_data_idx" ON "avaliacoes"("vinculo_id", "data");

ALTER TABLE "avaliacoes" ADD CONSTRAINT "avaliacoes_vinculo_id_fkey"
    FOREIGN KEY ("vinculo_id") REFERENCES "vinculos_acompanhamento"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
