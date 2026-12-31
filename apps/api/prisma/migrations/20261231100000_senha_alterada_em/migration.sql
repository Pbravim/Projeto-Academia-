-- Instante da última mudança de senha: tokens de acesso emitidos com a senha anterior deixam de valer.
ALTER TABLE "users" ADD COLUMN "senha_alterada_em" TIMESTAMPTZ;

-- O código tem 96 bits: contar tentativas não protege e deixava um terceiro inutilizá-lo. O que se limita são os envios por hora.
ALTER TABLE "redefinicoes_senha" DROP COLUMN "tentativas";
ALTER TABLE "redefinicoes_senha" ADD COLUMN "envios" TIMESTAMPTZ[] NOT NULL DEFAULT ARRAY[]::TIMESTAMPTZ[];

-- Busca da conta sem diferenciar maiúsculas em "esqueci minha senha". Índice de expressão: o schema.prisma não o declara.
CREATE INDEX "users_email_minusculas_idx" ON "users" (lower("email"));
