export interface SessaoComVolume {
  id: string;
  dataHoraInicio: string;
  dataHoraFim: string | null;
  volumeTotal: number;
  melhorOrm: number;
  duracaoMin: number | null;
  arquivado: boolean;
}

export interface EvolucaoPorTreino {
  treinoId: string | null;
  treinoNome: string;
  /** As dez mais recentes, as que o gráfico mostra. */
  sessoes: SessaoComVolume[];
  /** As mais antigas que essas dez. */
  sessoesAnteriores?: SessaoComVolume[];
  sessoesArquivadas: SessaoComVolume[];
}

export interface RecordeItem {
  exercicioNome: string;
  melhorOrmKg: number;
}

export interface DiaAderencia {
  label: string;
  totalSessoes: number;
  isToday: boolean;
}

export interface DashboardStats {
  totalSessoes: number;
  sessoesUltimoMes: number;
  aderenciaSemanal: DiaAderencia[];  // 7 dias da semana atual
  aderenciaMensal: DiaAderencia[];   // dias do mês atual
  aderenciaAnual: DiaAderencia[];    // 12 meses do ano atual
  evolucaoPorTreino: EvolucaoPorTreino[];
  recordesPessoais: RecordeItem[];
}

export interface SerieEvolucao {
  cargaKg: number;
  repeticoes: number;
}

export interface SessaoExercicioEvolucao {
  sessaoId: string;
  dataHoraInicio: string;
  melhorOrm: number;
  series: SerieEvolucao[];
}

export interface ExercicioEvolucao {
  exercicioId: string;
  exercicioNome: string;
  groupMuscle: string;
  sessoes: SessaoExercicioEvolucao[];
}

export interface TreinoComUltimaSessao {
  id: string;
  name: string;
  objetivo: string | null;
  createdAt: string;
  updatedAt: string;
  ultimaSessao: string | null;
}

export interface DashboardRepository {
  getStats(): Promise<DashboardStats>;
  /** `treinoId` ausente ou nulo: exercícios de todas as sessões, de qualquer treino e das livres. */
  getEvolucaoExercicios(treinoId?: string | null): Promise<ExercicioEvolucao[]>;
  arquivarSessao(sessaoId: string): Promise<number>; // Returns rowsAffected
  desarquivarSessao(sessaoId: string): Promise<number>; // Returns rowsAffected
  deletarSessao(sessaoId: string): Promise<void>;
  findSugestaoRotacao(): Promise<TreinoComUltimaSessao | null>;
  findTreinoComUltimaSessao(treinoId: string): Promise<TreinoComUltimaSessao | null>;
}
