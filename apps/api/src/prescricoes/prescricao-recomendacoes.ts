import type { PublicarPrescricao, TipoExercicioPrescrito } from '@academia/contracts';
import { BadRequestException } from '@nestjs/common';

export type ConteudoFicha = Pick<PublicarPrescricao, 'nome' | 'exercicioIds' | 'recomendacoes' | 'detalhesExercicios'>;

export function recomendacoesPorExercicio({ exercicioIds, recomendacoes }: ConteudoFicha) {
  const permitidos = new Set(exercicioIds);
  const porId = new Map<string, Record<string, number>>();
  for (const { exercicioId, ...valores } of recomendacoes ?? []) {
    if (!permitidos.has(exercicioId) || porId.has(exercicioId)) {
      throw new BadRequestException('Associe uma recomendação a cada exercício selecionado.');
    }
    porId.set(exercicioId, Object.fromEntries(Object.entries(valores).filter(([, valor]) => valor !== undefined)));
  }
  return porId;
}

export function recomendacaoCompativel(tipo: TipoExercicioPrescrito, valores?: Record<string, number>) {
  if (!valores || !Object.keys(valores).length) return undefined;
  const porTempo = tipo === 'cardio' || tipo === 'hold';
  if ((porTempo && valores.repeticoes !== undefined) || (!porTempo && valores.duracaoSegundos !== undefined) ||
      (tipo !== 'reps_load' && valores.cargaKg !== undefined)) {
    throw new BadRequestException('Use recomendações compatíveis com o tipo de exercício.');
  }
  return valores;
}
