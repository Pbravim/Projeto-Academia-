-- Medições corporais do aluno (circunferências e dobras), sincronizadas como o peso.
CREATE TABLE "medidas_corporais" (
    "id" TEXT NOT NULL,
    "data_registro" TEXT NOT NULL,
    "valores" JSONB NOT NULL,
    "observacao" TEXT,
    "created_at" TEXT NOT NULL,
    "updated_at" TEXT NOT NULL,
    "deleted_at" TEXT,
    "dirty" BOOLEAN NOT NULL DEFAULT true,
    "server_rev" TEXT,
    "server_updated_at" TIMESTAMPTZ,
    "user_id" TEXT NOT NULL,

    CONSTRAINT "medidas_corporais_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "medidas_corporais_server_updated_at_idx" ON "medidas_corporais"("server_updated_at");

ALTER TABLE "medidas_corporais" ADD CONSTRAINT "medidas_corporais_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
