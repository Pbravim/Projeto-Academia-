import type { PrescricaoRecebida, RegistroExercicioPrescrito } from '@academia/contracts';

import type { ExerciseRepository } from '../../domain/exercises/repositories/ExerciseRepository';
import type { SerieRegistradaRepository } from '../../domain/sessoes/repositories/SerieRegistradaRepository';
import type { SessaoExercicioRepository } from '../../domain/sessoes/repositories/SessaoExercicioRepository';

import { exercicioLocalDoPrescrito } from './IniciarSessaoPrescritaUseCase';
import { registrosParaOPersonal } from './sessaoPrescritaNaSessaoNormal';

interface Dependencias {
  prescricoes: {
    /** A sessão prescrita aberta com este id, se a sessão normal veio de uma ficha do personal. */
    sessaoLocal(id: string): Promise<{ ficha: PrescricaoRecebida; concluidaEm: string | null } | null>;
    /** Guarda o resumo no aparelho e o envia ao personal quando houver rede. */
    concluir(id: string, registros: RegistroExercicioPrescrito[]): Promise<unknown>;
  };
  sessaoExercicioRepository: Pick<SessaoExercicioRepository, 'listBySessaoId'>;
  serieRegistradaRepository: Pick<SerieRegistradaRepository, 'listBySessaoExercicioIds'>;
  exerciseRepository: Pick<ExerciseRepository, 'findById' | 'findByNormalizedName'>;
}

export type EnvioDaSessaoPrescrita = 'nao-prescrita' | 'ja-enviada' | 'sem-series' | 'enviada';

/**
 * Ao finalizar uma sessão normal que veio da ficha do personal, monta o resumo
 * do que foi feito e o entrega à fila de envio. Sessão de ficha própria ou
 * sessão livre não tem o que enviar.
 */
export class EnviarSessaoPrescritaUseCase {
  constructor(private readonly dependencies: Dependencias) {}

  async execute(sessaoId: string): Promise<EnvioDaSessaoPrescrita> {
    const d = this.dependencies;
    const prescrita = await d.prescricoes.sessaoLocal(sessaoId);
    if (!prescrita) return 'nao-prescrita';
    if (prescrita.concluidaEm) return 'ja-enviada';

    const idLocalPara = new Map<string, string>();
    for (const item of prescrita.ficha.exercicios) {
      const local = await exercicioLocalDoPrescrito(d.exerciseRepository, item);
      if (local) idLocalPara.set(item.id, local.toPrimitives().id);
    }
    const exercicios = (await d.sessaoExercicioRepository.listBySessaoId(sessaoId)).map((e) => e.toPrimitives());
    const series = (await d.serieRegistradaRepository.listBySessaoExercicioIds(exercicios.map((e) => e.id))).map((s) => s.toPrimitives());

    const registros = registrosParaOPersonal(prescrita.ficha.exercicios, idLocalPara, exercicios, series);
    // A API não aceita sessão concluída sem nenhuma série; a sessão do aluno fica no histórico dele de qualquer forma.
    if (registros.length === 0) return 'sem-series';
    await d.prescricoes.concluir(sessaoId, registros);
    return 'enviada';
  }
}
