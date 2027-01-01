import type { DadosDaFicha, MetodoPrescrito, PublicarPrescricao, TipoExercicioPrescrito } from '@academia/contracts';
import { BadRequestException } from '@nestjs/common';

export type ConteudoFicha = Pick<PublicarPrescricao, 'nome' | 'exercicioIds' | 'recomendacoes' | 'detalhesExercicios'> & DadosDaFicha;

/** Valores de uma recomendação como ficam guardados: números, e o método como texto. */
export type ValoresDaRecomendacao = Record<string, number | string>;

export const metodosPrescritos: readonly MetodoPrescrito[] = ['drop_set', 'piramide', 'rest_pause'];

export function recomendacoesPorExercicio({ exercicioIds, recomendacoes }: ConteudoFicha) {
  const permitidos = new Set(exercicioIds);
  const porId = new Map<string, ValoresDaRecomendacao>();
  for (const { exercicioId, ...valores } of recomendacoes ?? []) {
    if (!permitidos.has(exercicioId) || porId.has(exercicioId)) {
      throw new BadRequestException('Associe uma recomendação a cada exercício selecionado.');
    }
    porId.set(exercicioId, Object.fromEntries(Object.entries(valores).filter(([, valor]) => valor !== undefined)));
  }
  return porId;
}

export function recomendacaoCompativel(tipo: TipoExercicioPrescrito, valores?: ValoresDaRecomendacao) {
  if (!valores || !Object.keys(valores).length) return undefined;
  const porTempo = tipo === 'cardio' || tipo === 'hold';
  if ((porTempo && valores.repeticoes !== undefined) || (!porTempo && valores.duracaoSegundos !== undefined) ||
      (tipo !== 'reps_load' && valores.cargaKg !== undefined)) {
    throw new BadRequestException('Use recomendações compatíveis com o tipo de exercício.');
  }
  const { repeticoes, repeticoesMax, metodo } = valores;
  if (repeticoesMax !== undefined && (typeof repeticoes !== 'number' || typeof repeticoesMax !== 'number' || repeticoesMax <= repeticoes)) {
    throw new BadRequestException('Na faixa de repetições, informe o mínimo e um máximo maior que ele.');
  }
  // Drop-set e pirâmide mexem na carga entre as séries; rest-pause só precisa de repetições.
  if (metodo !== undefined && (porTempo || (metodo !== 'rest_pause' && tipo !== 'reps_load'))) {
    throw new BadRequestException('Use um método compatível com o tipo de exercício.');
  }
  return valores;
}

/**
 * Bi-set, tri-set e circuito: cada número de grupo cobre um único trecho contínuo da ficha,
 * com pelo menos dois exercícios. Recebe os grupos na ordem da ficha (`undefined` = sem grupo).
 */
export function validarGrupos(grupos: readonly (number | undefined)[]) {
  const fechados = new Set<number>();
  for (let i = 0; i < grupos.length; i++) {
    const grupo = grupos[i];
    if (grupo === undefined) continue;
    const comecaAqui = grupos[i - 1] !== grupo;
    const sozinho = comecaAqui && grupos[i + 1] !== grupo;
    if (sozinho || (comecaAqui && fechados.has(grupo))) {
      throw new BadRequestException('Agrupe exercícios vizinhos na ficha, pelo menos dois por grupo.');
    }
    if (grupos[i + 1] !== grupo) fechados.add(grupo);
  }
}
