import type { ApiDeAvaliacoes } from '../../api/avaliacoes';
import type { ContaAtual } from '../../api/cliente';

/** O necessário para registrar e corrigir avaliações. */
export interface MontagemDeAvaliacao {
  api: ApiDeAvaliacoes;
  aoEnviar?: (ocupada: boolean) => void;
  aoMudarPendencia?: (pendente: boolean) => void;
}

/** Só quem atende alunos registra avaliações. */
export function montagemDeAvaliacoes(
  conta: ContaAtual, api?: ApiDeAvaliacoes, avisos: Omit<MontagemDeAvaliacao, 'api'> = {},
): MontagemDeAvaliacao | undefined {
  return conta.permissoes.acompanharAlunos && api ? { api, ...avisos } : undefined;
}

/** Com algo por salvar, sair do painel pede confirmação. */
export function podeSair(pendente: boolean, confirmar: (pergunta: string) => boolean): boolean {
  return !pendente || confirmar('Há mudanças na avaliação que não foram salvas. Sair mesmo assim?');
}
