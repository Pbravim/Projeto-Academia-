-- Chaves estrangeiras que estavam sem índice. Ao excluir uma conta, a cascata procura as linhas filhas de cada linha
-- apagada; sem índice, cada busca lê a tabela inteira e uma conta com histórico longo não cabe numa transação.
CREATE INDEX "exercicios_prescritos_midia_id_idx" ON "exercicios_prescritos"("midia_id");
CREATE INDEX "exercises_user_id_idx" ON "exercises"("user_id");
CREATE INDEX "leituras_avaliacao_conta_id_idx" ON "leituras_avaliacao"("conta_id");
CREATE INDEX "medidas_corporais_user_id_idx" ON "medidas_corporais"("user_id");
CREATE INDEX "pecas_divulgacao_revogada_por_id_idx" ON "pecas_divulgacao"("revogada_por_id");
CREATE INDEX "push_eventos_destinatario_id_idx" ON "push_eventos"("destinatario_id");
CREATE INDEX "push_tentativas_instalacao_id_idx" ON "push_tentativas"("instalacao_id");
CREATE INDEX "refresh_tokens_user_id_idx" ON "refresh_tokens"("user_id");
CREATE INDEX "registros_peso_user_id_idx" ON "registros_peso"("user_id");
CREATE INDEX "series_registradas_sessao_exercicio_id_idx" ON "series_registradas"("sessao_exercicio_id");
CREATE INDEX "sessao_exercicios_sessao_treino_id_idx" ON "sessao_exercicios"("sessao_treino_id");
CREATE INDEX "sessao_treinos_treino_id_idx" ON "sessao_treinos"("treino_id");
CREATE INDEX "sessao_treinos_user_id_idx" ON "sessao_treinos"("user_id");
CREATE INDEX "treino_exercicios_treino_id_idx" ON "treino_exercicios"("treino_id");
CREATE INDEX "treinos_user_id_idx" ON "treinos"("user_id");
