-- P5: o aluno liga, por vínculo, o compartilhamento do relatório de ciclo; a cópia enviada pelo
-- aparelho fica em "relatorios_ciclo" e some junto com o compartilhamento.
CREATE TABLE "compartilhamentos_relatorio_ciclo" (
    "vinculo_id" TEXT NOT NULL,
    "concedido_em" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "compartilhamentos_relatorio_ciclo_pkey" PRIMARY KEY ("vinculo_id")
);

CREATE TABLE "relatorios_ciclo" (
    "vinculo_id" TEXT NOT NULL,
    "plano_id" TEXT NOT NULL,
    "versao" INTEGER NOT NULL,
    "conteudo" JSONB NOT NULL,
    "atualizado_em" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "relatorios_ciclo_pkey" PRIMARY KEY ("vinculo_id","plano_id")
);

ALTER TABLE "compartilhamentos_relatorio_ciclo" ADD CONSTRAINT "compartilhamentos_relatorio_ciclo_vinculo_id_fkey" FOREIGN KEY ("vinculo_id") REFERENCES "vinculos_acompanhamento"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "relatorios_ciclo" ADD CONSTRAINT "relatorios_ciclo_vinculo_id_fkey" FOREIGN KEY ("vinculo_id") REFERENCES "compartilhamentos_relatorio_ciclo"("vinculo_id") ON DELETE CASCADE ON UPDATE CASCADE;
