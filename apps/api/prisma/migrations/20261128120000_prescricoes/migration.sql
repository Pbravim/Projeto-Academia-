BEGIN;

-- CreateTable
CREATE TABLE "prescricoes" (
    "id" TEXT NOT NULL,
    "vinculo_id" TEXT NOT NULL,

    CONSTRAINT "prescricoes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "versoes_prescricao" (
    "prescricao_id" TEXT NOT NULL,
    "numero" INTEGER NOT NULL,
    "nome" VARCHAR(120) NOT NULL,
    "publicada_em" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "versoes_prescricao_pkey" PRIMARY KEY ("prescricao_id","numero")
);

-- CreateTable
CREATE TABLE "exercicios_prescritos" (
    "prescricao_id" TEXT NOT NULL,
    "versao" INTEGER NOT NULL,
    "exercicio_id" TEXT NOT NULL,
    "ordem" INTEGER NOT NULL,
    "nome" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,

    CONSTRAINT "exercicios_prescritos_pkey" PRIMARY KEY ("prescricao_id","versao","exercicio_id")
);

-- CreateTable
CREATE TABLE "sessoes_prescritas" (
    "id" TEXT NOT NULL,
    "prescricao_id" TEXT NOT NULL,
    "versao" INTEGER NOT NULL,
    "iniciada_em" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "concluida_em" TIMESTAMPTZ,

    CONSTRAINT "sessoes_prescritas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "registros_sessao_prescrita" (
    "sessao_id" TEXT NOT NULL,
    "exercicio_id" TEXT NOT NULL,
    "ordem" INTEGER NOT NULL,
    "repeticoes" INTEGER,
    "carga_kg" DOUBLE PRECISION,
    "duracao_segundos" INTEGER,

    CONSTRAINT "registros_sessao_prescrita_pkey" PRIMARY KEY ("sessao_id","exercicio_id","ordem")
);

-- CreateIndex
CREATE INDEX "prescricoes_vinculo_id_idx" ON "prescricoes"("vinculo_id");

-- CreateIndex
CREATE UNIQUE INDEX "exercicios_prescritos_prescricao_id_versao_ordem_key" ON "exercicios_prescritos"("prescricao_id", "versao", "ordem");

-- CreateIndex
CREATE INDEX "sessoes_prescritas_prescricao_id_iniciada_em_idx" ON "sessoes_prescritas"("prescricao_id", "iniciada_em");

-- AddForeignKey
ALTER TABLE "prescricoes" ADD CONSTRAINT "prescricoes_vinculo_id_fkey" FOREIGN KEY ("vinculo_id") REFERENCES "vinculos_acompanhamento"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "versoes_prescricao" ADD CONSTRAINT "versoes_prescricao_prescricao_id_fkey" FOREIGN KEY ("prescricao_id") REFERENCES "prescricoes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exercicios_prescritos" ADD CONSTRAINT "exercicios_prescritos_prescricao_id_versao_fkey" FOREIGN KEY ("prescricao_id", "versao") REFERENCES "versoes_prescricao"("prescricao_id", "numero") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sessoes_prescritas" ADD CONSTRAINT "sessoes_prescritas_prescricao_id_versao_fkey" FOREIGN KEY ("prescricao_id", "versao") REFERENCES "versoes_prescricao"("prescricao_id", "numero") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "registros_sessao_prescrita" ADD CONSTRAINT "registros_sessao_prescrita_sessao_id_fkey" FOREIGN KEY ("sessao_id") REFERENCES "sessoes_prescritas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
