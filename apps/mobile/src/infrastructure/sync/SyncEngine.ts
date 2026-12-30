import type {
  ExerciseAlternativeSyncRow,
  ExerciseSyncRow,
  MedidaCorporalSyncRow,
  PlanoBlocoSyncRow,
  PlanoSyncRow,
  RegistroPesoSyncRow,
  SerieRegistradaSyncRow,
  SerieSegmentoSyncRow,
  SessaoExercicioSyncRow,
  SessaoTreinoSyncRow,
  SyncRequest,
  SyncResponse,
  TreinoExercicioSyncRow,
  TreinoSyncRow,
} from '@academia/contracts';

export const SYNC_CURSOR_KEY = '@sync/cursor';
export const SYNC_ACCOUNT_KEY = '@sync/account';

interface SyncClient {
  sync(req: SyncRequest): Promise<SyncResponse>;
}

interface StorageAdapter {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

interface SyncableRepo<T> {
  getDirty(): Promise<T[]>;
  applyServerRows(rows: T[]): Promise<void>;
}

interface TreinoSyncRepo extends SyncableRepo<TreinoSyncRow> {
  applyServerRows(rows: TreinoSyncRow[], enviados?: TreinoSyncRow[]): Promise<void>;
}

/** Plano em blocos: plano e blocos saem e chegam juntos (o bloco depende do plano). */
interface PlanoSyncRepo {
  getDirty(): Promise<{ planos: PlanoSyncRow[]; planoBlocos: PlanoBlocoSyncRow[] }>;
  applyServerRows(planos: PlanoSyncRow[], planoBlocos: PlanoBlocoSyncRow[]): Promise<void>;
}

interface TransactionRunner {
  withTransaction<T>(fn: () => Promise<T>): Promise<T>;
}

interface RetryPolicy {
  attempts: number;
  baseDelayMs: number;
}

const DEFAULT_RETRY: RetryPolicy = { attempts: 3, baseDelayMs: 1000 };

/** Transitório = rede fora (fetch lança TypeError) ou erro 5xx do servidor. */
function isTransient(err: unknown): boolean {
  if (err instanceof TypeError) return true;
  const status = (err as { status?: number }).status;
  return typeof status === 'number' && status >= 500;
}

export class SyncEngine {
  private readonly treinoListeners = new Set<() => void>();

  constructor(
    private readonly client: SyncClient,
    private readonly storage: StorageAdapter,
    private readonly exerciseRepo: SyncableRepo<ExerciseSyncRow>,
    private readonly treinoRepo: TreinoSyncRepo,
    private readonly treinoExercicioRepo: SyncableRepo<TreinoExercicioSyncRow>,
    private readonly sessaoTreinoRepo: SyncableRepo<SessaoTreinoSyncRow>,
    private readonly sessaoExercicioRepo: SyncableRepo<SessaoExercicioSyncRow>,
    private readonly serieRepo: SyncableRepo<SerieRegistradaSyncRow>,
    private readonly serieSegmentoRepo: SyncableRepo<SerieSegmentoSyncRow>,
    private readonly pesoRepo: SyncableRepo<RegistroPesoSyncRow>,
    private readonly exerciseAlternativeRepo: SyncableRepo<ExerciseAlternativeSyncRow>,
    private readonly database?: TransactionRunner,
    private readonly retry: RetryPolicy = DEFAULT_RETRY,
    /**
     * Guarda de troca de conta: `current` devolve o e-mail autenticado no
     * momento do sync; `onSwitch` é invocado quando a conta mudou desde o
     * último sync (o composition root limpa os flags dirty herdados, para os
     * dados da conta anterior nunca serem pushados para a conta nova).
     */
    private readonly account?: {
      current: () => string | null;
      onSwitch: () => Promise<void>;
    },
    /** Ausente = aparelho sem plano em blocos no sync (o pedido sai sem esses campos). */
    private readonly planoRepo?: PlanoSyncRepo,
    /** Ausente = aparelho sem medidas corporais no sync (o pedido sai sem o campo). */
    private readonly medidaRepo?: SyncableRepo<MedidaCorporalSyncRow>,
  ) {}

  subscribeTreinos(listener: () => void): () => void {
    this.treinoListeners.add(listener);
    return () => { this.treinoListeners.delete(listener); };
  }

  private async syncWithRetry(request: SyncRequest): Promise<SyncResponse> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.client.sync(request);
      } catch (err) {
        if (!isTransient(err) || attempt >= this.retry.attempts - 1) throw err;
        await new Promise((resolve) => setTimeout(resolve, this.retry.baseDelayMs * 2 ** attempt));
      }
    }
  }

  async run(): Promise<void> {
    // Settings usam '' como "ausente" (convenção do SettingsTokenStore).
    let since = (await this.storage.getItem(SYNC_CURSOR_KEY)) || null;

    const account = this.account?.current() ?? null;
    const lastAccount = (await this.storage.getItem(SYNC_ACCOUNT_KEY)) || null;
    if (this.account && account && lastAccount && account !== lastAccount) {
      // Conta trocou: o cursor antigo esconderia o histórico da conta nova, e
      // os dirty herdados vazariam os dados da conta anterior para ela.
      await this.account.onSwitch();
      since = null;
    }

    const [
      exercises,
      treinos,
      treinoExercicios,
      sessaoTreinos,
      sessaoExercicios,
      seriesRegistradas,
      serieSegmentos,
      registrosPeso,
      exerciseAlternatives,
    ] = await Promise.all([
      this.exerciseRepo.getDirty(),
      this.treinoRepo.getDirty(),
      this.treinoExercicioRepo.getDirty(),
      this.sessaoTreinoRepo.getDirty(),
      this.sessaoExercicioRepo.getDirty(),
      this.serieRepo.getDirty(),
      this.serieSegmentoRepo.getDirty(),
      this.pesoRepo.getDirty(),
      this.exerciseAlternativeRepo.getDirty(),
    ]);
    const plano = this.planoRepo ? await this.planoRepo.getDirty() : null;

    // Os campos do plano só vão quando há o que enviar: servidor anterior ao plano
    // em blocos recusa campo desconhecido (400) e derrubaria o sync inteiro.
    const temPlano = plano != null && (plano.planos.length > 0 || plano.planoBlocos.length > 0);
    // O mesmo vale para as medidas corporais, mais novas que o plano.
    const medidasCorporais = this.medidaRepo ? await this.medidaRepo.getDirty() : [];
    const temMedidas = medidasCorporais.length > 0;
    const enviar = (comPlano: boolean, comMedidas: boolean) => this.syncWithRetry({
      since,
      changes: {
        exercises,
        treinos,
        treinoExercicios,
        sessaoTreinos,
        sessaoExercicios,
        seriesRegistradas,
        serieSegmentos,
        registrosPeso,
        userSettings: [],
        exerciseAlternatives,
        ...(comPlano && plano ? plano : {}),
        ...(comMedidas ? { medidasCorporais } : {}),
      },
    });

    let response: SyncResponse;
    try {
      // Recusado (400) com um campo novo junto: tenta sem as medidas, depois sem
      // o plano e por fim sem os dois. O resto do backup segue, e o que ficou de
      // fora continua pendente para quando o servidor passar a aceitá-lo.
      const tentativas: [boolean, boolean][] = [[temPlano, temMedidas]];
      if (temMedidas) tentativas.push([temPlano, false]);
      if (temPlano && temMedidas) tentativas.push([false, true]);
      if (temPlano) tentativas.push([false, false]);
      for (let i = 0; ; i += 1) {
        try {
          response = await enviar(...tentativas[i]);
          break;
        } catch (err: unknown) {
          if (i === tentativas.length - 1 || (err as { status?: number }).status !== 400) throw err;
        }
      }
    } catch (err: unknown) {
      // Esgotadas as tentativas com backoff: offline continua silencioso
      // (o auto-sync do foreground tenta de novo depois).
      if (err instanceof TypeError) return;
      throw err;
    }

    const { serverChanges, newCursor } = response;

    const planoMudou = (serverChanges.planos?.length ?? 0) > 0 || (serverChanges.planoBlocos?.length ?? 0) > 0;

    const applyIfAny = <T>(rows: T[], repo: { applyServerRows(r: T[]): Promise<void> }) =>
      rows.length > 0 ? repo.applyServerRows(rows) : Promise.resolve();

    // Transação única: sem ela cada linha do servidor vira um auto-commit
    // próprio e uma falha no meio deixa o banco em estado parcial.
    // Ordem parent-first OBRIGATÓRIA (foreign_keys=ON): no primeiro sync de um
    // device novo, o filho chega no mesmo pull que o pai — aplicar em paralelo
    // (Promise.all) violava a FK e o restore nunca completava.
    const applyAll = async () => {
      await applyIfAny(serverChanges.exercises, this.exerciseRepo);
      // Depois de exercises (FK para exercises com ON DELETE CASCADE):
      await applyIfAny(serverChanges.exerciseAlternatives ?? [], this.exerciseAlternativeRepo);
      if (serverChanges.treinos.length > 0) {
        await this.treinoRepo.applyServerRows(serverChanges.treinos, treinos);
      }
      await applyIfAny(serverChanges.treinoExercicios, this.treinoExercicioRepo);
      await applyIfAny(serverChanges.sessaoTreinos, this.sessaoTreinoRepo);
      await applyIfAny(serverChanges.sessaoExercicios, this.sessaoExercicioRepo);
      await applyIfAny(serverChanges.seriesRegistradas, this.serieRepo);
      // Imediatamente após seriesRegistradas (FK): o degrau não pode chegar antes da mãe.
      await applyIfAny(serverChanges.serieSegmentos ?? [], this.serieSegmentoRepo);
      await applyIfAny(serverChanges.registrosPeso, this.pesoRepo);
      // `?? []`: servidor anterior às medidas corporais.
      if (this.medidaRepo) await applyIfAny(serverChanges.medidasCorporais ?? [], this.medidaRepo);
      // Depois dos treinos: a semana do bloco aponta para eles. `?? []`: servidor anterior ao plano em blocos.
      if (this.planoRepo && planoMudou) {
        await this.planoRepo.applyServerRows(serverChanges.planos ?? [], serverChanges.planoBlocos ?? []);
      }
    };

    if (this.database) {
      await this.database.withTransaction(applyAll);
    } else {
      await applyAll();
    }

    await this.storage.setItem(SYNC_CURSOR_KEY, newCursor);
    if (account) await this.storage.setItem(SYNC_ACCOUNT_KEY, account);
    if (serverChanges.treinos.length > 0 || serverChanges.treinoExercicios.length > 0 || (this.planoRepo && planoMudou)) {
      this.treinoListeners.forEach((listener) => listener());
    }
  }
}
