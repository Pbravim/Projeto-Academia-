import type { EdicaoDeAvaliacao } from './edicao';

/**
 * Edições em andamento, só na memória da aba (nada de saúde no armazenamento do navegador): se a
 * sessão acabar no meio, o que foi digitado continua aqui depois de entrar de novo na mesma conta.
 */
export class EdicoesGuardadas {
  private contaId: string | null = null;
  private aberta: string | null = null;
  private readonly itens = new Map<string, { aluno: string; edicao: EdicaoDeAvaliacao }>();

  /** Outra conta nunca vê o que a anterior digitou. */
  assumir(contaId: string): void {
    if (this.contaId !== null && this.contaId !== contaId) this.limpar();
    this.contaId = contaId;
  }

  abrir(vinculoId: string, aluno: string, edicao: EdicaoDeAvaliacao): void {
    this.itens.set(vinculoId, { aluno, edicao });
    this.aberta = vinculoId;
  }

  /** Só a que ainda tem algo a perder. */
  de(vinculoId: string): EdicaoDeAvaliacao | undefined {
    const edicao = this.itens.get(vinculoId)?.edicao;
    return edicao && (edicao.pendente || edicao.ocupada) ? edicao : undefined;
  }

  /** Nomes dos alunos com algo por salvar. */
  pendentes(): string[] {
    return [...this.itens.values()].filter(({ edicao }) => edicao.pendente).map(({ aluno }) => aluno);
  }

  fechar(vinculoId: string): void { this.itens.delete(vinculoId); }

  descartarAberta(): void {
    if (this.aberta !== null) this.fechar(this.aberta);
  }

  limpar(): void {
    this.itens.clear();
    this.aberta = null;
  }
}
