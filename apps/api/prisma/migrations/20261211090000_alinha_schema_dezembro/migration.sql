-- Alinha o banco ao schema.prisma (macro de dezembro, achado 2 da revisão grande). Sem mudança de dados.

-- #94: a FK nasceu com REFERENCES inline (ON UPDATE NO ACTION); o schema, como todas as outras FKs, usa ON UPDATE CASCADE.
ALTER TABLE "compartilhamentos_sessoes" DROP CONSTRAINT "compartilhamentos_sessoes_vinculo_id_fkey";
ALTER TABLE "compartilhamentos_sessoes" ADD CONSTRAINT "compartilhamentos_sessoes_vinculo_id_fkey"
    FOREIGN KEY ("vinculo_id") REFERENCES "vinculos_acompanhamento"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- init: UNIQUE redundante com a PK ("user_id", "key") de user_settings.
DROP INDEX IF EXISTS "user_settings_user_id_key_key";
