export interface ConfiguracaoCompartilhamentoSessoes {
  inicio: string;
  fim: string;
  fuso: string;
  revogadoEm: string | null;
}

/** Concessão de retorno do vínculo: conjunto congelado no aceite, revogável pelo aluno. */
export interface ConfiguracaoRetornoSessoes {
  quantidade: number;
  concedidoEm: string;
  revogadoEm: string | null;
}

export interface SessaoCompartilhada {
  id: string;
  concluidaEm: string;
  nomeFicha: string;
  exercicios: { exercicioId: string; nome: string }[];
  registros: { exercicioId: string; repeticoes: number | null; cargaKg: number | null; duracaoSegundos: number | null }[];
}

export interface PaginaSessoesCompartilhadas {
  autorizado: boolean;
  periodo: ConfiguracaoCompartilhamentoSessoes | null;
  retorno: ConfiguracaoRetornoSessoes | null;
  sessoes: SessaoCompartilhada[];
  proximoCursor: string | null;
}
