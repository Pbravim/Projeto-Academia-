CREATE TABLE "vinculos_acompanhamento" (
    "id" TEXT NOT NULL,
    "personal_id" TEXT NOT NULL,
    "aluno_id" TEXT NOT NULL,
    "iniciado_em" TIMESTAMPTZ NOT NULL,
    "encerrado_em" TIMESTAMPTZ,
    CONSTRAINT "vinculos_acompanhamento_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "vinculos_acompanhamento_pessoas_distintas" CHECK ("personal_id" <> "aluno_id"),
    CONSTRAINT "vinculos_acompanhamento_personal_id_fkey" FOREIGN KEY ("personal_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "vinculos_acompanhamento_aluno_id_fkey" FOREIGN KEY ("aluno_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "vinculos_acompanhamento_id_personal_id_key" ON "vinculos_acompanhamento"("id", "personal_id");
-- A exclusividade vale para o vínculo ativo. Vínculos encerrados têm identidade própria.
CREATE UNIQUE INDEX "vinculos_acompanhamento_par_ativo_key"
    ON "vinculos_acompanhamento"("personal_id", "aluno_id") WHERE "encerrado_em" IS NULL;
CREATE INDEX "vinculos_acompanhamento_personal_id_idx" ON "vinculos_acompanhamento"("personal_id");
CREATE INDEX "vinculos_acompanhamento_aluno_id_idx" ON "vinculos_acompanhamento"("aluno_id");

CREATE TABLE "convites_acompanhamento" (
    "id" TEXT NOT NULL,
    "personal_id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "criado_em" TIMESTAMPTZ NOT NULL,
    "expira_em" TIMESTAMPTZ NOT NULL,
    "aceito_em" TIMESTAMPTZ,
    "vinculo_id" TEXT,
    CONSTRAINT "convites_acompanhamento_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "convites_acompanhamento_consumo" CHECK (("aceito_em" IS NULL) = ("vinculo_id" IS NULL)),
    CONSTRAINT "convites_acompanhamento_personal_id_fkey" FOREIGN KEY ("personal_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "convites_acompanhamento_vinculo_id_personal_id_fkey" FOREIGN KEY ("vinculo_id", "personal_id") REFERENCES "vinculos_acompanhamento"("id", "personal_id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "convites_acompanhamento_token_hash_key" ON "convites_acompanhamento"("token_hash");
CREATE INDEX "convites_acompanhamento_personal_id_idx" ON "convites_acompanhamento"("personal_id");
CREATE INDEX "convites_acompanhamento_vinculo_id_idx" ON "convites_acompanhamento"("vinculo_id");
