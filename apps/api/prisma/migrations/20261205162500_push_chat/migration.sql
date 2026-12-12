CREATE TYPE "EstadoTentativaPush" AS ENUM ('enviando', 'aceito', 'confirmado', 'retentar', 'incerto', 'dispositivo_invalido');

CREATE TABLE "push_dispositivos" (
    "instalacao_id" TEXT NOT NULL,
    "conta_id" TEXT NOT NULL,
    "token" VARCHAR(255) NOT NULL,
    "expira_em" TIMESTAMPTZ NOT NULL,
    "atualizado_em" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "push_dispositivos_pkey" PRIMARY KEY ("instalacao_id"),
    CONSTRAINT "push_dispositivos_conta_id_fkey" FOREIGN KEY ("conta_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "push_dispositivos_token_key" ON "push_dispositivos"("token");
CREATE INDEX "push_dispositivos_conta_id_expira_em_idx" ON "push_dispositivos"("conta_id", "expira_em");

CREATE TABLE "push_eventos" (
    "id" TEXT NOT NULL,
    "mensagem_id" TEXT NOT NULL,
    "destinatario_id" TEXT NOT NULL,
    "criado_em" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "push_eventos_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "push_eventos_mensagem_id_fkey" FOREIGN KEY ("mensagem_id") REFERENCES "mensagens_acompanhamento"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "push_eventos_destinatario_id_fkey" FOREIGN KEY ("destinatario_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "push_eventos_mensagem_id_key" ON "push_eventos"("mensagem_id");
CREATE INDEX "push_eventos_criado_em_idx" ON "push_eventos"("criado_em");

CREATE TABLE "push_tentativas" (
    "evento_id" TEXT NOT NULL,
    "instalacao_id" TEXT NOT NULL,
    "estado" "EstadoTentativaPush" NOT NULL,
    "ticket_id" TEXT,
    "tentativas" INTEGER NOT NULL DEFAULT 1,
    "tentar_apos" TIMESTAMPTZ,
    "atualizado_em" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "push_tentativas_pkey" PRIMARY KEY ("evento_id", "instalacao_id"),
    CONSTRAINT "push_tentativas_evento_id_fkey" FOREIGN KEY ("evento_id") REFERENCES "push_eventos"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "push_tentativas_instalacao_id_fkey" FOREIGN KEY ("instalacao_id") REFERENCES "push_dispositivos"("instalacao_id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "push_tentativas_estado_tentar_apos_idx" ON "push_tentativas"("estado", "tentar_apos");
