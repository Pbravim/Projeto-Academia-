export interface EnviarConviteAcompanhamento {
  email: string;
}

export interface CredencialConviteAcompanhamento {
  token: string;
}

export interface EntregaConviteAcompanhamento {
  estado: 'enviado' | 'falha-entrega';
}

export type ConviteIndisponivel = {
  estado: 'invalido' | 'expirado' | 'conta-incorreta' | 'confirmar-email' | 'personal-indisponivel';
};

export interface VinculoAceito {
  estado: 'aceito';
  vinculoId: string;
}

export type AceiteConviteAcompanhamento = VinculoAceito | ConviteIndisponivel | {
  estado: 'vinculo-encerrado';
  vinculoId: string;
};

export type ConsultaConviteAcompanhamento = AceiteConviteAcompanhamento | {
  estado: 'disponivel';
  personal: string;
  expiraEm: string;
};
