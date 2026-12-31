-- Trechos já vividos de um plano antes de uma mudança de posição do aluno (issue #254).
ALTER TABLE "planos" ADD COLUMN "historico_inicio" JSONB;
