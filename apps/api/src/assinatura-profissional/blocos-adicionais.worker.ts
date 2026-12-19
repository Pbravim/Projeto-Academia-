import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';

import { AssinaturaProfissionalService } from './assinatura-profissional.service';

const INTERVALO_MS = 60_000;

/** Varredura periódica: o bloco adicional que venceu sem evento do provedor deixa de somar vagas. */
@Injectable()
export class BlocosAdicionaisWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BlocosAdicionaisWorker.name);
  private timer: NodeJS.Timeout | undefined;
  private executando = false;

  constructor(private readonly assinatura: AssinaturaProfissionalService) {}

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
    try { await this.assinatura.reaplicarCapacidadesVencidas(); }
    catch (erro) { this.logger.error('Falha na varredura dos blocos adicionais; a próxima execução tentará novamente.', erro); }
    finally { this.executando = false; }
  }
}
