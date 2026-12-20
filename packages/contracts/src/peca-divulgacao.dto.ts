export interface CriarPecaDivulgacao {
  vinculoId: string;
  exercicioId: string;
  tituloDivulgacao?: string;
  inicio: string;
  fim: string;
  canais: string[];
}

export interface AprovarCanaisPecaDivulgacao {
  canais: string[];
}

export interface PecaDivulgacao {
  id: string;
  canais: { nome: string; estado: 'pendente' | 'aceito'; aceitoEm: string | null }[];
  snapshot: {
    exercicio: string;
    inicio: string;
    fim: string;
    cargas: { data: string; cargaMaximaKg: number }[];
  };
  criadaEm: string;
  revogadaEm: string | null;
  /**
   * Só na lista do personal: o vínculo ativo da peça está em Modo de consulta pela redução do limite de
   * alunos ativos, então propor canais é recusado com `VINCULO_EM_CONSULTA`. O aluno nunca recebe este campo.
   */
  emConsulta?: true;
}
