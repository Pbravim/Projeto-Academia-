CREATE TABLE "avisos_conta" (
    "id" TEXT NOT NULL,
    "destinatario_id" TEXT NOT NULL,
    "evento" TEXT NOT NULL,
    "evento_id" TEXT NOT NULL,
    "criado_em" TIMESTAMPTZ(3) NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT "avisos_conta_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "avisos_conta_destinatario_id_fkey" FOREIGN KEY ("destinatario_id")
        REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "avisos_conta_destinatario_evento_idx"
    ON "avisos_conta"("destinatario_id", "evento", "evento_id");
CREATE INDEX "avisos_conta_destinatario_criado_idx"
    ON "avisos_conta"("destinatario_id", "criado_em");
CREATE INDEX "convites_fila_pendente_idx"
    ON "convites_acompanhamento"("personal_id", "aceite_aguardando_vaga_em", "id")
    WHERE "aceite_aguardando_vaga_em" IS NOT NULL;
