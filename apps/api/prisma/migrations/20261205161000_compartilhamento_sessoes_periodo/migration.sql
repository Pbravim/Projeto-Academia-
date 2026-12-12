CREATE TABLE compartilhamentos_sessoes (
  id TEXT PRIMARY KEY,
  vinculo_id TEXT NOT NULL UNIQUE REFERENCES vinculos_acompanhamento(id) ON DELETE CASCADE,
  inicio DATE NOT NULL,
  fim DATE NOT NULL,
  fuso VARCHAR(100) NOT NULL,
  inicio_utc TIMESTAMPTZ NOT NULL,
  fim_utc TIMESTAMPTZ NOT NULL,
  revogado_em TIMESTAMPTZ,
  CONSTRAINT compartilhamentos_sessoes_periodo_ck CHECK (inicio <= fim AND inicio_utc < fim_utc),
  CONSTRAINT compartilhamentos_sessoes_fuso_ck CHECK (length(fuso) BETWEEN 1 AND 100)
);
