-- Cota profissional de IA (#134): um uso por operação de IA do personal, idempotente pela chave da operação.
CREATE TYPE "OperacaoCotaProfissionalIa" AS ENUM ('GERACAO_TREINO', 'AVALIACAO_TREINO');

CREATE TYPE "EstadoUsoCotaProfissionalIa" AS ENUM ('RESERVADO', 'CONFIRMADO', 'LIBERADO');

CREATE TYPE "MotivoLiberacaoCotaProfissionalIa" AS ENUM ('FALHA', 'INFORMACAO_INSUFICIENTE');

CREATE TABLE "usos_cota_profissional_ia" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "chave_idempotencia" VARCHAR(200) NOT NULL,
    "operacao" "OperacaoCotaProfissionalIa" NOT NULL,
    "estado" "EstadoUsoCotaProfissionalIa" NOT NULL,
    "periodo_inicio" TIMESTAMPTZ(3) NOT NULL,
    "reservado_em" TIMESTAMPTZ(3) NOT NULL,
    "expira_em" TIMESTAMPTZ(3) NOT NULL,
    "confirmado_em" TIMESTAMPTZ(3),
    "liberado_em" TIMESTAMPTZ(3),
    "motivo_liberacao" "MotivoLiberacaoCotaProfissionalIa",

    CONSTRAINT "usos_cota_profissional_ia_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "usos_cota_profissional_ia_user_id_chave_idempotencia_key" ON "usos_cota_profissional_ia"("user_id", "chave_idempotencia");

CREATE INDEX "usos_cota_profissional_ia_user_id_periodo_inicio_estado_idx" ON "usos_cota_profissional_ia"("user_id", "periodo_inicio", "estado");

ALTER TABLE "usos_cota_profissional_ia" ADD CONSTRAINT "usos_cota_profissional_ia_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
