/** Onde a fita passa. Membros têm lado direito (`_d`) e esquerdo (`_e`). Valores em centímetros. */
export const CIRCUNFERENCIAS = [
  'pescoco', 'ombros', 'peito', 'cintura', 'abdomen', 'quadril',
  'braco_d', 'braco_e', 'antebraco_d', 'antebraco_e',
  'coxa_d', 'coxa_e', 'panturrilha_d', 'panturrilha_e',
] as const;

/** As sete dobras do protocolo de Jackson e Pollock. Valores em milímetros. */
export const DOBRAS = ['peito', 'axilar_media', 'triceps', 'subescapular', 'abdomen', 'supra_iliaca', 'coxa'] as const;

export type Circunferencia = (typeof CIRCUNFERENCIAS)[number];
export type Dobra = (typeof DOBRAS)[number];
export type ChaveDeMedida = `circ.${Circunferencia}` | `dobra.${Dobra}`;

export const chaveDaCircunferencia = (local: Circunferencia): ChaveDeMedida => `circ.${local}`;
export const chaveDaDobra = (local: Dobra): ChaveDeMedida => `dobra.${local}`;

export const CHAVES_DE_MEDIDA: readonly ChaveDeMedida[] = [
  ...CIRCUNFERENCIAS.map(chaveDaCircunferencia),
  ...DOBRAS.map(chaveDaDobra),
];

/** Bem abaixo do teto de texto da API: uma observação maior faria o backup recusar a medição. */
export const OBSERVACAO_MAXIMA = 500;

/** O mesmo teto que a API aplica a qualquer medida. */
export const VALOR_MAXIMO_DE_MEDIDA = 500;

export type ValoresDeMedida = Partial<Record<ChaveDeMedida, number>>;

export class MedidaValidationError extends Error {
  constructor(readonly motivo: 'vazia' | 'valor-invalido' | 'data-futura') {
    super(`Medida inválida: ${motivo}.`);
    this.name = 'MedidaValidationError';
  }
}

export interface MedidaCorporalPrimitives {
  id: string;
  dataRegistro: string;
  valores: ValoresDeMedida;
  observacao: string | null;
}

interface NovaMedida {
  id: string;
  dataRegistro: Date;
  valores: ValoresDeMedida;
  observacao?: string | null;
  /** Para recusar data futura; ausente, não confere. */
  agora?: Date;
}

/** Uma medição: as circunferências e dobras que o aluno preencheu num dia. Todas são opcionais; ao menos uma. */
export class MedidaCorporal {
  private constructor(private readonly props: MedidaCorporalPrimitives) {}

  static create(input: NovaMedida): MedidaCorporal {
    const valores: ValoresDeMedida = {};
    for (const chave of CHAVES_DE_MEDIDA) {
      const valor = input.valores[chave];
      if (valor == null) continue;
      // Confere depois de arredondar: 0,04 viraria 0, que nem a API nem o gráfico aceitam.
      const arredondado = Math.round(valor * 10) / 10;
      if (!Number.isFinite(arredondado) || arredondado <= 0 || arredondado > VALOR_MAXIMO_DE_MEDIDA) throw new MedidaValidationError('valor-invalido');
      valores[chave] = arredondado;
    }
    if (Object.keys(valores).length === 0) throw new MedidaValidationError('vazia');
    if (input.agora && input.dataRegistro.getTime() > input.agora.getTime()) throw new MedidaValidationError('data-futura');
    const observacao = input.observacao?.trim().replace(/\s+/g, ' ').slice(0, OBSERVACAO_MAXIMA) || null;
    return new MedidaCorporal({ id: input.id, dataRegistro: input.dataRegistro.toISOString(), valores, observacao });
  }

  static restore(primitives: MedidaCorporalPrimitives): MedidaCorporal {
    return new MedidaCorporal(primitives);
  }

  toPrimitives(): MedidaCorporalPrimitives {
    return { ...this.props, valores: { ...this.props.valores } };
  }
}

/** Lê o que veio do banco ou do servidor: só chaves conhecidas com número válido. */
export function lerValores(bruto: unknown): ValoresDeMedida {
  const valores: ValoresDeMedida = {};
  if (typeof bruto !== 'object' || bruto === null) return valores;
  for (const chave of CHAVES_DE_MEDIDA) {
    const valor = (bruto as Record<string, unknown>)[chave];
    if (typeof valor === 'number' && Number.isFinite(valor) && valor > 0 && valor <= VALOR_MAXIMO_DE_MEDIDA) valores[chave] = valor;
  }
  return valores;
}

export interface MedidaCorporalRepository {
  save(medida: MedidaCorporal): Promise<void>;
  /** Da mais recente para a mais antiga. */
  list(): Promise<MedidaCorporal[]>;
  delete(id: string): Promise<void>;
}
