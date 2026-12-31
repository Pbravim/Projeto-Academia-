import type { TreinoJsonExercicioV1, TreinoJsonV1 } from '../treino-json/TreinoJsonSchema';

/** Os mesmos tetos de `codigos-treino.dto.ts` no servidor. */
export const LIMITE_EXERCICIOS_TREINO_COMPARTILHADO = 100;
export const LIMITE_OBJETIVO_TREINO_COMPARTILHADO = 2000;
const NOME_DO_TREINO = [2, 200] as const;
const NOME_DO_EXERCICIO = [1, 200] as const;
const EQUIPAMENTO = [1, 100] as const;
const GRUPO = [1, 20] as const;
/** [mínimo, máximo, só inteiro] */
const NUMEROS = {
  seriesAlvo: [1, 99, true],
  repsAlvo: [1, 999, true],
  repsMax: [1, 999, true],
  rirAlvo: [0, 5, true],
  descansoSegundos: [0, 3600, true],
  duracaoSegundos: [0, 86_400, false],
  distanciaMetros: [0, 1_000_000, false],
  intensidade: [0, 1_000_000, false],
} as const;
const CONTROLE = /[\p{Cc}\p{Cs}]/u;
const NOME_NA_MENSAGEM = 40;

export type CampoComLimite = 'nome' | 'objetivo' | 'exercicios' | 'equipamento' | 'grupo' | keyof typeof NUMEROS;

export interface ProblemaDoTreino {
  tipo: 'limite' | 'caractere';
  campo: CampoComLimite;
  min?: number;
  max?: number;
  /** Ausentes quando o problema é do treino, e não de um exercício. */
  posicao?: number;
  exercicio?: string;
}

function problemaDoTexto(campo: CampoComLimite, valor: string, [min, max]: readonly [number, number]): ProblemaDoTreino | null {
  // Como o servidor: apara e junta os espaços antes de medir.
  const texto = valor.trim().replace(/\s+/g, ' ');
  if (CONTROLE.test(texto)) return { tipo: 'caractere', campo };
  const tamanho = [...texto].length;
  return tamanho < min || tamanho > max ? { tipo: 'limite', campo, min, max } : null;
}

function problemaDoNumero(item: TreinoJsonExercicioV1, campo: keyof typeof NUMEROS): ProblemaDoTreino | null {
  const valor = item[campo];
  if (valor === undefined) return null;
  const [minimo, max, inteiro] = NUMEROS[campo];
  // O teto da faixa não pode ficar abaixo do piso.
  const min = campo === 'repsMax' ? Math.max(minimo, item.repsAlvo ?? minimo) : minimo;
  const valido = Number.isFinite(valor) && valor >= min && valor <= max && (!inteiro || Number.isInteger(valor));
  return valido ? null : { tipo: 'limite', campo, min, max };
}

function problemaDoExercicio(item: TreinoJsonExercicioV1): ProblemaDoTreino | null {
  const textos = [
    problemaDoTexto('nome', item.nome, NOME_DO_EXERCICIO),
    item.equipamento === undefined ? null : problemaDoTexto('equipamento', item.equipamento, EQUIPAMENTO),
    item.grupo === undefined ? null : problemaDoTexto('grupo', item.grupo, GRUPO),
  ];
  const numeros = (Object.keys(NUMEROS) as (keyof typeof NUMEROS)[]).map((campo) => problemaDoNumero(item, campo));
  return [...textos, ...numeros].find((problema) => problema !== null) ?? null;
}

/** O primeiro ponto do treino que o servidor recusaria; `null` quando pode ser enviado. */
export function problemaDoTreino(treino: TreinoJsonV1): ProblemaDoTreino | null {
  const doTreino = problemaDoTexto('nome', treino.nome, NOME_DO_TREINO)
    ?? (treino.objetivo === undefined ? null
      : problemaDoTexto('objetivo', treino.objetivo, [1, LIMITE_OBJETIVO_TREINO_COMPARTILHADO]));
  if (doTreino) return doTreino;
  const quantidade = treino.exercicios.length;
  if (quantidade < 1 || quantidade > LIMITE_EXERCICIOS_TREINO_COMPARTILHADO) {
    return { tipo: 'limite', campo: 'exercicios', min: 1, max: LIMITE_EXERCICIOS_TREINO_COMPARTILHADO };
  }
  for (const [indice, item] of treino.exercicios.entries()) {
    const problema = problemaDoExercicio(item);
    if (problema) return { ...problema, posicao: indice + 1, exercicio: item.nome.slice(0, NOME_NA_MENSAGEM) };
  }
  return null;
}
