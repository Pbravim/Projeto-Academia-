-- Faixa de repetições (máximo; o campo existente é o mínimo) e esforço alvo (RIR).
ALTER TABLE "treino_exercicios" ADD COLUMN "execucoes_maximas" INTEGER;
ALTER TABLE "treino_exercicios" ADD COLUMN "rir_alvo" INTEGER;
ALTER TABLE "sessao_exercicios" ADD COLUMN "execucoes_maximas" INTEGER;
ALTER TABLE "sessao_exercicios" ADD COLUMN "rir_alvo" INTEGER;
