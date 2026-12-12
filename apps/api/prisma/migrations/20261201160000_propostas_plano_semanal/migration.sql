CREATE TABLE "propostas_plano_semanal" (
  "id" TEXT PRIMARY KEY,
  "vinculo_id" TEXT NOT NULL REFERENCES "vinculos_acompanhamento"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "nome_personal" TEXT NOT NULL,
  "enviada_em" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "dias" JSONB NOT NULL
);

CREATE INDEX "propostas_plano_semanal_vinculo_id_enviada_em_idx"
  ON "propostas_plano_semanal"("vinculo_id", "enviada_em");
