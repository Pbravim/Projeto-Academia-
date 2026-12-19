-- Redução de capacidade (#111): Modo de consulta por vínculo e escolha prévia dos vínculos que continuam ativos.
-- Só acrescenta duas tabelas: nenhum vínculo existente entra em consulta e nenhuma coluna existente muda.
CREATE TABLE "vinculos_em_consulta" (
    "vinculo_id" TEXT NOT NULL,
    "personal_id" TEXT NOT NULL,
    "desde" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vinculos_em_consulta_pkey" PRIMARY KEY ("vinculo_id")
);

CREATE TABLE "escolhas_vinculos_ativos" (
    "vinculo_id" TEXT NOT NULL,
    "personal_id" TEXT NOT NULL,
    "escolhido_em" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "escolhas_vinculos_ativos_pkey" PRIMARY KEY ("vinculo_id")
);

CREATE INDEX "vinculos_em_consulta_personal_id_idx" ON "vinculos_em_consulta"("personal_id");

CREATE INDEX "escolhas_vinculos_ativos_personal_id_idx" ON "escolhas_vinculos_ativos"("personal_id");

ALTER TABLE "vinculos_em_consulta" ADD CONSTRAINT "vinculos_em_consulta_vinculo_id_personal_id_fkey" FOREIGN KEY ("vinculo_id", "personal_id") REFERENCES "vinculos_acompanhamento"("id", "personal_id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "escolhas_vinculos_ativos" ADD CONSTRAINT "escolhas_vinculos_ativos_vinculo_id_personal_id_fkey" FOREIGN KEY ("vinculo_id", "personal_id") REFERENCES "vinculos_acompanhamento"("id", "personal_id") ON DELETE CASCADE ON UPDATE CASCADE;
