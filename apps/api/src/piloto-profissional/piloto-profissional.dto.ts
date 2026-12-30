import type {
  ConsultaEquipePilotoProfissional,
  ConsultaPilotoProfissional,
  ContaEquipePilotoProfissional,
  LiberacaoPilotoProfissional,
  ListaEquipePilotoProfissional,
} from '@academia/contracts';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { EstadoCadastroProfissional } from '@prisma/client';

export class ConsultaPilotoProfissionalDto implements ConsultaPilotoProfissional {
  @ApiProperty()
  acessoLiberado!: boolean;
}

export class LiberacaoPilotoProfissionalDto implements LiberacaoPilotoProfissional {
  @ApiProperty({ format: 'uuid' })
  concedidoPor!: string;

  @ApiProperty({ format: 'date-time' })
  concedidoEm!: string;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  revogadoPor!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  revogadoEm!: string | null;
}

export class ConsultaEquipePilotoProfissionalDto extends ConsultaPilotoProfissionalDto implements ConsultaEquipePilotoProfissional {
  @ApiProperty({ format: 'uuid' })
  userId!: string;

  @ApiProperty({ enum: EstadoCadastroProfissional, nullable: true })
  estadoCadastro!: EstadoCadastroProfissional | null;

  @ApiProperty({ type: () => LiberacaoPilotoProfissionalDto, nullable: true })
  ultimaLiberacao!: LiberacaoPilotoProfissional | null;
}

export class ContaEquipePilotoProfissionalDto extends ConsultaEquipePilotoProfissionalDto implements ContaEquipePilotoProfissional {
  @ApiProperty()
  nome!: string;

  @ApiProperty()
  numeroRegistro!: string;

  @ApiProperty()
  conselhoRegional!: string;
}

export class ListaEquipePilotoProfissionalDto implements ListaEquipePilotoProfissional {
  @ApiProperty({ type: [ContaEquipePilotoProfissionalDto] })
  contas!: ContaEquipePilotoProfissional[];

  @ApiPropertyOptional({ format: 'uuid' })
  proximoCursor?: string;
}
