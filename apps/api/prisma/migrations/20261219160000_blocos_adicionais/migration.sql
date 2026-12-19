-- Blocos adicionais de vagas (#110): projeção por bloco + registro idempotente dos eventos do provedor de cobrança.
-- Só acrescenta: nenhuma coluna ou tabela existente muda de tipo, e as colunas novas têm default ou aceitam nulo.
CREATE TYPE "TipoEventoBlocoAdicional" AS ENUM ('CONTRATACAO', 'RENOVACAO', 'CANCELAMENTO', 'EXPIRACAO');

ALTER TABLE "assinaturas_profissionais"
    ADD COLUMN "blocos_adicionais" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "capacidade_aplicada" INTEGER,
    ADD CONSTRAINT "assinaturas_profissionais_blocos_adicionais_check" CHECK ("blocos_adicionais" >= 0),
    ADD CONSTRAINT "assinaturas_profissionais_capacidade_aplicada_check" CHECK ("capacidade_aplicada" >= 0);

-- A assinatura que já elevou o limite do cadastro (guardou o limite anterior) aplicou a própria capacidade.
UPDATE "assinaturas_profissionais" SET "capacidade_aplicada" = "capacidade"
WHERE "limite_alunos_ativos_anterior" IS NOT NULL;

CREATE TABLE "blocos_adicionais" (
    "provedor" VARCHAR(40) NOT NULL,
    "bloco_id" VARCHAR(200) NOT NULL,
    "user_id" TEXT NOT NULL,
    "vigencia_inicio" TIMESTAMPTZ(3),
    "vigencia_fim" TIMESTAMPTZ(3),
    "cancelado_em" TIMESTAMPTZ(3),
    "ultimo_evento_em" TIMESTAMPTZ(3) NOT NULL,
    "atualizado_em" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "blocos_adicionais_pkey" PRIMARY KEY ("provedor", "bloco_id")
);

CREATE TABLE "eventos_bloco_adicional" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "provedor" VARCHAR(40) NOT NULL,
    "evento_id" VARCHAR(200) NOT NULL,
    "bloco_id" VARCHAR(200) NOT NULL,
    "tipo" "TipoEventoBlocoAdicional" NOT NULL,
    "ocorrido_em" TIMESTAMPTZ(3) NOT NULL,
    "vigencia_inicio" TIMESTAMPTZ(3),
    "vigencia_fim" TIMESTAMPTZ(3),
    "recebido_em" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "eventos_bloco_adicional_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "blocos_adicionais_user_id_vigencia_fim_idx" ON "blocos_adicionais"("user_id", "vigencia_fim");

CREATE UNIQUE INDEX "eventos_bloco_adicional_provedor_evento_id_key" ON "eventos_bloco_adicional"("provedor", "evento_id");

CREATE INDEX "eventos_bloco_adicional_user_id_bloco_id_idx" ON "eventos_bloco_adicional"("user_id", "bloco_id");

ALTER TABLE "blocos_adicionais" ADD CONSTRAINT "blocos_adicionais_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "eventos_bloco_adicional" ADD CONSTRAINT "eventos_bloco_adicional_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
