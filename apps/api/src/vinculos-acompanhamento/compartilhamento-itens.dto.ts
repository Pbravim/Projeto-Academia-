import type {
  AvaliacaoCompartilhada, AvaliacaoCompartilhavel, EstadoItemCompartilhado, FotoCompartilhavel, ItemCompartilhado,
  PaginaItensCompartilhados, PaginaItensCompartilhaveis, TipoItemCompartilhavel,
} from '@academia/contracts';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, Max, Min, ValidateIf } from 'class-validator';

import {
  CircunferenciaAvaliacaoDto, ComposicaoAvaliacaoDto, GorduraAvaliacaoDto, TesteAvaliacaoDto,
} from '../avaliacoes/avaliacoes.dto';
import { POSES_FOTO_AVALIACAO } from '../avaliacoes/composicao-avaliacao';

export const tiposItem = { avaliacao: 'avaliacao', foto: 'foto' } as const satisfies Record<TipoItemCompartilhavel, TipoItemCompartilhavel>;
const formatos = ['image/jpeg', 'image/png'];

export class ConcederItemDto {
  @ApiPropertyOptional({
    minimum: 1, maximum: 2147483647,
    description: 'Obrigatória para avaliação: a revisão publicada que o aluno viu e confirma. Proibida para foto.',
  })
  @ValidateIf((_dto, valor: unknown) => valor !== undefined)
  @IsInt() @Min(1) @Max(2147483647)
  revisao?: number;
}

export class FotoCompartilhavelDto implements FotoCompartilhavel {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: formatos }) tipo!: FotoCompartilhavel['tipo'];
  @ApiProperty({ minimum: 1 }) tamanho!: number;
  @ApiProperty() compartilhada!: boolean;
}

export class AvaliacaoCompartilhavelDto implements AvaliacaoCompartilhavel {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'date' }) data!: string;
  @ApiProperty({ minimum: 1 }) revisaoAtual!: number;
  @ApiProperty({ type: Number, nullable: true, minimum: 1 }) revisaoCompartilhada!: number | null;
  @ApiProperty({ type: [FotoCompartilhavelDto] }) fotos!: FotoCompartilhavelDto[];
}

export class PaginaItensCompartilhaveisDto implements PaginaItensCompartilhaveis {
  @ApiProperty({ type: [AvaliacaoCompartilhavelDto] }) itens!: AvaliacaoCompartilhavelDto[];
  @ApiProperty({ type: String, nullable: true }) proximoCursor!: string | null;
}

export class EstadoItemCompartilhadoDto implements EstadoItemCompartilhado {
  @ApiProperty({ enum: tiposItem }) tipo!: TipoItemCompartilhavel;
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() compartilhado!: boolean;
  @ApiProperty({ type: Number, nullable: true, minimum: 1 }) revisao!: number | null;
}

export class ItemCompartilhadoDto implements ItemCompartilhado {
  @ApiProperty({ enum: tiposItem }) tipo!: TipoItemCompartilhavel;
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'date-time' }) concedidoEm!: string;
  @ApiProperty({ type: String, format: 'date', nullable: true, description: 'Data da avaliação; na foto, a da avaliação dela.' }) data!: string | null;
  @ApiProperty({ type: Number, nullable: true, minimum: 1, description: 'Só avaliação.' }) revisao!: number | null;
  @ApiProperty({ type: String, enum: formatos, nullable: true, description: 'Só foto.' }) formato!: ItemCompartilhado['formato'];
  @ApiProperty({ type: Number, nullable: true, minimum: 1, description: 'Só foto.' }) tamanho!: number | null;
  @ApiPropertyOptional({ enum: [...POSES_FOTO_AVALIACAO], description: 'Só foto com pose marcada.' }) pose?: ItemCompartilhado['pose'];
  @ApiPropertyOptional({ format: 'uuid', description: 'Só foto cuja avaliação também está compartilhada neste vínculo.' })
  avaliacaoId?: string;
}

export class PaginaItensCompartilhadosDto implements PaginaItensCompartilhados {
  @ApiProperty({ type: [ItemCompartilhadoDto] }) itens!: ItemCompartilhadoDto[];
  @ApiProperty({ type: String, nullable: true }) proximoCursor!: string | null;
}

export class AvaliacaoCompartilhadaDto implements AvaliacaoCompartilhada {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ minimum: 1 }) revisao!: number;
  @ApiProperty({ format: 'date' }) data!: string;
  @ApiPropertyOptional({ maxLength: 4000 }) objetivos?: string;
  @ApiPropertyOptional({ maxLength: 4000 }) experiencia?: string;
  @ApiPropertyOptional({ maxLength: 4000 }) limitacoes?: string;
  @ApiPropertyOptional({ maxLength: 4000 }) observacoes?: string;
  @ApiPropertyOptional() pesoKg?: number;
  @ApiPropertyOptional() alturaCm?: number;
  @ApiProperty({ type: [CircunferenciaAvaliacaoDto] }) circunferencias!: CircunferenciaAvaliacaoDto[];
  @ApiProperty({ type: [TesteAvaliacaoDto] }) testes!: TesteAvaliacaoDto[];
  @ApiPropertyOptional({
    type: ComposicaoAvaliacaoDto, description: 'Dobras, sexo e data de nascimento como estavam na revisão concedida; só o que foi informado nela.',
    example: { dobrasMm: { triceps: 18, supra_iliaca: 16, coxa: 25 }, sexo: 'feminino', nascimento: '1990-05-17' },
  })
  composicao?: ComposicaoAvaliacaoDto;
  @ApiPropertyOptional({ type: GorduraAvaliacaoDto }) gordura?: GorduraAvaliacaoDto;
  @ApiProperty({ format: 'date-time' }) publicadaEm!: string;
}
