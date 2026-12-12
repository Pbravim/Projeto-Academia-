CREATE UNIQUE INDEX "vinculos_acompanhamento_id_personal_id_aluno_id_key" ON "vinculos_acompanhamento"("id", "personal_id", "aluno_id");

CREATE TABLE "pecas_divulgacao" (
    "id" TEXT NOT NULL,
    "vinculo_id" TEXT NOT NULL,
    "personal_id" TEXT NOT NULL,
    "aluno_id" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "criada_em" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revogada_em" TIMESTAMPTZ,
    "revogada_por_id" TEXT,
    CONSTRAINT "pecas_divulgacao_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pecas_divulgacao_vinculo_id_personal_id_aluno_id_fkey" FOREIGN KEY ("vinculo_id", "personal_id", "aluno_id") REFERENCES "vinculos_acompanhamento"("id", "personal_id", "aluno_id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "pecas_divulgacao_revogada_por_id_fkey" FOREIGN KEY ("revogada_por_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "pecas_divulgacao_revogacao_consistente" CHECK (("revogada_em" IS NULL) = ("revogada_por_id" IS NULL)),
    -- #102: só o aluno da peça revoga.
    CONSTRAINT "pecas_divulgacao_revogada_pelo_aluno" CHECK ("revogada_por_id" IS NULL OR "revogada_por_id" = "aluno_id")
);

CREATE UNIQUE INDEX "pecas_divulgacao_id_aluno_id_key" ON "pecas_divulgacao"("id", "aluno_id");

CREATE INDEX "pecas_divulgacao_personal_id_criada_em_idx" ON "pecas_divulgacao"("personal_id", "criada_em");
CREATE INDEX "pecas_divulgacao_aluno_id_criada_em_idx" ON "pecas_divulgacao"("aluno_id", "criada_em");

CREATE TABLE "canais_peca_divulgacao" (
    "id" TEXT NOT NULL,
    "peca_id" TEXT NOT NULL,
    "nome" VARCHAR(80) NOT NULL,
    "chave" VARCHAR(80) NOT NULL,
    "proposto_em" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "aceito_em" TIMESTAMPTZ,
    "aceito_por_id" TEXT,
    CONSTRAINT "canais_peca_divulgacao_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "canais_peca_divulgacao_peca_id_fkey" FOREIGN KEY ("peca_id") REFERENCES "pecas_divulgacao"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    -- Autoria do aceite: aceito_por_id tem de ser o aluno da própria peça (MATCH SIMPLE ignora o canal pendente).
    CONSTRAINT "canais_peca_divulgacao_peca_id_aceito_por_id_fkey" FOREIGN KEY ("peca_id", "aceito_por_id") REFERENCES "pecas_divulgacao"("id", "aluno_id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "canais_peca_divulgacao_aceite_consistente" CHECK (("aceito_em" IS NULL) = ("aceito_por_id" IS NULL))
);

CREATE UNIQUE INDEX "canais_peca_divulgacao_peca_id_chave_key" ON "canais_peca_divulgacao"("peca_id", "chave");
CREATE INDEX "canais_peca_divulgacao_peca_id_aceito_em_idx" ON "canais_peca_divulgacao"("peca_id", "aceito_em");
