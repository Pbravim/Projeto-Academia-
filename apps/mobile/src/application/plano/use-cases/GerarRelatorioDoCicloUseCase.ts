import type { FotosDeProgresso } from '../../../domain/fotos/fotosDeProgresso';
import type { PerfilCorporal } from '../../../domain/medidas/gorduraCorporal';
import type { MedidaCorporalRepository } from '../../../domain/medidas/medidas';
import type { RegistroPesoRepository } from '../../../domain/peso/repositories/RegistroPesoRepository';
import { DIAS_SEMANA, type DiaSemana } from '../../../domain/plano/entities/DiaSemana';
import { type RelatorioDoCiclo, relatorioDoCiclo } from '../../../domain/plano/relatorioDoCiclo';
import type { PlanoRepository } from '../../../domain/plano/repositories/PlanoRepository';
import type { DiasConectados, PlanoSemanal } from '../../../domain/plano/repositories/PlanoSemanalRepository';
import type { TreinosDoCicloRepository } from '../../../domain/plano/repositories/TreinosDoCicloRepository';

/** Meia-noite local do primeiro dia do ciclo, em ISO; texto que não é data devolve a época (lê tudo). */
function inicioDoDia(data: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(data);
  return (m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(0)).toISOString();
}

export interface GerarRelatorioDoCicloDependencies {
  planoRepository: Pick<PlanoRepository, 'getAtivo' | 'getSemanaDoBloco'>;
  treinosDoCiclo: TreinosDoCicloRepository;
  /** Dias em que a semana em uso tem ficha do personal; contam como treino previsto. */
  diasConectados?: () => Promise<DiasConectados>;
  /** Dias em que um bloco fora de uso guarda ficha do personal (plano do personal). */
  diasComFichaDoBloco?: (blocoId: string) => Promise<DiaSemana[]>;
  registroPesoRepository: Pick<RegistroPesoRepository, 'list'>;
  medidaRepository: Pick<MedidaCorporalRepository, 'list'>;
  perfil: { ler(): Promise<PerfilCorporal | null> };
  fotos: Pick<FotosDeProgresso, 'listar'>;
  now: () => Date;
}

/**
 * Junta plano, sessões, peso, medidas e fotos e devolve o relatório do ciclo em uso.
 * `null` quando não há plano com data de início.
 */
export class GerarRelatorioDoCicloUseCase {
  constructor(private readonly deps: GerarRelatorioDoCicloDependencies) {}

  async execute(): Promise<RelatorioDoCiclo | null> {
    const plano = await this.deps.planoRepository.getAtivo();
    if (!plano?.dataInicio) return null;

    const semanas: Record<string, PlanoSemanal> = {};
    for (const bloco of plano.blocos) semanas[bloco.id] = { ...(await this.deps.planoRepository.getSemanaDoBloco(bloco.id)) };

    // Treino é o essencial do relatório; corpo e fotos são complemento e não o derrubam se falharem.
    const opcional = <T>(leitura: Promise<T>, vazio: T) => leitura.catch(() => vazio);
    const [treinos, conectados, pesos, medidas, perfil, fotos] = await Promise.all([
      // Desde o dia em que o aluno de fato começou, não só desde a data que conta as semanas.
      this.deps.treinosDoCiclo.desde(inicioDoDia(plano.trechosAnteriores?.[0]?.de ?? plano.dataInicio)),
      opcional(this.deps.diasConectados?.() ?? Promise.resolve<DiasConectados>({}), {}),
      opcional(this.deps.registroPesoRepository.list(), []),
      opcional(this.deps.medidaRepository.list(), []),
      opcional(this.deps.perfil.ler(), null),
      opcional(this.deps.fotos.listar(), []),
    ]);

    // Ficha do personal num dia vale como treino previsto. Fora de plano do personal ela só existe
    // na semana em uso; em plano do personal, cada bloco fora de uso guarda as suas.
    for (const bloco of plano.blocos) {
      if (bloco.id === plano.blocoAplicadoId || !this.deps.diasComFichaDoBloco) continue;
      for (const dia of await opcional(this.deps.diasComFichaDoBloco(bloco.id), [])) semanas[bloco.id][dia] ??= `conectado:${dia}`;
    }
    const emUso = plano.blocoAplicadoId ? semanas[plano.blocoAplicadoId] : undefined;
    if (emUso) {
      for (const dia of DIAS_SEMANA) {
        const conectado = conectados[dia];
        if (conectado && !conectado.aguardandoSubstituicao && !emUso[dia]) emUso[dia] = `conectado:${dia}`;
      }
    }

    return relatorioDoCiclo({
      plano,
      semanas,
      sessoes: treinos.sessoes,
      exercicios: treinos.exercicios,
      pesos: pesos.map((registro) => registro.toPrimitives()),
      medidas: medidas.map((medida) => medida.toPrimitives()),
      perfil,
      fotos,
      hoje: this.deps.now(),
    });
  }
}
