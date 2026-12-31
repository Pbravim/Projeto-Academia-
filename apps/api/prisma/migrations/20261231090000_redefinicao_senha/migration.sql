-- Recuperação de senha: um código de uso único por conta (só o hash), com validade e limite de tentativas.
CREATE TABLE "redefinicoes_senha" (
    "user_id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "codigo_hash" TEXT NOT NULL,
    "criado_em" TIMESTAMPTZ NOT NULL,
    "expira_em" TIMESTAMPTZ NOT NULL,
    "tentativas" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "redefinicoes_senha_pkey" PRIMARY KEY ("user_id")
);

ALTER TABLE "redefinicoes_senha" ADD CONSTRAINT "redefinicoes_senha_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
