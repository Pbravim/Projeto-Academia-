-- Para que serve a ficha e em que período ela vale, por versão. Versões já publicadas ficam sem os dados.
ALTER TABLE "versoes_prescricao" ADD COLUMN "objetivo" VARCHAR(300),
ADD COLUMN "vigencia_fim" DATE,
ADD COLUMN "vigencia_inicio" DATE;
