import type { ContaAtual } from '../../api/cliente';
import type { ApiDePrescricoes } from '../../api/prescricoes';
import type { Guarda } from '../../sessao/sessao';

import { Rascunhos } from './rascunhos';

/** O necessário para montar fichas. */
export interface Montagem {
  api: ApiDePrescricoes;
  rascunhos: Rascunhos;
}

/** Só quem atende alunos monta fichas. */
export function montagemDeFichas(conta: ContaAtual, api?: ApiDePrescricoes, guarda?: Guarda): Montagem | undefined {
  if (!conta.permissoes.acompanharAlunos || !api || !guarda) return undefined;
  return { api, rascunhos: new Rascunhos(guarda, conta.id) };
}
