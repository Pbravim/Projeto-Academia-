import type { ContaAtual } from '../../api/cliente';
import type { ApiDePrescricoes } from '../../api/prescricoes';

import { type Armazenamento, Rascunhos } from './rascunhos';

/** O necessário para montar fichas. */
export interface Montagem {
  api: ApiDePrescricoes;
  rascunhos: Rascunhos;
  /** Avisa o painel enquanto uma publicação não tem resposta. */
  aoEnviar?: (enviando: boolean) => void;
}

/** Só quem atende alunos monta fichas. */
export function montagemDeFichas(
  conta: ContaAtual, api?: ApiDePrescricoes, guarda?: Armazenamento, aoEnviar?: (enviando: boolean) => void,
): Montagem | undefined {
  if (!conta.permissoes.acompanharAlunos || !api || !guarda) return undefined;
  return { api, rascunhos: new Rascunhos(guarda, conta.id), aoEnviar };
}

/** Sair por escolha não deixa rascunho no computador; sessão vencida ou página recarregada deixam. */
export function sairDaConta(conta: ContaAtual, guarda: Armazenamento | undefined, sair: () => void): void {
  if (guarda) new Rascunhos(guarda, conta.id).apagarDaConta();
  sair();
}
