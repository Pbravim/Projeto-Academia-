-- Assinatura profissional (#108): projeção por conta + registro idempotente dos eventos do provedor de cobrança.
CREATE TYPE "TipoEventoAssinaturaProfissional" AS ENUM ('ATIVACAO', 'RENOVACAO', 'RESTAURACAO', 'CANCELAMENTO', 'EXPIRACAO');

CREATE TABLE "assinaturas_profissionais" (
    "user_id" TEXT NOT NULL,
    "provedor" VARCHAR(40) NOT NULL,
    "vigencia_inicio" TIMESTAMPTZ(3),
    "vigencia_fim" TIMESTAMPTZ(3),
    "cancelada_em" TIMESTAMPTZ(3),
    "capacidade" INTEGER NOT NULL,
    "limite_alunos_ativos_anterior" INTEGER,
    "ultimo_evento_em" TIMESTAMPTZ(3) NOT NULL,
    "atualizada_em" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "assinaturas_profissionais_pkey" PRIMARY KEY ("user_id"),
    CONSTRAINT "assinaturas_profissionais_capacidade_check" CHECK ("capacidade" >= 0)
);

CREATE TABLE "eventos_assinatura_profissional" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "provedor" VARCHAR(40) NOT NULL,
    "evento_id" VARCHAR(200) NOT NULL,
    "tipo" "TipoEventoAssinaturaProfissional" NOT NULL,
    "ocorrido_em" TIMESTAMPTZ(3) NOT NULL,
    "vigencia_inicio" TIMESTAMPTZ(3),
    "vigencia_fim" TIMESTAMPTZ(3),
    "recebido_em" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "eventos_assinatura_profissional_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "eventos_assinatura_profissional_provedor_evento_id_key" ON "eventos_assinatura_profissional"("provedor", "evento_id");

CREATE INDEX "eventos_assinatura_profissional_user_id_ocorrido_em_idx" ON "eventos_assinatura_profissional"("user_id", "ocorrido_em");

ALTER TABLE "assinaturas_profissionais" ADD CONSTRAINT "assinaturas_profissionais_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "eventos_assinatura_profissional" ADD CONSTRAINT "eventos_assinatura_profissional_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
