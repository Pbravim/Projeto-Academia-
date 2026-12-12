export type PapelNoVinculo = 'aluno' | 'personal';

export interface RegistroVinculoAcompanhamento {
  id: string;
  papel: PapelNoVinculo;
  nome: string | null;
  estado: 'ativo' | 'encerrado';
  iniciadoEm: string;
  encerradoEm: string | null;
  encerradoPor: PapelNoVinculo | null;
}

/** Eventos dos avisos privados da conta: o texto é genérico e montado no app a partir do evento. */
export type EventoAvisoConta = 'vinculo-promovido' | 'peca-divulgacao-revogada';

export interface AvisoContaAcompanhamento {
  id: string;
  evento: EventoAvisoConta;
  eventoId: string;
  criadoEm: string;
}
