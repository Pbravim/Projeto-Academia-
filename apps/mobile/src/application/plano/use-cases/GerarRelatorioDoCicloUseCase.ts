import type { DashboardRepository } from '../../../domain/dashboard/repositories/DashboardRepository';
import type { FotosDeProgresso } from '../../../domain/fotos/fotosDeProgresso';
import type { PerfilCorporal } from '../../../domain/medidas/gorduraCorporal';
import type { MedidaCorporalRepository } from '../../../domain/medidas/medidas';
import type { RegistroPesoRepository } from '../../../domain/peso/repositories/RegistroPesoRepository';
import { type RelatorioDoCiclo, relatorioDoCiclo } from '../../../domain/plano/relatorioDoCiclo';
import type { PlanoRepository } from '../../../domain/plano/repositories/PlanoRepository';
import type { PlanoSemanal } from '../../../domain/plano/repositories/PlanoSemanalRepository';

export interface GerarRelatorioDoCicloDependencies {
  planoRepository: Pick<PlanoRepository, 'getAtivo' | 'getSemanaDoBloco'>;
  dashboardRepository: Pick<DashboardRepository, 'getEvolucaoExercicios'>;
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
    for (const bloco of plano.blocos) semanas[bloco.id] = await this.deps.planoRepository.getSemanaDoBloco(bloco.id);

    // Treino é o essencial do relatório; corpo e fotos são complemento e não o derrubam se falharem.
    const opcional = <T>(leitura: Promise<T>, vazio: T) => leitura.catch(() => vazio);
    const [exercicios, pesos, medidas, perfil, fotos] = await Promise.all([
      this.deps.dashboardRepository.getEvolucaoExercicios(null),
      opcional(this.deps.registroPesoRepository.list(), []),
      opcional(this.deps.medidaRepository.list(), []),
      opcional(this.deps.perfil.ler(), null),
      opcional(this.deps.fotos.listar(), []),
    ]);

    return relatorioDoCiclo({
      plano,
      semanas,
      exercicios,
      pesos: pesos.map((registro) => registro.toPrimitives()),
      medidas: medidas.map((medida) => medida.toPrimitives()),
      perfil,
      fotos,
      hoje: this.deps.now(),
    });
  }
}
