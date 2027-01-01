import type {
ExerciseAlternativeSyncRow,   ExerciseSyncRow, MedidaCorporalSyncRow, PlanoBlocoSyncRow, PlanoSemanaSync, PlanoSyncRow, RegistroPesoSyncRow, SerieRegistradaSyncRow, SerieSegmentoSyncRow,   SessaoExercicioSyncRow, SessaoTreinoSyncRow,
SyncChanges, SyncRequest,
TrechoDoHistorico,
TreinoExercicioSyncRow, TreinoSyncRow,   UserSettingSyncRow, } from '@academia/contracts';
import { Type } from 'class-transformer';
import {
  IsArray, IsBoolean, IsDefined, IsIn, IsInt, IsISO8601, IsNumber, IsObject,
  IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, registerDecorator, ValidateIf, ValidateNested,
} from 'class-validator';

import { historicoDoInicioValido } from './historico-do-inicio';

// Wire DTOs for POST /sync. Same shape as the @academia/contracts interfaces, but as
// classes so the global ValidationPipe (whitelist+transform) actually validates the body
// and strips server-managed fields (dirty, serverUpdatedAt, userId) sent by a client.
// MaxLength on free-text mirrors the mobile input limits, generously.

const TEXT_MAX = 10_000;

export class ExerciseSyncRowDto implements ExerciseSyncRow {
  @IsString() @MaxLength(255)
  id: string;

  @IsISO8601()
  updatedAt: string;

  @IsOptional() @IsISO8601()
  deletedAt: string | null;

  @IsString() @MaxLength(255)
  name: string;

  @IsString() @MaxLength(255)
  normalizedName: string;

  @IsString() @MaxLength(255)
  groupMuscle: string;

  @IsString() @MaxLength(255)
  category: string;

  @IsOptional() @IsString() @MaxLength(255)
  equipment: string | null;

  @IsString() @MaxLength(50)
  loadUnit: string;

  @IsBoolean()
  isCustom: boolean;

  @IsOptional() @IsString() @MaxLength(TEXT_MAX)
  mediaOnline: string | null;

  @IsOptional() @IsString() @MaxLength(TEXT_MAX)
  mediaLocal: string | null;

  @IsOptional() @IsString() @MaxLength(TEXT_MAX)
  musculoAlvo: string | null;

  @IsOptional() @IsString() @MaxLength(255)
  movementPattern: string | null;

  @IsOptional() @IsString() @MaxLength(TEXT_MAX)
  stabilizers: string | null;

  @IsOptional() @IsString() @MaxLength(255)
  executionType: string | null;

  @IsOptional() @IsString() @MaxLength(TEXT_MAX)
  nameVariations: string | null;

  @IsOptional() @IsString() @MaxLength(255)
  primaryEquipment: string | null;

  @IsOptional() @IsString() @MaxLength(255)
  secondaryEquipment: string | null;

  @IsInt()
  catalogVersion: number;

  @IsOptional() @IsString() @MaxLength(50)
  trackingType: string | null;

  @IsISO8601()
  createdAt: string;
}

export class TreinoSyncRowDto implements TreinoSyncRow {
  @IsString() @MaxLength(255)
  id: string;

  @IsISO8601()
  updatedAt: string;

  @IsOptional() @IsISO8601()
  deletedAt: string | null;

  @IsString() @MaxLength(255)
  name: string;

  @IsOptional() @IsString() @MaxLength(TEXT_MAX)
  objetivo: string | null;

  @IsOptional() @IsBoolean()
  arquivado?: boolean;

  @ValidateIf((row: TreinoSyncRowDto) => typeof row.arquivado === 'boolean' || row.arquivamentoVersao !== undefined)
  @IsInt() @Min(0) @Max(2_147_483_646)
  arquivamentoVersao?: number;

  @ValidateIf((row: TreinoSyncRowDto) => typeof row.arquivado === 'boolean' || row.arquivamentoOrigem !== undefined)
  @IsString() @MinLength(1) @MaxLength(80)
  arquivamentoOrigem?: string;

  @ValidateIf((row: TreinoSyncRowDto) => typeof row.arquivado === 'boolean' || row.arquivamentoNumero !== undefined)
  @IsInt() @Min(1) @Max(2_147_483_647)
  arquivamentoNumero?: number;

  @IsISO8601()
  createdAt: string;
}

export class TreinoExercicioSyncRowDto implements TreinoExercicioSyncRow {
  @IsString() @MaxLength(255)
  id: string;

  @IsISO8601()
  updatedAt: string;

  @IsOptional() @IsISO8601()
  deletedAt: string | null;

  @IsString() @MaxLength(255)
  treinoId: string;

  @IsString() @MaxLength(255)
  exercicioId: string;

  @IsInt()
  ordem: number;

  @IsOptional() @IsInt()
  seriesRecomendadas: number | null;

  @IsOptional() @IsInt()
  execucoesRecomendadas: number | null;

  /** Teto da faixa de repetições; `execucoesRecomendadas` é o piso. Ausente = sem faixa. */
  @IsOptional() @IsInt() @Min(1) @Max(999)
  execucoesMaximas?: number | null;

  /** Esforço alvo: repetições na reserva (0 a 5). */
  @IsOptional() @IsInt() @Min(0) @Max(5)
  rirAlvo?: number | null;

  @IsOptional() @IsNumber()
  cargaPadrao: number | null;

  @IsOptional() @IsInt()
  tempoDescansoSegundos: number | null;

  @IsString() @MaxLength(50)
  metodo: string;

  @IsOptional() @IsString() @MaxLength(255)
  grupoId: string | null;

  @IsOptional() @IsInt()
  duracaoRecomendadaSegundos: number | null;

  @IsOptional() @IsNumber()
  distanciaRecomendadaMetros: number | null;

  @IsOptional() @IsNumber()
  intensidadeRecomendada: number | null;
}

export class SessaoTreinoSyncRowDto implements SessaoTreinoSyncRow {
  @IsString() @MaxLength(255)
  id: string;

  @IsISO8601()
  updatedAt: string;

  @IsOptional() @IsISO8601()
  deletedAt: string | null;

  @IsOptional() @IsString() @MaxLength(255)
  treinoId: string | null;

  @IsString() @MaxLength(255)
  treinoNomeSnapshot: string;

  @IsISO8601()
  dataHoraInicio: string;

  @IsOptional() @IsISO8601()
  dataHoraFim: string | null;

  @IsString() @MaxLength(50)
  status: string;

  @IsBoolean()
  arquivado: boolean;

  @IsISO8601()
  createdAt: string;
}

export class SessaoExercicioSyncRowDto implements SessaoExercicioSyncRow {
  @IsString() @MaxLength(255)
  id: string;

  @IsISO8601()
  updatedAt: string;

  @IsOptional() @IsISO8601()
  deletedAt: string | null;

  @IsString() @MaxLength(255)
  sessaoTreinoId: string;

  @IsString() @MaxLength(255)
  exercicioId: string;

  @IsInt()
  ordem: number;

  @IsString() @MaxLength(255)
  nomeSnapshot: string;

  @IsString() @MaxLength(255)
  grupoMuscularSnapshot: string;

  @IsString() @MaxLength(255)
  categoriaSnapshot: string;

  @IsOptional() @IsString() @MaxLength(255)
  equipamentoSnapshot: string | null;

  @IsOptional() @IsString() @MaxLength(TEXT_MAX)
  musculoAlvoSnapshot: string | null;

  @IsOptional() @IsString() @MaxLength(255)
  nomeOriginalSnapshot: string | null;

  @IsOptional() @IsString() @MaxLength(255)
  movementPatternSnapshot: string | null;

  @IsBoolean()
  realizado: boolean;

  @IsOptional() @IsInt()
  seriesRecomendadas: number | null;

  @IsOptional() @IsInt()
  execucoesRecomendadas: number | null;

  /** Teto da faixa de repetições; `execucoesRecomendadas` é o piso. Ausente = sem faixa. */
  @IsOptional() @IsInt() @Min(1) @Max(999)
  execucoesMaximas?: number | null;

  /** Esforço alvo: repetições na reserva (0 a 5). */
  @IsOptional() @IsInt() @Min(0) @Max(5)
  rirAlvo?: number | null;

  @IsOptional() @IsNumber()
  cargaPadrao: number | null;

  @IsOptional() @IsInt()
  tempoDescansoSegundos: number | null;

  @IsString() @MaxLength(50)
  metodo: string;

  @IsOptional() @IsString() @MaxLength(255)
  grupoId: string | null;

  @IsOptional() @IsString() @MaxLength(255)
  substituidoPorExercicioId: string | null;

  @IsOptional() @IsString() @MaxLength(TEXT_MAX)
  substituicaoMotivo: string | null;

  @IsOptional() @IsString() @MaxLength(50)
  trackingTypeSnapshot: string | null;

  @IsOptional() @IsInt()
  duracaoRecomendadaSegundos: number | null;

  @IsOptional() @IsNumber()
  distanciaRecomendadaMetros: number | null;

  @IsOptional() @IsNumber()
  intensidadeRecomendada: number | null;

  @IsISO8601()
  createdAt: string;
}

export class SerieRegistradaSyncRowDto implements SerieRegistradaSyncRow {
  @IsString() @MaxLength(255)
  id: string;

  @IsISO8601()
  updatedAt: string;

  @IsOptional() @IsISO8601()
  deletedAt: string | null;

  @IsString() @MaxLength(255)
  sessaoExercicioId: string;

  @IsString() @MaxLength(50)
  tipoSerie: string;

  @IsInt()
  ordem: number;

  @IsOptional() @IsNumber()
  cargaKg: number | null;

  @IsOptional() @IsInt()
  repeticoes: number | null;

  @IsOptional() @IsInt()
  duracaoSegundos: number | null;

  @IsOptional() @IsNumber()
  distanciaMetros: number | null;

  @IsOptional() @IsNumber()
  intensidade: number | null;

  @IsOptional() @IsString() @MaxLength(TEXT_MAX)
  observacao: string | null;

  @IsISO8601()
  createdAt: string;
}

export class SerieSegmentoSyncRowDto implements SerieSegmentoSyncRow {
  @IsString() @MaxLength(255)
  id: string;

  @IsISO8601()
  updatedAt: string;

  @IsOptional() @IsISO8601()
  deletedAt: string | null;

  @IsString() @MaxLength(255)
  serieId: string;

  @IsInt() @Min(2)
  ordem: number;

  @IsOptional() @IsNumber()
  cargaKg: number | null;

  @IsOptional() @IsInt()
  repeticoes: number | null;

  @IsOptional() @IsInt() @Min(0)
  descansoSegundos: number | null;

  @IsISO8601()
  createdAt: string;
}

export class RegistroPesoSyncRowDto implements RegistroPesoSyncRow {
  @IsString() @MaxLength(255)
  id: string;

  @IsISO8601()
  updatedAt: string;

  @IsOptional() @IsISO8601()
  deletedAt: string | null;

  @IsNumber()
  pesoKg: number;

  @IsISO8601()
  dataRegistro: string;

  @IsOptional() @IsString() @MaxLength(TEXT_MAX)
  observacao: string | null;

  @IsISO8601()
  createdAt: string;
}

const MEDIDA_CORPORAL_MAX_VALORES = 60;
const MEDIDA_CORPORAL_VALOR_MAXIMO = 500;
const MEDIDA_CORPORAL_CHAVE = /^(circ|dobra)\.[a-z][a-z0-9_]{0,39}$/;

/**
 * `valores` de uma medição: de 1 a 60 chaves conhecidas, cada uma com um número
 * positivo plausível. Uma exclusão pode vir sem valores.
 */
export function valoresDeMedidaValidos(valor: unknown, excluida = false): boolean {
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) return false;
  const entradas = Object.entries(valor);
  return (entradas.length >= 1 || excluida) && entradas.length <= MEDIDA_CORPORAL_MAX_VALORES
    && entradas.every(([chave, numero]) => MEDIDA_CORPORAL_CHAVE.test(chave)
      && typeof numero === 'number' && Number.isFinite(numero) && numero > 0 && numero <= MEDIDA_CORPORAL_VALOR_MAXIMO);
}

function ValoresDeMedida() {
  return (alvo: object, propertyName: string) => registerDecorator({
    name: 'valoresDeMedida', target: alvo.constructor, propertyName,
    options: { message: 'valores deve ter de 1 a 60 medidas (circ.* em cm, dobra.* em mm) com números positivos.' },
    validator: {
      validate: (valor: unknown, args) => {
        const excluidaEm = (args?.object as { deletedAt?: unknown } | undefined)?.deletedAt;
        return valoresDeMedidaValidos(valor, typeof excluidaEm === 'string');
      },
    },
  });
}

export class MedidaCorporalSyncRowDto implements MedidaCorporalSyncRow {
  @IsString() @MaxLength(255)
  id: string;

  @IsISO8601()
  updatedAt: string;

  @IsOptional() @IsISO8601()
  deletedAt: string | null;

  @IsISO8601()
  dataRegistro: string;

  @ValoresDeMedida()
  valores: Record<string, number>;

  @IsOptional() @IsString() @MaxLength(TEXT_MAX)
  observacao: string | null;

  @IsISO8601()
  createdAt: string;
}

export class UserSettingSyncRowDto implements UserSettingSyncRow {
  @IsString() @MaxLength(255)
  key: string;

  @IsString() @MaxLength(TEXT_MAX)
  value: string;

  @IsOptional() @IsISO8601()
  updatedAt: string | null;

  @IsOptional() @IsISO8601()
  deletedAt: string | null;
}

export class ExerciseAlternativeSyncRowDto implements ExerciseAlternativeSyncRow {
  @IsString() @MaxLength(255)
  exercicioId: string;

  @IsString() @MaxLength(255)
  alternativaId: string;

  @IsOptional() @IsISO8601()
  updatedAt: string | null;

  @IsOptional() @IsISO8601()
  deletedAt: string | null;
}

function HistoricoDoInicio() {
  return (alvo: object, propertyName: string) => registerDecorator({
    name: 'historicoDoInicio', target: alvo.constructor, propertyName,
    options: { message: 'historicoDoInicio inválido: até 60 trechos (de, ate, inicio, blocos) com datas do calendário.' },
    validator: { validate: (valor: unknown) => historicoDoInicioValido(valor) },
  });
}

export class PlanoSyncRowDto implements PlanoSyncRow {
  @IsString() @MinLength(1) @MaxLength(255)
  id: string;

  @IsISO8601()
  updatedAt: string;

  @IsOptional() @IsISO8601()
  deletedAt: string | null;

  @IsString() @MaxLength(255)
  nome: string;

  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/)
  dataInicio: string | null;

  @IsBoolean()
  ativo: boolean;

  @IsISO8601()
  createdAt: string;

  // Ausente em clientes antigos e em plano cuja posição nunca mudou.
  @ValidateIf((linha: PlanoSyncRowDto) => linha.historicoDoInicio !== undefined)
  @HistoricoDoInicio()
  historicoDoInicio?: TrechoDoHistorico[];
}

export class PlanoSemanaSyncDto implements PlanoSemanaSync {
  @IsOptional() @IsString() @MaxLength(255)
  seg: string | null;

  @IsOptional() @IsString() @MaxLength(255)
  ter: string | null;

  @IsOptional() @IsString() @MaxLength(255)
  qua: string | null;

  @IsOptional() @IsString() @MaxLength(255)
  qui: string | null;

  @IsOptional() @IsString() @MaxLength(255)
  sex: string | null;

  @IsOptional() @IsString() @MaxLength(255)
  sab: string | null;

  @IsOptional() @IsString() @MaxLength(255)
  dom: string | null;
}

export class PlanoBlocoSyncRowDto implements PlanoBlocoSyncRow {
  @IsString() @MinLength(1) @MaxLength(255)
  id: string;

  @IsISO8601()
  updatedAt: string;

  @IsOptional() @IsISO8601()
  deletedAt: string | null;

  @IsString() @MinLength(1) @MaxLength(255)
  planoId: string;

  @IsInt() @Min(0) @Max(1000)
  ordem: number;

  @IsString() @MaxLength(255)
  nome: string;

  @IsIn(['hipertrofia', 'forca', 'resistencia', 'deload', 'livre'])
  objetivo: string;

  @IsOptional() @IsInt() @Min(1) @Max(52)
  semanas: number | null;

  @IsIn(['dupla', 'linear', 'deload', 'livre'])
  regra: string;

  @IsOptional() @IsString() @MaxLength(TEXT_MAX)
  regraParams: string | null;

  @IsDefined() @IsObject() @ValidateNested() @Type(() => PlanoSemanaSyncDto)
  semana: PlanoSemanaSyncDto;
}

export class SyncChangesDto implements SyncChanges {
  @IsArray() @ValidateNested({ each: true }) @Type(() => ExerciseSyncRowDto)
  exercises: ExerciseSyncRowDto[];

  @IsArray() @ValidateNested({ each: true }) @Type(() => TreinoSyncRowDto)
  treinos: TreinoSyncRowDto[];

  @IsArray() @ValidateNested({ each: true }) @Type(() => TreinoExercicioSyncRowDto)
  treinoExercicios: TreinoExercicioSyncRowDto[];

  @IsArray() @ValidateNested({ each: true }) @Type(() => SessaoTreinoSyncRowDto)
  sessaoTreinos: SessaoTreinoSyncRowDto[];

  @IsArray() @ValidateNested({ each: true }) @Type(() => SessaoExercicioSyncRowDto)
  sessaoExercicios: SessaoExercicioSyncRowDto[];

  @IsArray() @ValidateNested({ each: true }) @Type(() => SerieRegistradaSyncRowDto)
  seriesRegistradas: SerieRegistradaSyncRowDto[];

  // @IsOptional: clientes anteriores a este campo não o enviam.
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => SerieSegmentoSyncRowDto)
  serieSegmentos: SerieSegmentoSyncRowDto[];

  @IsArray() @ValidateNested({ each: true }) @Type(() => RegistroPesoSyncRowDto)
  registrosPeso: RegistroPesoSyncRowDto[];

  @IsArray() @ValidateNested({ each: true }) @Type(() => UserSettingSyncRowDto)
  userSettings: UserSettingSyncRowDto[];

  // @IsOptional: clientes anteriores a este campo não o enviam.
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => ExerciseAlternativeSyncRowDto)
  exerciseAlternatives: ExerciseAlternativeSyncRowDto[];

  // @IsOptional: clientes anteriores ao plano em blocos não enviam.
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => PlanoSyncRowDto)
  planos?: PlanoSyncRowDto[];

  // @IsOptional: clientes anteriores ao plano em blocos não enviam.
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => PlanoBlocoSyncRowDto)
  planoBlocos?: PlanoBlocoSyncRowDto[];

  // @IsOptional: clientes anteriores às medidas corporais não enviam.
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => MedidaCorporalSyncRowDto)
  medidasCorporais?: MedidaCorporalSyncRowDto[];
}

export class SyncRequestDto implements SyncRequest {
  @IsOptional() @IsISO8601()
  since: string | null;

  @IsDefined() @IsObject() @ValidateNested() @Type(() => SyncChangesDto)
  changes: SyncChangesDto;
}
