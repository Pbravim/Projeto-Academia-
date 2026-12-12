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
}
