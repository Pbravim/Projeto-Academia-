-- Anexo privado de uma mensagem do chat. Segue a mensagem (e, por ela, a conversa
-- retida do aluno); não referencia vínculo ativo nem remetente.
CREATE TABLE "anexos_mensagem_acompanhamento" (
    "id" TEXT NOT NULL,
    "mensagem_id" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "tamanho" INTEGER NOT NULL,
    "hash" CHAR(64) NOT NULL,

    CONSTRAINT "anexos_mensagem_acompanhamento_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "anexos_mensagem_acompanhamento_tipo_check"
        CHECK ("tipo" IN ('image/jpeg', 'image/png', 'application/pdf')),
    CONSTRAINT "anexos_mensagem_acompanhamento_tamanho_check"
        CHECK ("tamanho" BETWEEN 1 AND 20000000)
);

CREATE UNIQUE INDEX "anexos_mensagem_acompanhamento_mensagem_id_key"
    ON "anexos_mensagem_acompanhamento"("mensagem_id");

ALTER TABLE "anexos_mensagem_acompanhamento" ADD CONSTRAINT "anexos_mensagem_acompanhamento_mensagem_id_fkey"
    FOREIGN KEY ("mensagem_id") REFERENCES "mensagens_acompanhamento"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

-- O binário fica em partes de até 1 MiB: cada ida ao motor do Prisma carrega no
-- máximo uma parte, em vez dos 20 MB inteiros codificados no protocolo JSON.
CREATE TABLE "partes_anexo_mensagem_acompanhamento" (
    "anexo_id" TEXT NOT NULL,
    "ordem" INTEGER NOT NULL,
    "conteudo" BYTEA NOT NULL,

    CONSTRAINT "partes_anexo_mensagem_acompanhamento_pkey" PRIMARY KEY ("anexo_id", "ordem"),
    CONSTRAINT "partes_anexo_mensagem_acompanhamento_ordem_check" CHECK ("ordem" BETWEEN 0 AND 19),
    CONSTRAINT "partes_anexo_mensagem_acompanhamento_conteudo_check"
        CHECK (octet_length("conteudo") BETWEEN 1 AND 1048576)
);

ALTER TABLE "partes_anexo_mensagem_acompanhamento" ADD CONSTRAINT "partes_anexo_mensagem_acompanhamento_anexo_id_fkey"
    FOREIGN KEY ("anexo_id") REFERENCES "anexos_mensagem_acompanhamento"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
