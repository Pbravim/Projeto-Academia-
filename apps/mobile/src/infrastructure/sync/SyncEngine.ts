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
  SyncChanges,
  SyncRequest,
  SyncResponse,
  TreinoExercicioSyncRow,
  TreinoSyncRow,
} from '@academia/contracts';

import { falhaDeRede } from '../../shared/utils/falhaDeRede';

import { confirmarEnviadas, type LinhaDoSync, type TabelaDoSync } from './confirmarEnviadas';
import { dividirEmLotes } from './lotesDoPush';
import { trocarExerciciosUnificados } from './trocarExerciciosUnificados';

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

interface ExerciseSyncRepo extends SyncableRepo<ExerciseSyncRow> {
  /** Guarda o lugar de exercício que um treino recebido usa e este aparelho não conhece. */
  criarProvisoriosSeFaltarem?(ids: string[]): Promise<void>;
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

/** Transitório = rede fora ou erro 5xx do servidor. */
function isTransient(err: unknown): boolean {
  if (falhaDeRede(err)) return true;
  const status = (err as { status?: number }).status;
  return typeof status === 'number' && status >= 500;
}

function temPlano(changes: SyncChanges): boolean {
  return (changes.planos?.length ?? 0) > 0 || (changes.planoBlocos?.length ?? 0) > 0;
}

export class SyncEngine {
  private readonly treinoListeners = new Set<() => void>();

  constructor(
    private readonly client: SyncClient,
    private readonly storage: StorageAdapter,
    private readonly exerciseRepo: ExerciseSyncRepo,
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

  /** `sem-rede`: esgotou as tentativas sem chegar ao servidor; o que falta segue pendente, e quem chamou não pode dar o envio como feito. */
  async run(): Promise<'sincronizado' | 'sem-rede'> {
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

    const medidasCorporais = this.medidaRepo ? await this.medidaRepo.getDirty() : [];

    const lotes = dividirEmLotes({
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
      ...(plano ?? {}),
      medidasCorporais,
    });

    // Cada lote só é dado como enviado quando a resposta dele é aplicada, e o cursor avança junto.
    // Se um falha, os anteriores ficam confirmados e o resto segue pendente para o próximo sync.
    let mudouTreinos = false;
    try {
      for (const lote of lotes) {
        const resposta = await this.enviarLote(since, lote).catch((err: unknown) => {
          // Esgotadas as tentativas com backoff: offline não é erro
          // (o auto-sync do foreground tenta de novo depois).
          if (falhaDeRede(err)) return null;
          throw err;
        });
        if (!resposta) return 'sem-rede';
        const { serverChanges, newCursor } = resposta;
        await this.aplicar(serverChanges, lote);
        await this.storage.setItem(SYNC_CURSOR_KEY, newCursor);
        if (account) await this.storage.setItem(SYNC_ACCOUNT_KEY, account);
        since = newCursor;
        mudouTreinos ||= serverChanges.treinos.length > 0 || serverChanges.treinoExercicios.length > 0
          || (this.planoRepo !== undefined && temPlano(serverChanges));
      }
      return 'sincronizado';
    } finally {
      if (mudouTreinos) this.treinoListeners.forEach((listener) => listener());
    }
  }

  /**
   * Recusado (400) com um campo novo junto: tenta sem as medidas, depois sem o plano e por fim sem os
   * dois (servidor anterior a eles recusa campo desconhecido). O resto do backup segue, e o que ficou
   * de fora continua pendente para quando o servidor passar a aceitá-lo.
   */
  private async enviarLote(since: string | null, lote: SyncChanges): Promise<SyncResponse> {
    const { planos, planoBlocos, medidasCorporais, ...semCamposNovos } = lote;
    const comPlano = temPlano(lote);
    const comMedidas = (medidasCorporais?.length ?? 0) > 0;
    const tentativas: [boolean, boolean][] = [[comPlano, comMedidas]];
    if (comMedidas) tentativas.push([comPlano, false]);
    if (comPlano && comMedidas) tentativas.push([false, true]);
    if (comPlano) tentativas.push([false, false]);
    for (let i = 0; ; i += 1) {
      const [enviaPlano, enviaMedidas] = tentativas[i];
      try {
        return await this.syncWithRetry({
          since,
          changes: {
            ...semCamposNovos,
            ...(enviaPlano ? { planos, planoBlocos } : {}),
            ...(enviaMedidas ? { medidasCorporais } : {}),
          },
        });
      } catch (err: unknown) {
        if (i === tentativas.length - 1 || (err as { status?: number }).status !== 400) throw err;
      }
    }
  }

  /** O que está por enviar agora numa tabela, já com o que foi editado durante o envio. */
  private async pendentesDe(tabela: TabelaDoSync): Promise<LinhaDoSync[]> {
    if (tabela === 'planos' || tabela === 'planoBlocos') return (await this.planoRepo?.getDirty())?.[tabela] ?? [];
    const repos: Record<Exclude<TabelaDoSync, 'planos' | 'planoBlocos'>, { getDirty(): Promise<LinhaDoSync[]> } | undefined> = {
      exercises: this.exerciseRepo,
      treinos: this.treinoRepo,
      treinoExercicios: this.treinoExercicioRepo,
      sessaoTreinos: this.sessaoTreinoRepo,
      sessaoExercicios: this.sessaoExercicioRepo,
      seriesRegistradas: this.serieRepo,
      serieSegmentos: this.serieSegmentoRepo,
      registrosPeso: this.pesoRepo,
      exerciseAlternatives: this.exerciseAlternativeRepo,
      medidasCorporais: this.medidaRepo,
    };
    return (await repos[tabela]?.getDirty()) ?? [];
  }

  /** Grava a resposta de um lote; `enviado` é o que foi nele. */
  private async aplicar(recebido: SyncChanges, enviado: SyncChanges): Promise<void> {
    const applyIfAny = <T>(rows: T[], repo: { applyServerRows(r: T[]): Promise<void> }) =>
      rows.length > 0 ? repo.applyServerRows(rows) : Promise.resolve();

    // Transação única: sem ela cada linha do servidor vira um auto-commit
    // próprio e uma falha no meio deixa o banco em estado parcial.
    // Ordem parent-first OBRIGATÓRIA (foreign_keys=ON): no primeiro sync de um
    // device novo, o filho chega no mesmo pull que o pai — aplicar em paralelo
    // (Promise.all) violava a FK e o restore nunca completava.
    const applyAll = async () => {
      const serverChanges = await confirmarEnviadas(trocarExerciciosUnificados(recebido), enviado, (tabela) => this.pendentesDe(tabela));
      await applyIfAny(serverChanges.exercises, this.exerciseRepo);
      // Depois de exercises (FK para exercises com ON DELETE CASCADE):
      await applyIfAny(serverChanges.exerciseAlternatives ?? [], this.exerciseAlternativeRepo);
      if (serverChanges.treinos.length > 0) {
        await this.treinoRepo.applyServerRows(serverChanges.treinos, enviado.treinos);
      }
      if (serverChanges.treinoExercicios.length > 0) {
        await this.exerciseRepo.criarProvisoriosSeFaltarem?.(serverChanges.treinoExercicios.map((t) => t.exercicioId));
        await this.treinoExercicioRepo.applyServerRows(serverChanges.treinoExercicios);
      }
      await applyIfAny(serverChanges.sessaoTreinos, this.sessaoTreinoRepo);
      await applyIfAny(serverChanges.sessaoExercicios, this.sessaoExercicioRepo);
      await applyIfAny(serverChanges.seriesRegistradas, this.serieRepo);
      // Imediatamente após seriesRegistradas (FK): o degrau não pode chegar antes da mãe.
      await applyIfAny(serverChanges.serieSegmentos ?? [], this.serieSegmentoRepo);
      await applyIfAny(serverChanges.registrosPeso, this.pesoRepo);
      // `?? []`: servidor anterior às medidas corporais.
      if (this.medidaRepo) await applyIfAny(serverChanges.medidasCorporais ?? [], this.medidaRepo);
      // Depois dos treinos: a semana do bloco aponta para eles. `?? []`: servidor anterior ao plano em blocos.
      if (this.planoRepo && temPlano(serverChanges)) {
        await this.planoRepo.applyServerRows(serverChanges.planos ?? [], serverChanges.planoBlocos ?? []);
      }
    };

    if (this.database) {
      await this.database.withTransaction(applyAll);
    } else {
      await applyAll();
    }
  }
}
