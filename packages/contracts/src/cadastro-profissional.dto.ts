export type ResultadoRevisaoProfissional = 'APROVADO' | 'RECUSADO' | 'DEVOLVIDO' | 'CIP_SOLICITADA';
export type EstadoCadastroProfissional = 'PENDENTE' | 'ENCERRADO' | ResultadoRevisaoProfissional;

export interface SolicitarCadastroProfissional {
  nome: string;
  numeroRegistro: string;
  conselhoRegional: string;
}

export interface ReapresentarCadastroProfissional extends SolicitarCadastroProfissional {
  rodada: number;
}

export interface RevisarCadastroProfissional {
  resultado: ResultadoRevisaoProfissional;
  motivo?: string;
  rodada?: number;
}

export interface PedidoCadastroProfissional extends SolicitarCadastroProfissional {
  id: string;
  estado: EstadoCadastroProfissional;
  solicitadoEm: string;
  revisadoEm: string | null;
  motivo?: string;
  rodada?: number;
  temCip?: boolean;
  encerradoEm?: string;
}

export interface ConsultaCadastroProfissional {
  pedido: PedidoCadastroProfissional | null;
}
