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

/** Uma conta na lista que a equipe usa para liberar ou revogar o piloto. */
export interface ContaEquipePilotoProfissional extends ConsultaEquipePilotoProfissional {
  nome: string;
  numeroRegistro: string;
  conselhoRegional: string;
}

export interface ListaEquipePilotoProfissional {
  contas: ContaEquipePilotoProfissional[];
  proximoCursor?: string;
}
