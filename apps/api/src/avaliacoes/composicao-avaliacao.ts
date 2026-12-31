import type { ComposicaoAvaliacao, DobraAvaliacao, GorduraAvaliacao, PoseFotoAvaliacao, SexoAvaliacao } from '@academia/contracts';

/** As sete dobras do protocolo de Jackson e Pollock, com as mesmas chaves do registro de medidas do aluno. */
export const DOBRAS_AVALIACAO: readonly DobraAvaliacao[] = ['peito', 'axilar_media', 'triceps', 'subescapular', 'abdomen', 'supra_iliaca', 'coxa'];
export const POSES_FOTO_AVALIACAO: readonly PoseFotoAvaliacao[] = ['frente', 'costas', 'ladoDireito', 'ladoEsquerdo'];
export const LIMITE_DOBRA_MM = 150;

const TRES_DOBRAS: Record<SexoAvaliacao, readonly DobraAvaliacao[]> = {
  masculino: ['peito', 'abdomen', 'coxa'],
  feminino: ['triceps', 'supra_iliaca', 'coxa'],
};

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

const dataCalendario = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Idade em anos completos na data da avaliação (ambas `AAAA-MM-DD`); `null` se não der uma idade plausível. */
export function idadeNaData(nascimento: string, data: string): number | null {
  const n = dataCalendario.exec(nascimento);
  const d = dataCalendario.exec(data);
  if (!n || !d) return null;
  let idade = Number(d[1]) - Number(n[1]);
  if (Number(d[2]) < Number(n[2]) || (Number(d[2]) === Number(n[2]) && Number(d[3]) < Number(n[3]))) idade -= 1;
  return idade >= 0 && idade <= 120 ? idade : null;
}

function soma(dobras: ComposicaoAvaliacao['dobrasMm'], quais: readonly DobraAvaliacao[]): number | null {
  let total = 0;
  for (const dobra of quais) {
    const valor = dobras?.[dobra];
    if (valor === undefined || valor === null) return null;
    total += valor;
  }
  return total;
}

/**
 * Percentual de gordura pelas dobras, com a mesma conta do registro do aluno no app: 7 dobras
 * quando todas foram medidas, senão as 3 do sexo; densidade convertida pela equação de Siri.
 * `null` quando faltam dobras, sexo ou nascimento, ou quando o resultado sai fora do plausível.
 */
export function gorduraDaAvaliacao(composicao: ComposicaoAvaliacao | null | undefined, data: string): GorduraAvaliacao | null {
  if (!composicao?.sexo || !composicao.nascimento) return null;
  const idade = idadeNaData(composicao.nascimento, data);
  if (idade === null) return null;
  const sete = soma(composicao.dobrasMm, DOBRAS_AVALIACAO);
  const protocolo = sete !== null ? 'jp7' : 'jp3';
  const s = sete ?? soma(composicao.dobrasMm, TRES_DOBRAS[composicao.sexo]);
  if (s === null) return null;
  const [a, b, c, d] = DENSIDADE[protocolo][composicao.sexo];
  const densidade = a - b * s + c * s * s - d * idade;
  const percentual = Math.round((495 / densidade - 450) * 10) / 10;
  return percentual >= 2 && percentual <= 70 ? { percentual, protocolo } : null;
}

/** Só o que o contrato conhece, em ordem fixa; `null` quando nada foi informado. */
export function composicaoNormalizada(composicao: ComposicaoAvaliacao | null | undefined): ComposicaoAvaliacao | null {
  if (!composicao) return null;
  const dobrasMm: NonNullable<ComposicaoAvaliacao['dobrasMm']> = {};
  for (const dobra of DOBRAS_AVALIACAO) {
    const valor = composicao.dobrasMm?.[dobra];
    if (valor !== undefined && valor !== null) dobrasMm[dobra] = valor;
  }
  const resultado: ComposicaoAvaliacao = {
    ...(Object.keys(dobrasMm).length ? { dobrasMm } : {}),
    ...(composicao.sexo ? { sexo: composicao.sexo } : {}),
    ...(composicao.nascimento ? { nascimento: composicao.nascimento } : {}),
  };
  return Object.keys(resultado).length ? resultado : null;
}

/** A composição como foi gravada (JSON do banco), ou `undefined`. */
export function composicaoGravada(valor: unknown): ComposicaoAvaliacao | undefined {
  return valor && typeof valor === 'object' && !Array.isArray(valor) ? composicaoNormalizada(valor as ComposicaoAvaliacao) ?? undefined : undefined;
}

export function gorduraGravada(valor: unknown): GorduraAvaliacao | undefined {
  if (!valor || typeof valor !== 'object') return undefined;
  const { percentual, protocolo } = valor as Partial<GorduraAvaliacao>;
  return typeof percentual === 'number' && (protocolo === 'jp7' || protocolo === 'jp3') ? { percentual, protocolo } : undefined;
}

export function poseGravada(valor: unknown): PoseFotoAvaliacao | undefined {
  return POSES_FOTO_AVALIACAO.includes(valor as PoseFotoAvaliacao) ? valor as PoseFotoAvaliacao : undefined;
}
