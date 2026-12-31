import type { ExcluirContaDto as ExcluirConta } from '@academia/contracts';
import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

export class ExcluirContaDto implements ExcluirConta {
  @ApiProperty({ writeOnly: true })
  @IsString()
  @IsNotEmpty()
  senhaAtual!: string;
}
