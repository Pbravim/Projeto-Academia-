import type { EscolherVinculosAtivos } from '@academia/contracts';
import { ArrayMaxSize, ArrayUnique, IsArray, IsUUID } from 'class-validator';

/** Teto folgado: nenhuma carteira chega perto disso, e o corpo não cresce sem limite. */
const MAXIMO_DE_VINCULOS_NA_ESCOLHA = 1_000;

export class EscolherVinculosAtivosDto implements EscolherVinculosAtivos {
  @IsArray()
  @ArrayMaxSize(MAXIMO_DE_VINCULOS_NA_ESCOLHA)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  vinculoIds!: string[];
}
