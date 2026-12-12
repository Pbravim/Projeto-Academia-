-- #95: concessões revogáveis por item (avaliação publicada ou foto) para um vínculo destinatário.
-- As chaves compostas amarram cada concessão à cadeia item → avaliação → vínculo de origem → aluno
-- e ao mesmo aluno do vínculo destinatário, sem permitir permissões órfãs ou de outro aluno.
CREATE UNIQUE INDEX "vinculos_acompanhamento_id_aluno_id_key" ON "vinculos_acompanhamento"("id", "aluno_id");
CREATE UNIQUE INDEX "avaliacoes_id_vinculo_id_key" ON "avaliacoes"("id", "vinculo_id");
CREATE UNIQUE INDEX "fotos_avaliacao_id_avaliacao_id_key" ON "fotos_avaliacao"("id", "avaliacao_id");

CREATE TABLE "compartilhamentos_avaliacoes" (
    "id" TEXT NOT NULL,
    "vinculo_id" TEXT NOT NULL,
    "aluno_id" TEXT NOT NULL,
    "vinculo_origem_id" TEXT NOT NULL,
    "avaliacao_id" TEXT NOT NULL,
    "revisao" INTEGER NOT NULL,
    "concedido_em" TIMESTAMPTZ NOT NULL,
    "revogado_em" TIMESTAMPTZ,

    CONSTRAINT "compartilhamentos_avaliacoes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "compartilhamentos_avaliacoes_revisao_ck" CHECK ("revisao" >= 1)
);

CREATE UNIQUE INDEX "compartilhamentos_avaliacoes_vinculo_id_avaliacao_id_key"
    ON "compartilhamentos_avaliacoes"("vinculo_id", "avaliacao_id");
CREATE INDEX "compartilhamentos_avaliacoes_vinculo_id_concedido_em_idx"
    ON "compartilhamentos_avaliacoes"("vinculo_id", "concedido_em");
CREATE INDEX "compartilhamentos_avaliacoes_avaliacao_id_vinculo_origem_id_idx"
    ON "compartilhamentos_avaliacoes"("avaliacao_id", "vinculo_origem_id");
CREATE INDEX "compartilhamentos_avaliacoes_vinculo_origem_id_aluno_id_idx"
    ON "compartilhamentos_avaliacoes"("vinculo_origem_id", "aluno_id");

ALTER TABLE "compartilhamentos_avaliacoes" ADD CONSTRAINT "compartilhamentos_avaliacoes_vinculo_id_aluno_id_fkey"
    FOREIGN KEY ("vinculo_id", "aluno_id") REFERENCES "vinculos_acompanhamento"("id", "aluno_id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "compartilhamentos_avaliacoes" ADD CONSTRAINT "compartilhamentos_avaliacoes_vinculo_origem_id_aluno_id_fkey"
    FOREIGN KEY ("vinculo_origem_id", "aluno_id") REFERENCES "vinculos_acompanhamento"("id", "aluno_id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "compartilhamentos_avaliacoes" ADD CONSTRAINT "compartilhamentos_avaliacoes_avaliacao_id_vinculo_origem_i_fkey"
    FOREIGN KEY ("avaliacao_id", "vinculo_origem_id") REFERENCES "avaliacoes"("id", "vinculo_id")
    ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "compartilhamentos_fotos" (
    "id" TEXT NOT NULL,
    "vinculo_id" TEXT NOT NULL,
    "aluno_id" TEXT NOT NULL,
    "vinculo_origem_id" TEXT NOT NULL,
    "avaliacao_id" TEXT NOT NULL,
    "foto_id" TEXT NOT NULL,
    "concedido_em" TIMESTAMPTZ NOT NULL,
    "revogado_em" TIMESTAMPTZ,

    CONSTRAINT "compartilhamentos_fotos_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "compartilhamentos_fotos_vinculo_id_foto_id_key"
    ON "compartilhamentos_fotos"("vinculo_id", "foto_id");
CREATE INDEX "compartilhamentos_fotos_vinculo_id_concedido_em_idx"
    ON "compartilhamentos_fotos"("vinculo_id", "concedido_em");
CREATE INDEX "compartilhamentos_fotos_foto_id_avaliacao_id_idx"
    ON "compartilhamentos_fotos"("foto_id", "avaliacao_id");
CREATE INDEX "compartilhamentos_fotos_avaliacao_id_vinculo_origem_id_idx"
    ON "compartilhamentos_fotos"("avaliacao_id", "vinculo_origem_id");
CREATE INDEX "compartilhamentos_fotos_vinculo_origem_id_aluno_id_idx"
    ON "compartilhamentos_fotos"("vinculo_origem_id", "aluno_id");

ALTER TABLE "compartilhamentos_fotos" ADD CONSTRAINT "compartilhamentos_fotos_vinculo_id_aluno_id_fkey"
    FOREIGN KEY ("vinculo_id", "aluno_id") REFERENCES "vinculos_acompanhamento"("id", "aluno_id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "compartilhamentos_fotos" ADD CONSTRAINT "compartilhamentos_fotos_vinculo_origem_id_aluno_id_fkey"
    FOREIGN KEY ("vinculo_origem_id", "aluno_id") REFERENCES "vinculos_acompanhamento"("id", "aluno_id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "compartilhamentos_fotos" ADD CONSTRAINT "compartilhamentos_fotos_avaliacao_id_vinculo_origem_id_fkey"
    FOREIGN KEY ("avaliacao_id", "vinculo_origem_id") REFERENCES "avaliacoes"("id", "vinculo_id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "compartilhamentos_fotos" ADD CONSTRAINT "compartilhamentos_fotos_foto_id_avaliacao_id_fkey"
    FOREIGN KEY ("foto_id", "avaliacao_id") REFERENCES "fotos_avaliacao"("id", "avaliacao_id")
    ON DELETE CASCADE ON UPDATE CASCADE;
