import type { DashboardRepository } from '../../../domain/dashboard/repositories/DashboardRepository';
import { diaSemanaHoje } from '../../../domain/plano/entities/DiaSemana';
import type { DiasConectados, PlanoSemanal, PlanoSemanalRepository } from '../../../domain/plano/repositories/PlanoSemanalRepository';
import type { TreinoPrimitives } from '../../../domain/treinos/entities/Treino';

export type SugestaoFonte = 'plano' | 'rotacao';

export interface SugestaoTreino {
  treino: TreinoPrimitives;
  ultimaSessao: string | null;
  fonte: SugestaoFonte;
}

interface Deps {
  dashboardRepository: DashboardRepository;
  planoRepository?: PlanoSemanalRepository;
}

export class SugerirTreinoUseCase {
  constructor(private readonly deps: Deps) {}

  async execute(): Promise<SugestaoTreino | null> {
    if (this.deps.planoRepository) {
      const hoje = diaSemanaHoje();
      const conectados = await this.deps.planoRepository.getDiasConectados?.();
      if (conectados?.[hoje]) return null;
      const plano = await this.deps.planoRepository.getPlano();
      const treinoIdHoje = plano[hoje];
      if (treinoIdHoje) {
        const row = await this.deps.dashboardRepository.findTreinoComUltimaSessao(treinoIdHoje);
        if (row) {
          return {
            treino: { id: row.id, name: row.name, objetivo: row.objetivo, createdAt: row.createdAt, updatedAt: row.updatedAt },
            ultimaSessao: row.ultimaSessao,
            fonte: 'plano',
          };
        }
      } else if (await this.semanaMontada(plano, conectados)) {
        return null; // Nada para hoje: é dia de descanso.
      }
    }

    const row = await this.deps.dashboardRepository.findSugestaoRotacao();
    if (!row) return null;

    return {
      treino: { id: row.id, name: row.name, objetivo: row.objetivo, createdAt: row.createdAt, updatedAt: row.updatedAt },
      ultimaSessao: row.ultimaSessao,
      fonte: 'rotacao',
    };
  }

  /** Hoje está livre numa semana com ao menos um dia de treino. */
  async hojeEhDescanso(): Promise<boolean> {
    if (!this.deps.planoRepository) return false;
    const hoje = diaSemanaHoje();
    const conectados = await this.deps.planoRepository.getDiasConectados?.();
    const plano = await this.deps.planoRepository.getPlano();
    if (conectados?.[hoje] || plano[hoje]) return false;
    return this.semanaMontada(plano, conectados);
  }

  /** Arquivar ou apagar um treino não o tira da semana: só conta o dia cujo treino ainda dá para fazer. */
  private async semanaMontada(plano: PlanoSemanal, conectados: DiasConectados = {}): Promise<boolean> {
    if (Object.values(conectados).some(Boolean)) return true;
    for (const treinoId of new Set(Object.values(plano))) {
      if (treinoId && await this.deps.dashboardRepository.findTreinoComUltimaSessao(treinoId)) return true;
    }
    return false;
  }
}
