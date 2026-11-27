BEGIN;

ALTER TYPE "EstadoCadastroProfissional" ADD VALUE 'DEVOLVIDO';
ALTER TYPE "EstadoCadastroProfissional" ADD VALUE 'CIP_SOLICITADA';
ALTER TYPE "EstadoCadastroProfissional" ADD VALUE 'ENCERRADO';

ALTER TABLE "cadastros_profissionais"
    ADD COLUMN "rodada" INTEGER NOT NULL DEFAULT 1 CHECK ("rodada" > 0),
    ADD COLUMN "motivo" VARCHAR(500),
    ADD COLUMN "encerrado_em" TIMESTAMPTZ,
    DROP CONSTRAINT "cadastros_profissionais_revisao_check",
    ADD CONSTRAINT "cadastros_profissionais_revisao_check" CHECK (
        ("revisado_em" IS NULL AND "revisor_id" IS NULL AND "motivo" IS NULL
            AND "estado"::text IN ('PENDENTE', 'ENCERRADO'))
        OR ("revisado_em" IS NOT NULL AND "revisor_id" IS NOT NULL AND "revisor_id" <> "user_id"
            AND "estado"::text IN ('APROVADO', 'RECUSADO', 'DEVOLVIDO', 'CIP_SOLICITADA', 'ENCERRADO'))
    ),
    ADD CONSTRAINT "cadastros_profissionais_encerramento_check" CHECK (
        ("estado"::text = 'ENCERRADO') = ("encerrado_em" IS NOT NULL)
    ),
    ADD CONSTRAINT "cadastros_profissionais_motivo_check" CHECK (
        "estado"::text NOT IN ('CIP_SOLICITADA', 'DEVOLVIDO') OR ("motivo" IS NOT NULL AND btrim("motivo") <> '')
    );

CREATE TABLE "cips_cadastro_profissional" (
    "cadastro_id" TEXT PRIMARY KEY REFERENCES "cadastros_profissionais"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "tipo" VARCHAR(10) NOT NULL CHECK ("tipo" IN ('image/jpeg', 'image/png')),
    "conteudo" BYTEA NOT NULL CHECK (octet_length("conteudo") BETWEEN 1 AND 5242880)
);

CREATE TABLE "revisoes_cadastro_profissional" (
    "cadastro_id" TEXT NOT NULL REFERENCES "cadastros_profissionais"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "rodada" INTEGER NOT NULL,
    "resultado" "EstadoCadastroProfissional" NOT NULL,
    "motivo" VARCHAR(500),
    "nome" VARCHAR(160) NOT NULL,
    "numero_registro" VARCHAR(40) NOT NULL,
    "conselho_regional" VARCHAR(100) NOT NULL,
    "solicitado_em" TIMESTAMPTZ NOT NULL,
    "revisado_em" TIMESTAMPTZ NOT NULL,
    "revisor_id" TEXT NOT NULL,
    PRIMARY KEY ("cadastro_id", "rodada")
);

INSERT INTO "revisoes_cadastro_profissional" (
    "cadastro_id", "rodada", "resultado", "motivo", "nome", "numero_registro", "conselho_regional",
    "solicitado_em", "revisado_em", "revisor_id"
)
SELECT "id", "rodada", "estado", "motivo", "nome", "numero_registro", "conselho_regional",
    "solicitado_em", "revisado_em", "revisor_id"
FROM "cadastros_profissionais"
WHERE "revisado_em" IS NOT NULL;

-- Registra cada decisão na mesma escrita, inclusive durante a transição da versão anterior da API.
CREATE FUNCTION "registrar_revisao_cadastro_profissional"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO "revisoes_cadastro_profissional" (
        "cadastro_id", "rodada", "resultado", "motivo", "nome", "numero_registro", "conselho_regional",
        "solicitado_em", "revisado_em", "revisor_id"
    ) VALUES (
        NEW."id", NEW."rodada", NEW."estado", NEW."motivo", NEW."nome", NEW."numero_registro",
        NEW."conselho_regional", NEW."solicitado_em", NEW."revisado_em", NEW."revisor_id"
    );
    RETURN NEW;
END;
$$;

CREATE TRIGGER "cadastros_profissionais_historico"
    AFTER UPDATE OF "estado" ON "cadastros_profissionais"
    FOR EACH ROW WHEN (OLD."estado"::text = 'PENDENTE' AND NEW."revisado_em" IS NOT NULL
        AND NEW."estado"::text <> 'ENCERRADO')
    EXECUTE FUNCTION "registrar_revisao_cadastro_profissional"();

COMMIT;
