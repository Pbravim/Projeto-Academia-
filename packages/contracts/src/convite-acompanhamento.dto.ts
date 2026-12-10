export interface EnviarConviteAcompanhamento {
  email: string;
}

export interface CredencialConviteAcompanhamento {
  token: string;
}

/**
 * Aceite com a escolha de retorno. Sem `compartilharSessoesAnteriores` (app antigo) nada é compartilhado.
 * Com `true`, `impressaoSessoesAnteriores` repete a impressão da prévia vista pelo aluno.
 */
export interface AceitarConviteAcompanhamento extends CredencialConviteAcompanhamento {
  compartilharSessoesAnteriores?: boolean;
  impressaoSessoesAnteriores?: string;
}

/** Histórico elegível de um retorno: sessões concluídas das fichas do mesmo personal em vínculos encerrados. */
export interface ResumoRetornoSessoes {
  quantidade: number;
  primeiraConcluidaEm: string;
  ultimaConcluidaEm: string;
  impressao: string;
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

export interface AceiteAguardandoVaga {
  estado: 'aguardando-vaga';
  expiraEm: string;
}

/** O histórico elegível mudou desde a prévia: consulte de novo e confirme a escolha. */
export interface RetornoAlterado {
  estado: 'retorno-alterado';
}

export type AceiteConviteAcompanhamento = VinculoAceito | ConviteIndisponivel | AceiteAguardandoVaga | RetornoAlterado | {
  estado: 'vinculo-encerrado';
  vinculoId: string;
};

export type ConsultaConviteAcompanhamento = AceiteConviteAcompanhamento | {
  estado: 'disponivel';
  personal: string;
  expiraEm: string;
  retorno?: ResumoRetornoSessoes;
};
