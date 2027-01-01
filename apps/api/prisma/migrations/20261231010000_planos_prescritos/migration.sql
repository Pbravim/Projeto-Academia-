-- Plano periodizado publicado pelo personal para o aluno do vínculo; uma linha por versão.
CREATE TABLE "planos_prescritos" (
    "id" TEXT NOT NULL,
    "versao" INTEGER NOT NULL,
    "vinculo_id" TEXT NOT NULL,
    "nome_personal" TEXT NOT NULL,
    "publicado_em" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "nome" TEXT NOT NULL,
    "blocos" JSONB NOT NULL,

    CONSTRAINT "planos_prescritos_pkey" PRIMARY KEY ("id","versao")
);

CREATE INDEX "planos_prescritos_vinculo_id_publicado_em_idx" ON "planos_prescritos"("vinculo_id", "publicado_em");

ALTER TABLE "planos_prescritos" ADD CONSTRAINT "planos_prescritos_vinculo_id_fkey" FOREIGN KEY ("vinculo_id") REFERENCES "vinculos_acompanhamento"("id") ON DELETE CASCADE ON UPDATE CASCADE;
