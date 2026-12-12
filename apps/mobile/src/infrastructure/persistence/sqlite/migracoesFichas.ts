const colunasArquivamentoTreino = `ALTER TABLE treinos ADD COLUMN arquivado INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE treinos ADD COLUMN arquivado_dirty INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE treinos ADD COLUMN arquivamento_versao INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE treinos ADD COLUMN arquivamento_origem TEXT;
   ALTER TABLE treinos ADD COLUMN arquivamento_numero INTEGER NOT NULL DEFAULT 0;`;

// v26–v28: arquivamento de treinos e fichas recebidas.
export const migracoesFichas = [
  `${colunasArquivamentoTreino}
   -- O cliente anterior pode ter avançado o cursor sem ler o estado de arquivamento.
   DELETE FROM settings WHERE key = '@sync/cursor';`,

  // As branches de arquivamento e prescrições offline usavam v26 separadamente.
  `DELETE FROM settings WHERE key = '@sync/cursor'
     AND NOT EXISTS (SELECT 1 FROM pragma_table_info('treinos') WHERE name = 'arquivado');
   ${colunasArquivamentoTreino}
   CREATE TABLE IF NOT EXISTS fichas_recebidas_locais (
     conta_id TEXT NOT NULL,
     id TEXT NOT NULL,
     versao INTEGER NOT NULL,
     ficha TEXT NOT NULL,
     PRIMARY KEY (conta_id, id)
   );
   CREATE TABLE IF NOT EXISTS sessoes_prescritas_locais (
     conta_id TEXT NOT NULL,
     id TEXT NOT NULL,
     prescricao_id TEXT NOT NULL,
     iniciada_em TEXT NOT NULL,
     concluida_em TEXT,
     estado TEXT NOT NULL CHECK (estado IN ('sincronizada', 'pendente', 'erro')),
     sessao TEXT NOT NULL,
     PRIMARY KEY (conta_id, id)
   );
   CREATE INDEX IF NOT EXISTS idx_sessao_prescrita_local_ficha ON sessoes_prescritas_locais (conta_id, prescricao_id, iniciada_em);
   CREATE INDEX IF NOT EXISTS idx_sessao_prescrita_local_pendente ON sessoes_prescritas_locais (conta_id) WHERE estado = 'pendente';`,

  `ALTER TABLE fichas_recebidas_locais ADD COLUMN estado_rev INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE fichas_recebidas_locais ADD COLUMN retirada INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE fichas_recebidas_locais ADD COLUMN versao_lida INTEGER NOT NULL DEFAULT 1;
   ALTER TABLE fichas_recebidas_locais ADD COLUMN retirada_lida INTEGER NOT NULL DEFAULT 0;`,
];
