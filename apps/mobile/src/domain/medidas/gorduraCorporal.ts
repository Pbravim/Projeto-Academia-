import type { Dobra, ValoresDeMedida } from './medidas';
import { chaveDaDobra, DOBRAS } from './medidas';

export type Sexo = 'masculino' | 'feminino';

export interface PerfilCorporal {
  sexo: Sexo;
  /** `AAAA-MM-DD`. */
  nascimento: string;
}

export interface GorduraCorporal {
  percentual: number;
  protocolo: 'jp7' | 'jp3';
}

const TRES_DOBRAS: Record<Sexo, readonly Dobra[]> = {
  masculino: ['peito', 'abdomen', 'coxa'],
  feminino: ['triceps', 'supra_iliaca', 'coxa'],
};

/** As dobras que cada sexo precisa preencher para o protocolo de 3 dobras. */
export const dobrasDoProtocoloDeTres = (sexo: Sexo): readonly Dobra[] => TRES_DOBRAS[sexo];

/** Coeficientes de Jackson e Pollock (1978) e Jackson, Pollock e Ward (1980): densidade = a − b·S + c·S² − d·idade. */
const DENSIDADE = {
  jp3: {
    masculino: [1.10938, 0.0008267, 0.0000016, 0.0002574],
    feminino: [1.0994921, 0.0009929, 0.0000023, 0.0001392],
  },
  jp7: {
    masculino: [1.112, 0.00043499, 0.00000055, 0.00028826],
    feminino: [1.097, 0.00046971, 0.00000056, 0.00012828],
  },
} as const;

/** Idade em anos completos na data da medição; `null` se a data de nascimento não serve. */
export function idadeEm(nascimento: string, data: Date): number | null {
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(nascimento);
  if (!partes) return null;
  const [ano, mes, dia] = [Number(partes[1]), Number(partes[2]), Number(partes[3])];
  let idade = data.getFullYear() - ano;
  if (data.getMonth() + 1 < mes || (data.getMonth() + 1 === mes && data.getDate() < dia)) idade -= 1;
  return idade >= 0 && idade <= 120 ? idade : null;
}

function soma(valores: ValoresDeMedida, dobras: readonly Dobra[]): number | null {
  let total = 0;
  for (const dobra of dobras) {
    const valor = valores[chaveDaDobra(dobra)];
    if (valor == null) return null;
    total += valor;
  }
  return total;
}

/**
 * Percentual de gordura pelas dobras: 7 dobras quando todas foram medidas, senão
 * as 3 do sexo; densidade convertida pela equação de Siri. `null` quando faltam
 * dobras, sexo ou idade, ou quando o resultado sai fora do plausível.
 */
export function gorduraCorporal(valores: ValoresDeMedida, perfil: PerfilCorporal | null, data: Date): GorduraCorporal | null {
  if (!perfil) return null;
  const idade = idadeEm(perfil.nascimento, data);
  if (idade == null) return null;
  const sete = soma(valores, DOBRAS);
  const protocolo = sete != null ? 'jp7' : 'jp3';
  const s = sete ?? soma(valores, TRES_DOBRAS[perfil.sexo]);
  if (s == null) return null;
  const [a, b, c, d] = DENSIDADE[protocolo][perfil.sexo];
  const densidade = a - b * s + c * s * s - d * idade;
  const percentual = Math.round((495 / densidade - 450) * 10) / 10;
  return percentual >= 2 && percentual <= 70 ? { percentual, protocolo } : null;
}
