import type { PapelNoVinculo } from './vinculo-acompanhamento.dto';

export interface EnviarMensagemAcompanhamento {
  tentativaId: string;
  texto: string;
}

export type TipoAnexoMensagemAcompanhamento = 'image/jpeg' | 'image/png' | 'application/pdf';

/** Metadados de um anexo privado. Os bytes só saem pela rota autenticada do anexo. */
export interface AnexoMensagemAcompanhamento {
  tipo: TipoAnexoMensagemAcompanhamento;
  tamanho: number;
}

export interface MensagemAcompanhamento {
  id: string;
  autor: PapelNoVinculo;
  /** Em mensagem com anexo traz só uma descrição genérica do tipo. */
  texto: string;
  enviadaEm: string;
  removidaEm?: string | null;
  /** Ausente em mensagens de texto e em mensagens removidas. */
  anexo?: AnexoMensagemAcompanhamento;
}

/** Campo `code` do 403 que o ALUNO recebe ao enviar ou remover mensagem com a conversa só para leitura. */
export type CodigoConversaSomenteLeitura = 'CONVERSA_SOMENTE_LEITURA';

export interface PaginaConversaAcompanhamento {
  estado: 'ativo' | 'encerrado';
  podeEnviar: boolean;
  /**
   * Presente só para o PERSONAL quando este vínculo está em Modo de consulta pela redução do limite de
   * alunos ativos. O aluno recebe apenas o motivo neutro `CONVERSA_SOMENTE_LEITURA`.
   */
  vinculoEmConsulta?: true;
  /**
   * Presente quando a conversa está só para leitura porque a Assinatura profissional do personal
   * entrou em Modo de consulta. O personal recebe `ASSINATURA_EM_CONSULTA`; o aluno recebe o motivo
   * neutro `CONVERSA_SOMENTE_LEITURA`, que não revela a situação da assinatura de outra pessoa.
   * `TRANSICAO_PILOTO_EM_CONSULTA`: o personal participa do piloto, ainda não contratou a assinatura
   * e o prazo de transição para a oferta pública terminou; só o próprio personal recebe este motivo.
   */
  motivoSomenteLeitura?: 'ASSINATURA_EM_CONSULTA' | 'TRANSICAO_PILOTO_EM_CONSULTA' | CodigoConversaSomenteLeitura;
  mensagens: MensagemAcompanhamento[];
  anterior: string | null;
}

export interface HistoricoConversaAcompanhamento {
  vinculoId: string;
  nomePersonal: string | null;
  iniciadoEm: string;
}
