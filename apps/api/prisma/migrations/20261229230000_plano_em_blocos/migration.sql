-- Plano de treino em blocos (#196): backup do plano e da semana de cada bloco.
-- Aditiva: duas tabelas novas, nenhuma coluna ou dado existente é alterado.
-- A chave é (user_id, id): o id vem do aparelho e todo aparelho nasce com o
-- mesmo plano padrão.
CREATE TABLE "planos" (
    "user_id" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "data_inicio" TEXT,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TEXT NOT NULL,
    "updated_at" TEXT NOT NULL,
    "deleted_at" TEXT,
    "server_updated_at" TIMESTAMPTZ,

    CONSTRAINT "planos_pkey" PRIMARY KEY ("user_id","id")
);

CREATE TABLE "plano_blocos" (
    "user_id" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "plano_id" TEXT NOT NULL,
    "ordem" INTEGER NOT NULL,
    "nome" TEXT NOT NULL,
    "objetivo" TEXT NOT NULL DEFAULT 'livre',
    "semanas" INTEGER,
    "regra" TEXT NOT NULL DEFAULT 'livre',
    "regra_params" TEXT,
    "semana" JSONB NOT NULL,
    "updated_at" TEXT NOT NULL,
    "deleted_at" TEXT,
    "server_updated_at" TIMESTAMPTZ,

    CONSTRAINT "plano_blocos_pkey" PRIMARY KEY ("user_id","id")
);

CREATE INDEX "planos_server_updated_at_idx" ON "planos"("server_updated_at");

CREATE INDEX "plano_blocos_server_updated_at_idx" ON "plano_blocos"("server_updated_at");

CREATE INDEX "plano_blocos_user_id_plano_id_idx" ON "plano_blocos"("user_id", "plano_id");

ALTER TABLE "planos" ADD CONSTRAINT "planos_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "plano_blocos" ADD CONSTRAINT "plano_blocos_user_id_plano_id_fkey" FOREIGN KEY ("user_id", "plano_id") REFERENCES "planos"("user_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
