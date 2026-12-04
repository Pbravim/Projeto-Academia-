export interface CircunferenciaAvaliacao {
  nome: string;
  valorCm: number;
}

export interface TesteAvaliacao {
  nome: string;
  resultado: string;
  unidade: string;
}

export interface SalvarAvaliacao {
  /** Data da avaliação no calendário, em AAAA-MM-DD. */
  data: string;
  objetivos?: string;
  experiencia?: string;
  limitacoes?: string;
  observacoes?: string;
  pesoKg?: number;
  alturaCm?: number;
  circunferencias?: CircunferenciaAvaliacao[];
  testes?: TesteAvaliacao[];
}

export interface Avaliacao extends SalvarAvaliacao {
  id: string;
  vinculoId: string;
  publicadaEm: string | null;
}
