CREATE TYPE "AutorMensagemAcompanhamento" AS ENUM ('aluno', 'personal');

-- O histórico pertence ao aluno. A remoção do vínculo desassocia a conversa.
CREATE TABLE "conversas_acompanhamento" (
    "vinculo_id" TEXT NOT NULL,
    "vinculo_atual_id" TEXT,
    "aluno_id" TEXT NOT NULL,
    "nome_personal" TEXT,
    "iniciado_em" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "conversas_acompanhamento_pkey" PRIMARY KEY ("vinculo_id"),
    CONSTRAINT "conversas_acompanhamento_vinculo_consistente" CHECK ("vinculo_atual_id" = "vinculo_id"),
    CONSTRAINT "conversas_acompanhamento_vinculo_atual_id_fkey" FOREIGN KEY ("vinculo_atual_id") REFERENCES "vinculos_acompanhamento"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "conversas_acompanhamento_aluno_id_fkey" FOREIGN KEY ("aluno_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "conversas_acompanhamento_vinculo_atual_id_key" ON "conversas_acompanhamento"("vinculo_atual_id");
CREATE INDEX "conversas_acompanhamento_aluno_id_vinculo_atual_id_idx" ON "conversas_acompanhamento"("aluno_id", "vinculo_atual_id");

CREATE TABLE "mensagens_acompanhamento" (
    "id" TEXT NOT NULL,
    "vinculo_id" TEXT NOT NULL,
    "autor" "AutorMensagemAcompanhamento" NOT NULL,
    "tentativa_id" TEXT NOT NULL,
    "texto" VARCHAR(2000) NOT NULL,
    "enviada_em" TIMESTAMPTZ(3) NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT "mensagens_acompanhamento_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "mensagens_acompanhamento_vinculo_id_fkey" FOREIGN KEY ("vinculo_id") REFERENCES "conversas_acompanhamento"("vinculo_id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "mensagens_acompanhamento_vinculo_id_autor_tentativa_id_key" ON "mensagens_acompanhamento"("vinculo_id", "autor", "tentativa_id");
CREATE INDEX "mensagens_acompanhamento_vinculo_id_enviada_em_id_idx" ON "mensagens_acompanhamento"("vinculo_id", "enviada_em", "id");
