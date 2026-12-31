import type {
  DiaDaSemana, DiaPlanoPropostoIa, ExercicioDePrescricao, FichaPropostaIa, ParametrosPrescricao, PropostaTreinoIa,
  TipoExercicioPrescrito, TipoGeracaoTreinoIa,
} from '@academia/contracts';

import type { ExercicioDoCatalogoIa, FichaGerada, PropostaTreinoGerada } from './provedor-ia-treino';

/** A IA devolveu algo que não pode virar proposta. É tratado como falha: não consome Crédito de IA. */
export class PropostaIaInvalidaError extends Error {}

export const DIAS: DiaDaSemana[] = ['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom'];
const MAXIMO_FICHAS_CONJUNTO = 7;
const MAXIMO_EXERCICIOS = 50;
const MAXIMO_RESUMO = 2000;
const MAXIMO_PERGUNTAS = 10;
/** Respostas que um pedido carrega, somadas todas as rodadas de perguntas: o teto de perguntas da IA por pedido. */
export const MAXIMO_RESPOSTAS_DO_PEDIDO = 20;
const MAXIMO_PERGUNTA = 500;

/** O que a IA propõe: só os valores numéricos básicos. Método, grupo e faixa de repetições ficam com o personal. */
type CampoDaIa = 'series' | 'repeticoes' | 'cargaKg' | 'duracaoSegundos' | 'descansoSegundos';

/** Mesmos limites de `ParametrosPrescricaoDto`: a proposta precisa ser publicável como veio. */
const LIMITES: Record<CampoDaIa, { minimo: number; maximo: number; inteiro: boolean }> = {
  series: { minimo: 1, maximo: 9999, inteiro: true },
  repeticoes: { minimo: 1, maximo: 9999, inteiro: true },
  cargaKg: { minimo: 0, maximo: 9999, inteiro: false },
  duracaoSegundos: { minimo: 1, maximo: 86400, inteiro: true },
  descansoSegundos: { minimo: 0, maximo: 86400, inteiro: true },
};

export function exigir(condicao: unknown, motivo: string): asserts condicao {
  if (!condicao) throw new PropostaIaInvalidaError(motivo);
}

export function texto(valor: unknown, maximo: number, campo: string): string {
  exigir(typeof valor === 'string' && valor.trim().length > 0 && valor.trim().length <= maximo, `${campo} inválido`);
  return valor.trim();
}

/** Campo que não cabe no tipo do exercício: o mesmo critério da publicação da prescrição. */
function incompativel(tipo: TipoExercicioPrescrito, campo: CampoDaIa): boolean {
  const porTempo = tipo === 'cardio' || tipo === 'hold';
  return (campo === 'repeticoes' && porTempo) || (campo === 'duracaoSegundos' && !porTempo) || (campo === 'cargaKg' && tipo !== 'reps_load');
}

/** Recomendação dentro dos limites da publicação e compatível com o tipo do exercício; vazia volta indefinida. */
export function recomendacao(gerado: ParametrosPrescricao, tipo: TipoExercicioPrescrito): ParametrosPrescricao | undefined {
  const valores: ParametrosPrescricao = {};
  for (const campo of Object.keys(LIMITES) as CampoDaIa[]) {
    const valor = gerado[campo];
    if (valor === undefined || valor === null) continue;
    const { minimo, maximo, inteiro } = LIMITES[campo];
    exigir(typeof valor === 'number' && Number.isFinite(valor) && valor >= minimo && valor <= maximo && (!inteiro || Number.isInteger(valor)),
      `${campo} fora dos limites`);
    exigir(!incompativel(tipo, campo), `${campo} incompatível com o tipo do exercício`);
    valores[campo] = valor;
  }
  return Object.keys(valores).length ? valores : undefined;
}

function ficha(gerada: FichaGerada, catalogo: Map<string, ExercicioDoCatalogoIa>): FichaPropostaIa {
  exigir(gerada && Array.isArray(gerada.exercicios), 'ficha sem exercícios');
  exigir(gerada.exercicios.length >= 1 && gerada.exercicios.length <= MAXIMO_EXERCICIOS, 'quantidade de exercícios fora do limite');
  const vistos = new Set<string>();
  const exercicios = gerada.exercicios.map((gerado): ExercicioDePrescricao => {
    const fonte = catalogo.get(gerado?.exercicioId);
    exigir(fonte, 'exercício fora do catálogo');
    exigir(!vistos.has(fonte.id), 'exercício repetido na ficha');
    vistos.add(fonte.id);
    const valores = recomendacao(gerado, fonte.tipo);
    return {
      id: fonte.id, nome: fonte.nome, tipo: fonte.tipo,
      ...(valores ? { recomendacao: valores } : {}), ...(fonte.proprio ? { proprio: true } : {}),
    };
  });
  return { nome: texto(gerada.nome, 120, 'nome da ficha'), exercicios };
}

function plano(gerado: PropostaTreinoGerada['plano'], fichas: number): DiaPlanoPropostoIa[] {
  exigir(Array.isArray(gerado) && gerado.length === DIAS.length, 'o plano precisa dos sete dias');
  const porDia = new Map(gerado.map((item) => [item?.dia, item?.ficha]));
  exigir(porDia.size === DIAS.length, 'dia repetido no plano');
  const dias = DIAS.map((dia) => {
    const posicao = porDia.get(dia);
    exigir(posicao === null || (Number.isInteger(posicao) && posicao! >= 0 && posicao! < fichas), 'dia do plano aponta ficha inexistente');
    return { dia, ficha: posicao as number | null };
  });
  exigir(dias.some((dia) => dia.ficha !== null), 'o plano não tem dia de treino');
  return dias;
}

/**
 * Converte a saída crua do provedor na proposta entregue ao personal. Tudo é conferido contra o
 * catálogo que o personal pode prescrever e contra os limites da publicação: o que passa aqui pode
 * ser publicado como veio, e o que não passa é falha da IA, nunca uma proposta pela metade.
 */
export function propostaValida(tipo: TipoGeracaoTreinoIa, gerada: PropostaTreinoGerada, catalogo: ExercicioDoCatalogoIa[]): PropostaTreinoIa {
  exigir(gerada && Array.isArray(gerada.fichas), 'proposta sem fichas');
  const maximo = tipo === 'ficha' ? 1 : MAXIMO_FICHAS_CONJUNTO;
  exigir(gerada.fichas.length >= 1 && gerada.fichas.length <= maximo, 'quantidade de fichas fora do pedido');
  const porId = new Map(catalogo.map((item) => [item.id, item]));
  const fichas = gerada.fichas.map((item) => ficha(item, porId));
  const resumo = gerada.resumo === undefined ? undefined : texto(gerada.resumo, MAXIMO_RESUMO, 'resumo');
  return {
    ...(resumo ? { resumo } : {}),
    fichas,
    // A ficha isolada não leva plano, mesmo que a IA mande um.
    ...(tipo === 'conjunto' ? { plano: plano(gerada.plano, fichas.length) } : {}),
  };
}

/**
 * Perguntas da IA por informação essencial ausente: de uma a dez, com texto, sem repetição (a
 * mesma pergunta com outra caixa ou espaçamento conta uma vez). `cabem` é quantas respostas o
 * pedido ainda comporta: pergunta além disso nunca poderia ser respondida, então a IA falhou.
 */
export function perguntasValidas(perguntas: unknown, cabem: number = MAXIMO_PERGUNTAS): string[] {
  exigir(Array.isArray(perguntas) && perguntas.length >= 1 && perguntas.length <= MAXIMO_PERGUNTAS, 'perguntas fora do limite');
  const unicas = new Map<string, string>();
  for (const pergunta of perguntas) {
    const lida = texto(pergunta, MAXIMO_PERGUNTA, 'pergunta');
    const chave = lida.replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR');
    if (!unicas.has(chave)) unicas.set(chave, lida);
  }
  exigir(unicas.size <= cabem, 'perguntas além do que o pedido ainda comporta');
  return [...unicas.values()];
}
