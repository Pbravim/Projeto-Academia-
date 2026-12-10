import type { PapelNoVinculo } from './vinculo-acompanhamento.dto';

export interface EnviarMensagemAcompanhamento {
  tentativaId: string;
  texto: string;
}

export interface MensagemAcompanhamento {
  id: string;
  autor: PapelNoVinculo;
  texto: string;
  enviadaEm: string;
  removidaEm?: string | null;
}

export interface PaginaConversaAcompanhamento {
  estado: 'ativo' | 'encerrado';
  podeEnviar: boolean;
  mensagens: MensagemAcompanhamento[];
  anterior: string | null;
}

export interface HistoricoConversaAcompanhamento {
  vinculoId: string;
  nomePersonal: string | null;
  iniciadoEm: string;
}
