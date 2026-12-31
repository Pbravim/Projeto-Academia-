import type { FotoAvaliacao, SalvarAvaliacao } from './avaliacao.dto';

/** Tipos de item que o aluno compartilha individualmente com um vínculo destinatário (#95). */
export type TipoItemCompartilhavel = 'avaliacao' | 'foto';

/** Foto elegível de uma avaliação publicada do próprio aluno, com o estado da concessão no vínculo escolhido. */
export interface FotoCompartilhavel {
  id: string;
  tipo: FotoAvaliacao['tipo'];
  tamanho: number;
  compartilhada: boolean;
}

/** Avaliação publicada do aluno (de qualquer vínculo de origem dele), com a revisão concedida ao destinatário. */
export interface AvaliacaoCompartilhavel {
  id: string;
  /** Data da avaliação no calendário, em AAAA-MM-DD. */
  data: string;
  revisaoAtual: number;
  /** Revisão fixada na concessão vigente, ou null quando a avaliação não está compartilhada. */
  revisaoCompartilhada: number | null;
  fotos: FotoCompartilhavel[];
}

export interface PaginaItensCompartilhaveis {
  itens: AvaliacaoCompartilhavel[];
  proximoCursor: string | null;
}

/** Estado de um único item depois de conceder ou revogar. */
export interface EstadoItemCompartilhado {
  tipo: TipoItemCompartilhavel;
  id: string;
  compartilhado: boolean;
  /** Revisão fixada (só avaliação compartilhada). */
  revisao: number | null;
}

/** Item visível ao personal no vínculo destinatário: apenas o rótulo mínimo do item concedido. */
export interface ItemCompartilhado {
  tipo: TipoItemCompartilhavel;
  id: string;
  concedidoEm: string;
  /** Data da avaliação (só avaliação). */
  data: string | null;
  /** Revisão concedida (só avaliação). */
  revisao: number | null;
  /** Formato do binário (só foto). */
  formato: FotoAvaliacao['tipo'] | null;
  /** Tamanho em bytes (só foto). */
  tamanho: number | null;
}

export interface PaginaItensCompartilhados {
  itens: ItemCompartilhado[];
  proximoCursor: string | null;
}

/** Conteúdo da revisão concedida, sem fotos nem histórico de correções. */
/** Sem a composição (dobras, sexo, nascimento): o compartilhamento não leva esses dados. */
export interface AvaliacaoCompartilhada extends Omit<SalvarAvaliacao, 'composicao'> {
  id: string;
  revisao: number;
  publicadaEm: string;
}
