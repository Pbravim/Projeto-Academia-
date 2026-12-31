-- Onde o aluno continua ao aplicar a versão (issue #254): índice do bloco, semana nele e a versão em que o personal
-- escolheu (as versões seguintes herdam). Nulos enquanto nenhuma escolha foi feita.
ALTER TABLE "planos_prescritos" ADD COLUMN "posicao_bloco" INTEGER;
ALTER TABLE "planos_prescritos" ADD COLUMN "posicao_semana" INTEGER;
ALTER TABLE "planos_prescritos" ADD COLUMN "posicao_desde" INTEGER;
