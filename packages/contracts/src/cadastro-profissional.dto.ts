export type ResultadoRevisaoProfissional = 'APROVADO' | 'RECUSADO';
export type EstadoCadastroProfissional = 'PENDENTE' | ResultadoRevisaoProfissional;

export interface SolicitarCadastroProfissional {
  nome: string;
  numeroRegistro: string;
  conselhoRegional: string;
}

export interface RevisarCadastroProfissional {
  resultado: ResultadoRevisaoProfissional;
}

export interface PedidoCadastroProfissional extends SolicitarCadastroProfissional {
  id: string;
  estado: EstadoCadastroProfissional;
  solicitadoEm: string;
  revisadoEm: string | null;
}

export interface ConsultaCadastroProfissional {
  pedido: PedidoCadastroProfissional | null;
}
