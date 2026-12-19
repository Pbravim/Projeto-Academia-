import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';

import { ReducaoCapacidadeService } from './reducao-capacidade.service';

const INTERVALO_MS = 60_000;

/** Varredura periódica: reativa os vínculos em consulta por redução quando o limite sobe sem evento. */
@Injectable()
export class ReducaoCapacidadeWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ReducaoCapacidadeWorker.name);
  private timer: NodeJS.Timeout | undefined;
  private executando = false;

  constructor(private readonly reducao: ReducaoCapacidadeService) {}

  onModuleInit(): void {
    void this.executar();
    this.timer = setInterval(() => { void this.executar(); }, INTERVALO_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async executar(): Promise<void> {
    if (this.executando) return;
    this.executando = true;
    try { await this.reducao.reativarPendentes(); }
    catch (erro) { this.logger.error('Falha na varredura de reativação dos vínculos em consulta; a próxima execução tentará novamente.', erro); }
    finally { this.executando = false; }
  }
}
