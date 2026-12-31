-- Treino compartilhado por código (#256): cópia do conteúdo do arquivo de exportação, com validade.
CREATE TABLE "codigos_treino" (
    "codigo" TEXT NOT NULL,
    "dono_id" TEXT NOT NULL,
    "conteudo" JSONB NOT NULL,
    "criado_em" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expira_em" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "codigos_treino_pkey" PRIMARY KEY ("codigo")
);

CREATE INDEX "codigos_treino_dono_id_idx" ON "codigos_treino"("dono_id");
CREATE INDEX "codigos_treino_expira_em_idx" ON "codigos_treino"("expira_em");

ALTER TABLE "codigos_treino" ADD CONSTRAINT "codigos_treino_dono_id_fkey" FOREIGN KEY ("dono_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
