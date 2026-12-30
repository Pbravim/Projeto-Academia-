import { ErroDaApi } from '../../api/cliente';
import type { ContaDoPiloto, EstadoDoPiloto } from '../../api/piloto';

export type Acao = 'liberar' | 'revogar';

/** O que a equipe pode fazer com a conta: revogar quem está liberado; liberar só cadastro aprovado. */
export function acaoPossivel(conta: ContaDoPiloto): Acao | null {
  if (conta.ultimaLiberacao && conta.ultimaLiberacao.revogadoEm === null) return 'revogar';
  return conta.estadoCadastro === 'APROVADO' ? 'liberar' : null;
}

const dia = (iso: string) => {
  const [ano, mes, d] = iso.slice(0, 10).split('-');
  return `${d}/${mes}/${ano}`;
};

export function situacao(conta: ContaDoPiloto): string {
  const { ultimaLiberacao } = conta;
  if (!ultimaLiberacao) return 'Nunca liberado';
  if (ultimaLiberacao.revogadoEm) return `Revogado em ${dia(ultimaLiberacao.revogadoEm)}`;
  if (!conta.acessoLiberado) return `Liberado em ${dia(ultimaLiberacao.concedidoEm)}, mas o cadastro não está aprovado`;
  return `Liberado desde ${dia(ultimaLiberacao.concedidoEm)}`;
}

/** Troca na lista o estado da conta pelo que a API devolveu, mantendo nome e registro. */
export function aplicarEstado(contas: ContaDoPiloto[], estado: EstadoDoPiloto): ContaDoPiloto[] {
  return contas.map((conta) => (conta.userId === estado.userId ? { ...conta, ...estado } : conta));
}

export function mensagemDeFalha(erro: unknown): string {
  if (!(erro instanceof ErroDaApi)) return 'Não foi possível concluir. Tente de novo.';
  if (erro.status === 0) return 'Sem resposta do servidor. Confira a conexão e tente de novo.';
  if (erro.status === 401) return 'Sua sessão acabou. Entre de novo.';
  if (erro.status === 403) return erro.message;
  if (erro.status === 404) return 'Esta conta não existe mais. Atualize a lista.';
  return 'Não foi possível concluir. Tente de novo.';
}
