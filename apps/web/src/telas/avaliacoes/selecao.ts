import type { Revogacao } from './compartilhado';
import { alternarEscolha } from './registros';

export interface EstadoDaSelecao {
  escolha: string[];
  /** Saíram da tela sem reler as páginas já carregadas. */
  revogados: string[];
  aviso: boolean;
}

/** O que está marcado para comparar e o que o aluno deixou de compartilhar. */
export class SelecaoDaLinha implements Revogacao {
  private estadoAtual: EstadoDaSelecao = { escolha: [], revogados: [], aviso: false };
  private readonly ouvintes = new Set<() => void>();

  constructor(private readonly sumiu: (chave: string) => Promise<boolean>) {}

  get estado(): EstadoDaSelecao { return this.estadoAtual; }

  acompanhar = (ouvinte: () => void): (() => void) => {
    this.ouvintes.add(ouvinte);
    return () => { this.ouvintes.delete(ouvinte); };
  };

  alternar = (marcadas: string[], chave: string): void => {
    this.mudar({ escolha: alternarEscolha(marcadas, chave), aviso: false });
  };

  fecharComparacao = (): void => this.mudar({ escolha: [] });

  conferir = async (chave: string): Promise<boolean> => {
    if (!(await this.sumiu(chave))) return false;
    const { revogados, escolha } = this.estadoAtual;
    this.mudar({ revogados: [...revogados, chave], escolha: escolha.filter((outra) => outra !== chave), aviso: true });
    return true;
  };

  sucesso = (): void => {
    if (this.estadoAtual.aviso) this.mudar({ aviso: false });
  };

  /** A lista vai ser lida do começo: vale o que o servidor mandar. */
  relida = (): void => this.mudar({ revogados: [], aviso: false });

  private mudar(mudanca: Partial<EstadoDaSelecao>): void {
    this.estadoAtual = { ...this.estadoAtual, ...mudanca };
    for (const ouvinte of this.ouvintes) ouvinte();
  }
}
