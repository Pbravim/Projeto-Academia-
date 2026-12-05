ALTER TABLE "cadastros_profissionais"
    ADD COLUMN "limite_alunos_ativos" INTEGER NOT NULL DEFAULT 10,
    ADD CONSTRAINT "cadastros_profissionais_limite_alunos_ativos_check"
        CHECK ("limite_alunos_ativos" >= 0);

ALTER TABLE "convites_acompanhamento"
    ADD COLUMN "aceite_aguardando_vaga_em" TIMESTAMPTZ,
    ADD COLUMN "aluno_aguardando_vaga_id" TEXT,
    ADD CONSTRAINT "convites_acompanhamento_aceite_aguardando_vaga_check" CHECK (
        ("aceite_aguardando_vaga_em" IS NULL) = ("aluno_aguardando_vaga_id" IS NULL)
        AND ("aceite_aguardando_vaga_em" IS NULL OR "aceite_aguardando_vaga_em" < "expira_em")
    ),
    ADD CONSTRAINT "convites_acompanhamento_aluno_aguardando_vaga_id_fkey"
        FOREIGN KEY ("aluno_aguardando_vaga_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX "convites_acompanhamento_aluno_aguardando_vaga_id_idx"
    ON "convites_acompanhamento"("aluno_aguardando_vaga_id");
