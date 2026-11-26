CREATE TABLE "liberacoes_piloto_profissional" (
    "id" SERIAL NOT NULL,
    "user_id" TEXT NOT NULL,
    "concedido_por" TEXT NOT NULL,
    "concedido_em" TIMESTAMPTZ(3) NOT NULL,
    "revogado_por" TEXT,
    "revogado_em" TIMESTAMPTZ(3),

    CONSTRAINT "liberacoes_piloto_profissional_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "liberacoes_piloto_profissional_revogacao_check" CHECK (
        ("revogado_por" IS NULL) = ("revogado_em" IS NULL)
    ),
    CONSTRAINT "liberacoes_piloto_profissional_user_id_fkey" FOREIGN KEY ("user_id")
        REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "liberacoes_piloto_profissional_user_id_id_idx"
    ON "liberacoes_piloto_profissional"("user_id", "id");
CREATE UNIQUE INDEX "liberacoes_piloto_profissional_ativa_key"
    ON "liberacoes_piloto_profissional"("user_id") WHERE "revogado_em" IS NULL;
