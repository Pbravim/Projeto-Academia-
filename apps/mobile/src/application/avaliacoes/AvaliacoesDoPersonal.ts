import type { Avaliacao } from '@academia/contracts';

export interface FonteDasAvaliacoes {
  /** Conta com sessão aberta neste aparelho; `null` sem sessão. */
  contaAtual(): string | null;
  /** Vínculos em que a conta é aluno, ativos ou encerrados. */
  vinculos(): Promise<{ id: string }[]>;
  avaliacoes(vinculoId: string): Promise<Avaliacao[]>;
  /** Recebe a falha de um vínculo, que não interrompe os outros. */
  registrarErro?(onde: string, erro: unknown): void;
}

export interface AvaliacoesDoPersonal {
  /**
   * Avaliações publicadas pelos personais da conta atual, da mais recente para a mais antiga.
   * Só leitura: nada é copiado para o registro do aluno. Sem sessão devolve vazio. Um vínculo que
   * falha fica de fora (e a consulta não é guardada); se a lista de vínculos falhar, o erro sobe.
   */
  publicadas(): Promise<Avaliacao[]>;
}

/** Guarda a última consulta por `validadeMs`, para as telas de peso e de medidas não repetirem a ida ao servidor. */
export function criarAvaliacoesDoPersonal(
  fonte: FonteDasAvaliacoes, validadeMs = 60_000, agora: () => number = Date.now,
): AvaliacoesDoPersonal {
  let guardada: { conta: string; em: number; consulta: Promise<Avaliacao[]> } | null = null;

  async function consultar(): Promise<Avaliacao[]> {
    const vinculos = await fonte.vinculos();
    const consulta = guardada;
    const listas = await Promise.all(vinculos.map(({ id }) => fonte.avaliacoes(id).catch((erro: unknown) => {
      fonte.registrarErro?.('avaliacoes.do_personal', erro);
      // Resultado pela metade não fica guardado: a próxima tela tenta de novo.
      if (guardada === consulta) guardada = null;
      return [] as Avaliacao[];
    })));
    return listas.flat()
      .filter((avaliacao) => Boolean(avaliacao.publicadaEm))
      .sort((a, b) => b.data.localeCompare(a.data) || a.id.localeCompare(b.id));
  }

  return {
    async publicadas() {
      const conta = fonte.contaAtual();
      if (!conta) return [];
      if (!guardada || guardada.conta !== conta || agora() - guardada.em >= validadeMs) {
        let iniciar!: () => void;
        const nova = { conta, em: agora(), consulta: new Promise<void>((resolve) => { iniciar = resolve; }).then(consultar) };
        guardada = nova;
        // Consulta que falhou não fica guardada: a próxima tentativa volta ao servidor.
        nova.consulta.catch(() => { if (guardada === nova) guardada = null; });
        iniciar();
      }
      const avaliacoes = await guardada.consulta;
      // A conta pode ter trocado durante a consulta: o que chegou é de outra pessoa.
      return fonte.contaAtual() === conta ? avaliacoes : [];
    },
  };
}
