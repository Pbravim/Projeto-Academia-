export interface SyncRow {
  id: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface ExerciseSyncRow extends SyncRow {
  name: string;
  normalizedName: string;
  groupMuscle: string;
  category: string;
  equipment: string | null;
  loadUnit: string;
  isCustom: boolean;
  mediaOnline: string | null;
  mediaLocal: string | null;
  musculoAlvo: string | null;
  // Biomechanical fields (mobile v17/v20). Carried as raw column values to match the
  // mobile SQLite storage: JSON-encoded arrays (stabilizers, nameVariations) and plain
  // TEXT for the rest. The wire treats them as opaque strings — no parsing in the sync path.
  movementPattern: string | null;
  stabilizers: string | null;
  executionType: string | null;
  nameVariations: string | null;
  primaryEquipment: string | null;
  secondaryEquipment: string | null;
  catalogVersion: number;
  trackingType: string | null;
  createdAt: string;
}

export interface TreinoSyncRow extends SyncRow {
  name: string;
  objetivo: string | null;
  createdAt: string;
  arquivado?: boolean;
  arquivamentoVersao?: number;
  arquivamentoOrigem?: string;
  arquivamentoNumero?: number;
}

export interface TreinoExercicioSyncRow extends SyncRow {
  treinoId: string;
  exercicioId: string;
  ordem: number;
  seriesRecomendadas: number | null;
  execucoesRecomendadas: number | null;
  /** Teto da faixa de repetições; `execucoesRecomendadas` é o piso. Ausente = sem faixa. */
  execucoesMaximas?: number | null;
  /** Esforço alvo: repetições na reserva (0 a 5). */
  rirAlvo?: number | null;
  cargaPadrao: number | null;
  tempoDescansoSegundos: number | null;
  metodo: string;
  grupoId: string | null;
  duracaoRecomendadaSegundos: number | null;
  distanciaRecomendadaMetros: number | null;
  intensidadeRecomendada: number | null;
}

export interface SessaoTreinoSyncRow extends SyncRow {
  treinoId: string | null;
  treinoNomeSnapshot: string;
  dataHoraInicio: string;
  dataHoraFim: string | null;
  status: string;
  arquivado: boolean;
  createdAt: string;
}

export interface SessaoExercicioSyncRow extends SyncRow {
  sessaoTreinoId: string;
  exercicioId: string;
  ordem: number;
  nomeSnapshot: string;
  grupoMuscularSnapshot: string;
  categoriaSnapshot: string;
  equipamentoSnapshot: string | null;
  musculoAlvoSnapshot: string | null;
  nomeOriginalSnapshot: string | null;
  movementPatternSnapshot: string | null;
  realizado: boolean;
  seriesRecomendadas: number | null;
  execucoesRecomendadas: number | null;
  /** Teto da faixa de repetições; `execucoesRecomendadas` é o piso. Ausente = sem faixa. */
  execucoesMaximas?: number | null;
  /** Esforço alvo: repetições na reserva (0 a 5). */
  rirAlvo?: number | null;
  cargaPadrao: number | null;
  tempoDescansoSegundos: number | null;
  metodo: string;
  grupoId: string | null;
  substituidoPorExercicioId: string | null;
  substituicaoMotivo: string | null;
  trackingTypeSnapshot: string | null;
  duracaoRecomendadaSegundos: number | null;
  distanciaRecomendadaMetros: number | null;
  intensidadeRecomendada: number | null;
  createdAt: string;
}

export interface SerieRegistradaSyncRow extends SyncRow {
  sessaoExercicioId: string;
  tipoSerie: string;
  ordem: number;
  cargaKg: number | null;
  repeticoes: number | null;
  duracaoSegundos: number | null;
  distanciaMetros: number | null;
  intensidade: number | null;
  observacao: string | null;
  createdAt: string;
}

export interface SerieSegmentoSyncRow extends SyncRow {
  serieId: string;
  ordem: number;
  cargaKg: number | null;
  repeticoes: number | null;
  descansoSegundos: number | null;
  createdAt: string;
}

export interface RegistroPesoSyncRow extends SyncRow {
  pesoKg: number;
  dataRegistro: string;
  observacao: string | null;
  createdAt: string;
}

/** Uma medição do aluno: as circunferências e dobras que ele preencheu num dia. */
export interface MedidaCorporalSyncRow extends SyncRow {
  dataRegistro: string;
  /**
   * Só as medidas preenchidas: `circ.<local>` em centímetros ou `dobra.<local>`
   * em milímetros (lados com `_d` / `_e`). De 1 a 60 chaves, valores entre 0 e 500.
   */
  valores: Record<string, number>;
  observacao: string | null;
  createdAt: string;
}

export interface UserSettingSyncRow {
  key: string;
  value: string;
  updatedAt: string | null;
  deletedAt: string | null;
}

/** Vínculo manual de alternativa entre exercícios (PK composta, sem id próprio). */
export interface ExerciseAlternativeSyncRow {
  exercicioId: string;
  alternativaId: string;
  updatedAt: string | null;
  deletedAt: string | null;
}

/** Treino de cada dia da semana de um bloco (`null` = descanso). */
export interface PlanoSemanaSync {
  seg: string | null;
  ter: string | null;
  qua: string | null;
  qui: string | null;
  sex: string | null;
  sab: string | null;
  dom: string | null;
}

/** Um bloco como era num trecho já vivido do ciclo, com os dias da semana que tinham treino previsto. */
export interface BlocoDoTrecho {
  nome: string;
  objetivo: string;
  /** `null` = sem fim. */
  semanas: number | null;
  /** `null` = não se sabe: o aparelho que guardou o trecho não tinha as fichas de cada dia. */
  dias: string[] | null;
}

/**
 * Um trecho do ciclo anterior a uma mudança de posição do aluno no plano (issue #254). Datas
 * `AAAA-MM-DD`. O `de` do primeiro trecho é o dia em que o aluno de fato começou.
 */
export interface TrechoDoHistorico {
  /** Primeiro dia vivido neste trecho. */
  de: string;
  /** Último dia vivido; a véspera de `de` quando a mudança veio antes de qualquer dia. */
  ate: string;
  /** Data de início que o plano usava para contar as semanas neste trecho. */
  inicio: string;
  blocos: BlocoDoTrecho[];
}

/** Plano de treino em blocos. O id é único por usuário, não global. */
export interface PlanoSyncRow {
  id: string;
  updatedAt: string;
  deletedAt: string | null;
  nome: string;
  /** Data local (AAAA-MM-DD) em que o ciclo começa; `null` em plano sem calendário. */
  dataInicio: string | null;
  ativo: boolean;
  createdAt: string;
  /**
   * Trechos já vividos, do mais antigo ao mais novo. Ausente = o cliente nada tem a dizer (o
   * servidor mantém o que guarda); lista vazia = o aluno recomeçou a contagem.
   */
  historicoDoInicio?: TrechoDoHistorico[];
}

/** Bloco de um plano, com a sua semana modelo. O id é único por usuário, não global. */
export interface PlanoBlocoSyncRow {
  id: string;
  updatedAt: string;
  deletedAt: string | null;
  planoId: string;
  ordem: number;
  nome: string;
  objetivo: string;
  /** Duração em semanas; `null` = sem fim. */
  semanas: number | null;
  regra: string;
  regraParams: string | null;
  semana: PlanoSemanaSync;
}

export interface SyncChanges {
  exercises: ExerciseSyncRow[];
  treinos: TreinoSyncRow[];
  treinoExercicios: TreinoExercicioSyncRow[];
  sessaoTreinos: SessaoTreinoSyncRow[];
  sessaoExercicios: SessaoExercicioSyncRow[];
  seriesRegistradas: SerieRegistradaSyncRow[];
  serieSegmentos: SerieSegmentoSyncRow[];
  registrosPeso: RegistroPesoSyncRow[];
  userSettings: UserSettingSyncRow[];
  exerciseAlternatives: ExerciseAlternativeSyncRow[];
  /** Opcional: clientes e servidores anteriores ao plano em blocos não enviam. */
  planos?: PlanoSyncRow[];
  /** Opcional: clientes e servidores anteriores ao plano em blocos não enviam. */
  planoBlocos?: PlanoBlocoSyncRow[];
  /** Opcional: clientes e servidores anteriores às medidas corporais não enviam. */
  medidasCorporais?: MedidaCorporalSyncRow[];
}

export interface SyncRequest {
  since: string | null;
  changes: SyncChanges;
}

export interface SyncResponse {
  serverChanges: SyncChanges;
  newCursor: string;
}
