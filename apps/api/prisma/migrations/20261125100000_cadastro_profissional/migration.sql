CREATE TYPE "EstadoCadastroProfissional" AS ENUM ('PENDENTE', 'APROVADO', 'RECUSADO');

CREATE TABLE "cadastros_profissionais" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "nome" VARCHAR(160) NOT NULL,
    "numero_registro" VARCHAR(40) NOT NULL,
    "conselho_regional" VARCHAR(100) NOT NULL,
    "estado" "EstadoCadastroProfissional" NOT NULL DEFAULT 'PENDENTE',
    "solicitado_em" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revisado_em" TIMESTAMPTZ,
    "revisor_id" TEXT,

    CONSTRAINT "cadastros_profissionais_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "cadastros_profissionais_revisao_check" CHECK (
        ("estado" = 'PENDENTE' AND "revisado_em" IS NULL AND "revisor_id" IS NULL)
        OR ("estado" IN ('APROVADO', 'RECUSADO') AND "revisado_em" IS NOT NULL
            AND "revisor_id" IS NOT NULL AND "revisor_id" <> "user_id")
    ),
    CONSTRAINT "cadastros_profissionais_user_id_fkey" FOREIGN KEY ("user_id")
        REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "cadastros_profissionais_user_id_key" ON "cadastros_profissionais"("user_id");
CREATE INDEX "cadastros_profissionais_estado_solicitado_em_id_idx"
    ON "cadastros_profissionais"("estado", "solicitado_em", "id");
