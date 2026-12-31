import type {
  AderenciaRelatorioCiclo, AlterarCompartilhamentoRelatorioCiclo, BlocoRelatorioCiclo, CargaRelatorioCiclo,
  CompartilhamentoRelatorioCiclo, EnviarRelatorioCiclo, EstadoRelatorioCiclo, MedidaRelatorioCiclo, ObjetivoBlocoPrescrito,
  PontoMedidaRelatorioCiclo, RelatorioCicloRecebido, RelatoriosCicloDoVinculo, SemanaRelatorioCiclo,
} from '@academia/contracts';
import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsObject, IsString, IsUUID, Length, Matches, Max, Min, ValidateIf, ValidateNested,
} from 'class-validator';

import { objetivosDoBloco } from './plano-prescrito-conteudo';
import {
  chaveDeMedida, estadosDoRelatorio, MAXIMO_BLOCOS_DO_RELATORIO, MAXIMO_CARGA_KG, MAXIMO_CARGAS_DO_RELATORIO, MAXIMO_CONTAGEM,
  MAXIMO_GRUPOS_DO_RELATORIO, MAXIMO_MEDIDA, MAXIMO_MEDIDAS_DO_RELATORIO, MAXIMO_NOME, MAXIMO_SEMANAS_DO_RELATORIO, MAXIMO_SEMANAS_LISTADAS,
} from './relatorio-ciclo-conteudo';

const dataIso = /^\d{4}-\d{2}-\d{2}$/;
const preenchido = (_: unknown, valor: unknown) => valor !== null && valor !== undefined;
const contagem = { type: 'integer', minimum: 0, maximum: MAXIMO_CONTAGEM } as const;

export class AderenciaRelatorioCicloDto implements AderenciaRelatorioCiclo {
  @ApiProperty({ ...contagem, description: 'Dias com treino feito.' })
  @IsInt() @Min(0) @Max(MAXIMO_CONTAGEM)
  feitos!: number;

  @ApiProperty({ ...contagem, description: 'Dias com treino previsto.' })
  @IsInt() @Min(0) @Max(MAXIMO_CONTAGEM)
  previstos!: number;

  @ApiProperty({ ...contagem, description: 'Dias previstos cumpridos; nunca passa de `previstos`.' })
  @IsInt() @Min(0) @Max(MAXIMO_CONTAGEM)
  cumpridos!: number;

  @ApiProperty({ type: 'integer', minimum: 0, maximum: 100, nullable: true, description: 'Nulo quando nada estava previsto.' })
  @ValidateIf(preenchido) @IsInt() @Min(0) @Max(100)
  percentual!: number | null;
}

export class SemanaRelatorioCicloDto extends AderenciaRelatorioCicloDto implements SemanaRelatorioCiclo {
  @ApiProperty({ type: 'integer', minimum: 1, maximum: MAXIMO_SEMANAS_DO_RELATORIO })
  @IsInt() @Min(1) @Max(MAXIMO_SEMANAS_DO_RELATORIO)
  numero!: number;

  @ApiProperty({ description: 'A semana ainda não terminou.' })
  @IsBoolean()
  parcial!: boolean;
}

export class BlocoRelatorioCicloDto extends AderenciaRelatorioCicloDto implements BlocoRelatorioCiclo {
  @ApiProperty({ minLength: 1, maxLength: MAXIMO_NOME })
  @IsString() @Length(1, MAXIMO_NOME)
  nome!: string;

  @ApiProperty({ enum: objetivosDoBloco })
  @IsIn(objetivosDoBloco)
  objetivo!: ObjetivoBlocoPrescrito;

  @ApiProperty({ type: 'integer', minimum: 1, maximum: MAXIMO_SEMANAS_DO_RELATORIO })
  @IsInt() @Min(1) @Max(MAXIMO_SEMANAS_DO_RELATORIO)
  semanaInicial!: number;

  @ApiProperty({ type: 'integer', minimum: 1, maximum: MAXIMO_SEMANAS_DO_RELATORIO, nullable: true, description: 'Nulo = bloco sem fim.' })
  @ValidateIf(preenchido) @IsInt() @Min(1) @Max(MAXIMO_SEMANAS_DO_RELATORIO)
  semanaFinal!: number | null;

  @ApiProperty({ ...contagem, description: 'Séries válidas feitas no bloco.' })
  @IsInt() @Min(0) @Max(MAXIMO_CONTAGEM)
  series!: number;

  @ApiProperty({ description: 'O bloco ainda não começou.' })
  @IsBoolean()
  futuro!: boolean;
}

export class VolumeRelatorioCicloDto {
  @ApiProperty({ minLength: 1, maxLength: MAXIMO_NOME })
  @IsString() @Length(1, MAXIMO_NOME)
  grupo!: string;

  @ApiProperty(contagem)
  @IsInt() @Min(0) @Max(MAXIMO_CONTAGEM)
  series!: number;
}

export class CargaRelatorioCicloDto implements CargaRelatorioCiclo {
  @ApiProperty({ minLength: 1, maxLength: MAXIMO_NOME })
  @IsString() @Length(1, MAXIMO_NOME)
  nome!: string;

  @ApiProperty({ minimum: 0, maximum: MAXIMO_CARGA_KG, description: 'Maior carga da primeira sessão do exercício no ciclo.' })
  @IsNumber() @Min(0) @Max(MAXIMO_CARGA_KG)
  primeiraKg!: number;

  @ApiProperty({ minimum: 0, maximum: MAXIMO_CARGA_KG, description: 'Maior carga do ciclo.' })
  @IsNumber() @Min(0) @Max(MAXIMO_CARGA_KG)
  melhorKg!: number;

  @ApiProperty({ type: 'integer', minimum: 1, maximum: MAXIMO_CONTAGEM })
  @IsInt() @Min(1) @Max(MAXIMO_CONTAGEM)
  sessoes!: number;
}

export class PontoMedidaRelatorioCicloDto implements PontoMedidaRelatorioCiclo {
  @ApiProperty({ minimum: 0, maximum: MAXIMO_MEDIDA })
  @IsNumber() @Min(0) @Max(MAXIMO_MEDIDA)
  valor!: number;

  @ApiProperty({ format: 'date' })
  @Matches(dataIso)
  data!: string;
}

export class MedidaRelatorioCicloDto implements MedidaRelatorioCiclo {
  @ApiProperty({ pattern: chaveDeMedida.source, description: '`peso` (kg), `gordura` (%), `circ.<região>` (cm) ou `dobra.<local>` (mm).' })
  @Matches(chaveDeMedida)
  chave!: string;

  @ApiProperty({ type: PontoMedidaRelatorioCicloDto, nullable: true })
  @ValidateIf(preenchido) @IsObject() @ValidateNested() @Type(() => PontoMedidaRelatorioCicloDto)
  inicial!: PontoMedidaRelatorioCicloDto | null;

  @ApiProperty({ type: PontoMedidaRelatorioCicloDto, nullable: true })
  @ValidateIf(preenchido) @IsObject() @ValidateNested() @Type(() => PontoMedidaRelatorioCicloDto)
  final!: PontoMedidaRelatorioCicloDto | null;
}

export class EnviarRelatorioCicloDto implements EnviarRelatorioCiclo {
  @ApiProperty({ format: 'uuid', description: 'Plano publicado pelo personal deste vínculo.' })
  @IsUUID()
  planoId!: string;

  @ApiProperty({ type: 'integer', minimum: 1, maximum: 2147483647, description: 'Versão do plano que o aluno está usando.' })
  @IsInt() @Min(1) @Max(2147483647)
  versao!: number;

  @ApiProperty({ enum: estadosDoRelatorio })
  @IsIn(estadosDoRelatorio)
  estado!: EstadoRelatorioCiclo;

  @ApiProperty({ format: 'date' })
  @Matches(dataIso)
  inicio!: string;

  @ApiProperty({ format: 'date', nullable: true, description: 'Nulo quando algum bloco não tem fim.' })
  @ValidateIf(preenchido) @Matches(dataIso)
  fim!: string | null;

  @ApiProperty({ format: 'date', description: 'Último dia que entrou nas contas.' })
  @Matches(dataIso)
  ate!: string;

  @ApiProperty({ type: 'integer', minimum: 0, maximum: MAXIMO_SEMANAS_DO_RELATORIO })
  @IsInt() @Min(0) @Max(MAXIMO_SEMANAS_DO_RELATORIO)
  semanasDecorridas!: number;

  @ApiProperty({ type: 'integer', minimum: 1, maximum: MAXIMO_SEMANAS_DO_RELATORIO, nullable: true })
  @ValidateIf(preenchido) @IsInt() @Min(1) @Max(MAXIMO_SEMANAS_DO_RELATORIO)
  totalSemanas!: number | null;

  @ApiProperty({ type: AderenciaRelatorioCicloDto })
  @IsObject() @ValidateNested() @Type(() => AderenciaRelatorioCicloDto)
  aderencia!: AderenciaRelatorioCicloDto;

  @ApiProperty({ type: [SemanaRelatorioCicloDto], maxItems: MAXIMO_SEMANAS_LISTADAS })
  @IsArray() @ArrayMaxSize(MAXIMO_SEMANAS_LISTADAS) @ValidateNested({ each: true }) @Type(() => SemanaRelatorioCicloDto)
  semanas!: SemanaRelatorioCicloDto[];

  @ApiProperty({ type: [BlocoRelatorioCicloDto], maxItems: MAXIMO_BLOCOS_DO_RELATORIO })
  @IsArray() @ArrayMaxSize(MAXIMO_BLOCOS_DO_RELATORIO) @ValidateNested({ each: true }) @Type(() => BlocoRelatorioCicloDto)
  blocos!: BlocoRelatorioCicloDto[];

  @ApiProperty(contagem)
  @IsInt() @Min(0) @Max(MAXIMO_CONTAGEM)
  totalSeries!: number;

  @ApiProperty({ type: [VolumeRelatorioCicloDto], maxItems: MAXIMO_GRUPOS_DO_RELATORIO })
  @IsArray() @ArrayMaxSize(MAXIMO_GRUPOS_DO_RELATORIO) @ValidateNested({ each: true }) @Type(() => VolumeRelatorioCicloDto)
  volume!: VolumeRelatorioCicloDto[];

  @ApiProperty({ type: [CargaRelatorioCicloDto], maxItems: MAXIMO_CARGAS_DO_RELATORIO })
  @IsArray() @ArrayMaxSize(MAXIMO_CARGAS_DO_RELATORIO) @ValidateNested({ each: true }) @Type(() => CargaRelatorioCicloDto)
  cargas!: CargaRelatorioCicloDto[];

  @ApiProperty({ type: [MedidaRelatorioCicloDto], maxItems: MAXIMO_MEDIDAS_DO_RELATORIO })
  @IsArray() @ArrayMaxSize(MAXIMO_MEDIDAS_DO_RELATORIO) @ValidateNested({ each: true }) @Type(() => MedidaRelatorioCicloDto)
  medidas!: MedidaRelatorioCicloDto[];
}

export class RelatorioCicloRecebidoDto extends EnviarRelatorioCicloDto implements RelatorioCicloRecebido {
  @ApiProperty() nomePlano!: string;
  @ApiProperty({ format: 'date-time' }) atualizadoEm!: string;
}

export class RelatorioCicloEnviadoDto {
  @ApiProperty({ format: 'date-time' }) atualizadoEm!: string;
}

export class AlterarCompartilhamentoRelatorioCicloDto implements AlterarCompartilhamentoRelatorioCiclo {
  @ApiProperty({ description: 'Desligar apaga as cópias já enviadas.' })
  @IsBoolean()
  compartilhando!: boolean;
}

export class CompartilhamentoRelatorioCicloDto implements CompartilhamentoRelatorioCiclo {
  @ApiProperty() compartilhando!: boolean;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) desde!: string | null;
}

export class RelatoriosCicloDoVinculoDto implements RelatoriosCicloDoVinculo {
  @ApiProperty({ description: 'Falso = o aluno não compartilha o relatório neste vínculo.' }) compartilhando!: boolean;
  @ApiProperty({ type: [RelatorioCicloRecebidoDto] }) relatorios!: RelatorioCicloRecebidoDto[];
}
