BEGIN;

ALTER TABLE "cadastros_profissionais"
    ADD COLUMN "aprovado_em" TIMESTAMPTZ,
    ADD COLUMN "validade_cip" DATE,
    ADD COLUMN "revisao_anual_em" DATE,
    ADD COLUMN "validade_analisada" DATE;

ALTER TABLE "revisoes_cadastro_profissional"
    ADD COLUMN "validade_cip" DATE;

-- A aprovação anterior habilita a consulta. A equipe confirma a vigência da carteira.
UPDATE "cadastros_profissionais" AS cadastro
SET "aprovado_em" = cadastro."revisado_em"
WHERE cadastro."estado" = 'APROVADO';

CREATE OR REPLACE FUNCTION "registrar_revisao_cadastro_profissional"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO "revisoes_cadastro_profissional" (
        "cadastro_id", "rodada", "resultado", "motivo", "nome", "numero_registro", "conselho_regional",
        "solicitado_em", "revisado_em", "revisor_id", "validade_cip"
    ) VALUES (
        NEW."id", NEW."rodada", NEW."estado", NEW."motivo", NEW."nome", NEW."numero_registro",
        NEW."conselho_regional", NEW."solicitado_em", NEW."revisado_em", NEW."revisor_id", NEW."validade_analisada"
    );
    RETURN NEW;
END;
$$;

COMMIT;
