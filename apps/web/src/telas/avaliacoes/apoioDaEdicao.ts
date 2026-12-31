import type { Avaliacao, PoseFotoAvaliacao } from '@academia/contracts';

import type { ApiDeAvaliacoes } from '../../api/avaliacoes';
import { ErroDaApi } from '../../api/cliente';

import { assinatura, type CamposAvaliacao } from './formulario';

export interface Envio {
  chave: string;
  nome: string;
  pose?: PoseFotoAvaliacao;
  estado: 'enviando' | 'falhou';
  erro?: string;
}

export interface EstadoDaEdicao {
  campos: CamposAvaliacao;
  /** A avaliação como o servidor a devolveu por último; ausente enquanto a nova não foi salva. */
  registro?: Avaliacao;
  /** `publicadaFora`: publicada em outro lugar com mudanças aqui ainda por salvar. */
  fase: 'editando' | 'confirmando' | 'salvando' | 'publicando' | 'corrigindo' | 'publicadaFora' | 'concluida';
  erro: string | null;
  aviso: string | null;
  /** Há mudanças no formulário que o servidor não tem. */
  alterado: boolean;
  /** Quando esta tela salvou pela última vez (a API não informa). */
  salvoEm: Date | null;
  /** Depois de uma tentativa, os erros de campo ficam à mostra. */
  validar: boolean;
  /** O que estava digitado quando a versão do servidor tomou o lugar. */
  descartado: CamposAvaliacao | null;
  envios: Envio[];
}

export interface OpcoesDaEdicao {
  api: ApiDeAvaliacoes;
  vinculoId: string;
  modo: 'rascunho' | 'correcao';
  avaliacao?: Avaliacao;
  /** Avaliação mais recente do aluno: numa nova, sexo e nascimento já vêm dela. */
  anterior?: Avaliacao;
  aoEnviar?: (ocupada: boolean) => void;
  aoMudarPendencia?: (pendente: boolean) => void;
  novoId?: () => string;
  preparar?: (arquivo: Blob) => Promise<Blob>;
}

export type Avisos = Pick<OpcoesDaEdicao, 'aoEnviar' | 'aoMudarPendencia'>;

export const OCUPADAS = ['salvando', 'publicando', 'corrigindo'];
export const SEM_MAIS_FOTOS = 'Esta avaliação já foi publicada em outro aparelho: não recebe mais fotos.';

export const avisoDaPublicada = (publicada: Avaliacao, salva: Avaliacao) => (assinatura(publicada) === assinatura(salva)
  ? 'Avaliação publicada.'
  : 'Avaliação publicada, mas ela foi alterada em outro aparelho no meio do caminho. Abra-a e confira; se preciso, corrija.');

export const semResposta = (erro: unknown) => erro instanceof ErroDaApi && [0, 502, 503, 504].includes(erro.status);

export function mensagem(erro: unknown, conferir: string, geral: string): string {
  if (erro instanceof ErroDaApi) {
    if (semResposta(erro)) return `Sem resposta do servidor. ${conferir}`;
    if (erro.status === 401) return 'Sua sessão acabou. Entre de novo.';
    if (erro.status >= 400 && erro.status < 500) return erro.message;
  }
  return geral;
}

export const ehConflito = (erro: unknown) => erro instanceof ErroDaApi && erro.status === 409;

/** Foto não é apagada pela API: juntar as listas não ressuscita nenhuma. */
export function comFotos(registro: Avaliacao, anteriores: Avaliacao['fotos']): Avaliacao {
  const novas = registro.fotos ?? [];
  return { ...registro, fotos: [...novas, ...(anteriores ?? []).filter((foto) => !novas.some(({ id }) => id === foto.id))] };
}
