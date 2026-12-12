import type { EstadoCadastroProfissional } from './cadastro-profissional.dto';

export interface ConsultaPilotoProfissional {
  acessoLiberado: boolean;
}

export interface LiberacaoPilotoProfissional {
  concedidoPor: string;
  concedidoEm: string;
  revogadoPor: string | null;
  revogadoEm: string | null;
}

export interface ConsultaEquipePilotoProfissional extends ConsultaPilotoProfissional {
  userId: string;
  estadoCadastro: EstadoCadastroProfissional | null;
  ultimaLiberacao: LiberacaoPilotoProfissional | null;
}
