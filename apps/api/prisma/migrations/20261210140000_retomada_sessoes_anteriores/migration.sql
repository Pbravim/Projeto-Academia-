-- #96: escolha de retorno pendente no convite e concessão própria do vínculo novo.
-- Convites antigos ou já aguardando vaga começam sem escolha (NULL) e com conjunto vazio.
ALTER TABLE "convites_acompanhamento"
    ADD COLUMN "retorno_compartilhar_sessoes" BOOLEAN,
    ADD COLUMN "retorno_sessoes_ids" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

CREATE TABLE "retornos_sessoes" (
    "id" TEXT NOT NULL,
    "vinculo_id" TEXT NOT NULL,
    "concedido_em" TIMESTAMPTZ NOT NULL,
    "revogado_em" TIMESTAMPTZ,
    CONSTRAINT "retornos_sessoes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "retornos_sessoes_vinculo_id_fkey" FOREIGN KEY ("vinculo_id")
        REFERENCES "vinculos_acompanhamento"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "retornos_sessoes_vinculo_id_key" ON "retornos_sessoes"("vinculo_id");

CREATE TABLE "retornos_sessoes_prescritas" (
    "retorno_id" TEXT NOT NULL,
    "sessao_id" TEXT NOT NULL,
    CONSTRAINT "retornos_sessoes_prescritas_pkey" PRIMARY KEY ("retorno_id", "sessao_id"),
    CONSTRAINT "retornos_sessoes_prescritas_retorno_id_fkey" FOREIGN KEY ("retorno_id")
        REFERENCES "retornos_sessoes"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "retornos_sessoes_prescritas_sessao_id_fkey" FOREIGN KEY ("sessao_id")
        REFERENCES "sessoes_prescritas"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "retornos_sessoes_prescritas_sessao_id_idx" ON "retornos_sessoes_prescritas"("sessao_id");
