import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';

import { FilaConviteAcompanhamentoService } from './fila-convite-acompanhamento.service';

@Injectable()
export class FilaConviteAcompanhamentoWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(FilaConviteAcompanhamentoWorker.name);
  private timer: NodeJS.Timeout | undefined;
  private executando = false;

  constructor(private readonly fila: FilaConviteAcompanhamentoService) {}

  onModuleInit(): void {
    void this.executar();
    this.timer = setInterval(() => { void this.executar(); }, 60_000);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private async executar(): Promise<void> {
    if (this.executando) return;
    this.executando = true;
    try { await this.fila.reconciliarPendente(); }
    catch (erro) { this.logger.error('Falha na varredura da fila; a próxima execução tentará novamente.', erro); }
    finally { this.executando = false; }
  }
}
