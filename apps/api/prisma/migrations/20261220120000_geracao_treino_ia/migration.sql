-- Geração de treino com IA (#135): proposta concluída, guardada para a repetição idempotente do pedido.
-- Aditiva: tabela nova, nenhuma coluna ou dado existente é alterado.
CREATE TABLE "geracoes_treino_ia" (
    "id" TEXT NOT NULL,
    "personal_id" TEXT NOT NULL,
    "vinculo_id" TEXT NOT NULL,
    "tipo" VARCHAR(20) NOT NULL,
    "impressao" VARCHAR(64) NOT NULL,
    "proposta" JSONB NOT NULL,
    "concluida_em" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "geracoes_treino_ia_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "geracoes_treino_ia_vinculo_id_concluida_em_idx" ON "geracoes_treino_ia"("vinculo_id", "concluida_em");

CREATE INDEX "geracoes_treino_ia_personal_id_idx" ON "geracoes_treino_ia"("personal_id");

ALTER TABLE "geracoes_treino_ia" ADD CONSTRAINT "geracoes_treino_ia_personal_id_fkey" FOREIGN KEY ("personal_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "geracoes_treino_ia" ADD CONSTRAINT "geracoes_treino_ia_vinculo_id_personal_id_fkey" FOREIGN KEY ("vinculo_id", "personal_id") REFERENCES "vinculos_acompanhamento"("id", "personal_id") ON DELETE CASCADE ON UPDATE CASCADE;
