ALTER TABLE "propostas_plano_semanal"
    ADD COLUMN "substitui_prescricao_id" TEXT,
    ADD COLUMN "dia_substituicao" TEXT;

CREATE INDEX "propostas_plano_substituicao_idx"
    ON "propostas_plano_semanal" ("vinculo_id", "substitui_prescricao_id", "dia_substituicao", "enviada_em");
