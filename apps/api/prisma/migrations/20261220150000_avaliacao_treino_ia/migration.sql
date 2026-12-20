-- Avaliação de treino com IA (#136): relatório concluído e a decisão do personal sobre cada proposta.
-- Aditiva: tabela nova, nenhuma coluna ou dado existente é alterado.
CREATE TABLE "avaliacoes_treino_ia" (
    "id" TEXT NOT NULL,
    "personal_id" TEXT NOT NULL,
    "vinculo_id" TEXT NOT NULL,
    "impressao" VARCHAR(64) NOT NULL,
    "relatorio" JSONB NOT NULL,
    "propostas" JSONB NOT NULL,
    "fichas" JSONB NOT NULL,
    "concluida_em" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "avaliacoes_treino_ia_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "avaliacoes_treino_ia_vinculo_id_concluida_em_idx" ON "avaliacoes_treino_ia"("vinculo_id", "concluida_em");

CREATE INDEX "avaliacoes_treino_ia_personal_id_idx" ON "avaliacoes_treino_ia"("personal_id");

ALTER TABLE "avaliacoes_treino_ia" ADD CONSTRAINT "avaliacoes_treino_ia_personal_id_fkey" FOREIGN KEY ("personal_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "avaliacoes_treino_ia" ADD CONSTRAINT "avaliacoes_treino_ia_vinculo_id_personal_id_fkey" FOREIGN KEY ("vinculo_id", "personal_id") REFERENCES "vinculos_acompanhamento"("id", "personal_id") ON DELETE CASCADE ON UPDATE CASCADE;
