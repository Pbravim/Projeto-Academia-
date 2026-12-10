export interface ConfiguracaoCompartilhamentoSessoes {
  inicio: string;
  fim: string;
  fuso: string;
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
  sessoes: SessaoCompartilhada[];
  proximoCursor: string | null;
}
