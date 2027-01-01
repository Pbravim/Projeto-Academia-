import type { PrescricaoRecebida, RegistroExercicioPrescrito } from '@academia/contracts';

import type { SerieRegistradaRepository } from '../../domain/sessoes/repositories/SerieRegistradaRepository';
import type { SessaoExercicioRepository } from '../../domain/sessoes/repositories/SessaoExercicioRepository';
import type { SessaoTreinoRepository } from '../../domain/sessoes/repositories/SessaoTreinoRepository';

import { registrosParaOPersonal } from './sessaoPrescritaNaSessaoNormal';

interface SessaoPrescritaAberta { id: string; ficha: PrescricaoRecebida; concluidaEm: string | null }

interface Dependencias {
  prescricoes: {
    /** A sessão prescrita aberta com este id, se a sessão normal veio de uma ficha do personal. */
    sessaoLocal(id: string): Promise<SessaoPrescritaAberta | null>;
    /** As sessões prescritas da conta que ainda não têm resumo. */
    abertas(): Promise<SessaoPrescritaAberta[]>;
    /** Guarda o resumo no aparelho e o envia ao personal quando houver rede. */
    concluir(id: string, registros: RegistroExercicioPrescrito[], concluidaEm?: string): Promise<unknown>;
  };
  sessaoTreinoRepository: Pick<SessaoTreinoRepository, 'findById'>;
  sessaoExercicioRepository: Pick<SessaoExercicioRepository, 'listBySessaoId'>;
  serieRegistradaRepository: Pick<SerieRegistradaRepository, 'listBySessaoExercicioIds'>;
}

export type EnvioDaSessaoPrescrita = 'nao-prescrita' | 'ja-enviada' | 'nao-finalizada' | 'sem-series' | 'enviada';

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

    const sessao = (await d.sessaoTreinoRepository.findById(sessaoId))?.toPrimitives();
    if (sessao?.status !== 'finalizada' || !sessao.dataHoraFim) return 'nao-finalizada';

    const exercicios = (await d.sessaoExercicioRepository.listBySessaoId(sessaoId)).map((e) => e.toPrimitives());
    const series = (await d.serieRegistradaRepository.listBySessaoExercicioIds(exercicios.map((e) => e.id))).map((s) => s.toPrimitives());

    const registros = registrosParaOPersonal(prescrita.ficha.exercicios, sessaoId, exercicios, series);
    // A API não aceita sessão concluída sem nenhuma série; a sessão do aluno fica no histórico dele de qualquer forma.
    if (registros.length === 0) return 'sem-series';
    // A hora é a do fim da sessão, não a de agora: o envio pode ser uma recuperação, dias depois.
    await d.prescricoes.concluir(sessaoId, registros, sessao.dataHoraFim);
    return 'enviada';
  }

  /**
   * Envia o resumo das sessões já finalizadas cujo envio não aconteceu na hora:
   * o app fechou no meio, ou a sessão foi finalizada com outra conta (ou sem
   * conta) no aparelho. Roda ao abrir o app e antes de iniciar uma ficha.
   */
  async recuperarEsquecidas(): Promise<number> {
    let enviadas = 0;
    for (const aberta of await this.dependencies.prescricoes.abertas()) {
      if ((await this.execute(aberta.id)) === 'enviada') enviadas += 1;
    }
    return enviadas;
  }
}
