export interface CircunferenciaAvaliacao {
  nome: string;
  valorCm: number;
}

export interface TesteAvaliacao {
  nome: string;
  resultado: string;
  unidade: string;
}

export interface FotoAvaliacao {
  /** UUID estável da foto; #93/#95 deve referenciar este ID sem recalculá-lo ao corrigir/compartilhar a avaliação. */
  id: string;
  tipo: 'image/jpeg' | 'image/png';
  tamanho: number;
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
  revisao: number;
  correcaoNaoVista?: boolean;
  /** Opcional para compatibilidade com APIs anteriores à #92. */
  fotos?: FotoAvaliacao[];
}

export interface CorrigirAvaliacao extends Omit<SalvarAvaliacao, 'data'> {
  revisaoBase: number;
  tentativaId: string;
}

export interface RevisaoAvaliacao extends SalvarAvaliacao {
  revisao: number;
  publicadaEm: string;
  corrigidaEm: string;
  fotos: FotoAvaliacao[];
}
