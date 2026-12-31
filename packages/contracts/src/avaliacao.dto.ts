export interface CircunferenciaAvaliacao {
  nome: string;
  valorCm: number;
}

export interface TesteAvaliacao {
  nome: string;
  resultado: string;
  unidade: string;
}

export type DobraAvaliacao = 'peito' | 'axilar_media' | 'triceps' | 'subescapular' | 'abdomen' | 'supra_iliaca' | 'coxa';
export type SexoAvaliacao = 'masculino' | 'feminino';
export type PoseFotoAvaliacao = 'frente' | 'costas' | 'ladoDireito' | 'ladoEsquerdo';

/** Dobras cutâneas e o que a fórmula do % de gordura precisa saber do aluno (P4). */
export interface ComposicaoAvaliacao {
  /** Dobras em milímetros; as mesmas chaves do registro de medidas do aluno. */
  dobrasMm?: Partial<Record<DobraAvaliacao, number>>;
  sexo?: SexoAvaliacao;
  /** Data de nascimento, em AAAA-MM-DD. */
  nascimento?: string;
}

/** % de gordura calculado pelo servidor (Jackson e Pollock, 7 ou 3 dobras) na data da avaliação. */
export interface GorduraAvaliacao {
  percentual: number;
  protocolo: 'jp7' | 'jp3';
}

export interface FotoAvaliacao {
  /** UUID estável da foto; #93/#95 deve referenciar este ID sem recalculá-lo ao corrigir/compartilhar a avaliação. */
  id: string;
  tipo: 'image/jpeg' | 'image/png';
  tamanho: number;
  /** Ausente nas fotos anteriores à P4 e nas que o personal não marcou. */
  pose?: PoseFotoAvaliacao;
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
  composicao?: ComposicaoAvaliacao;
  /**
   * Só em rascunho. Na resposta: a versão gravada (sobe a cada gravação). No pedido, opcional: a
   * versão de que a edição partiu; se o rascunho já mudou, a API responde 409 em vez de gravar por cima.
   */
  versaoDoRascunho?: number;
}

export interface Avaliacao extends SalvarAvaliacao {
  /** Presente quando as dobras, o sexo e o nascimento bastam para a conta. */
  gordura?: GorduraAvaliacao;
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
  gordura?: GorduraAvaliacao;
  revisao: number;
  publicadaEm: string;
  corrigidaEm: string;
  fotos: FotoAvaliacao[];
}
