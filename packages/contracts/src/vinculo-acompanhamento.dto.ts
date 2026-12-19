export type PapelNoVinculo = 'aluno' | 'personal';

export interface RegistroVinculoAcompanhamento {
  id: string;
  papel: PapelNoVinculo;
  nome: string | null;
  estado: 'ativo' | 'encerrado';
  iniciadoEm: string;
  encerradoEm: string | null;
  encerradoPor: PapelNoVinculo | null;
  /**
   * Presente só para o PERSONAL quando o vínculo ativo está em Modo de consulta pela redução do
   * limite de alunos ativos (#111): os dados seguem para leitura e o atendimento é recusado com
   * `VINCULO_EM_CONSULTA`. O aluno nunca recebe este campo.
   */
  emConsulta?: true;
}

/** Eventos dos avisos privados da conta: o texto é genérico e montado no app a partir do evento. */
export type EventoAvisoConta = 'vinculo-promovido' | 'peca-divulgacao-revogada';

export interface AvisoContaAcompanhamento {
  id: string;
  evento: EventoAvisoConta;
  eventoId: string;
  criadoEm: string;
}
