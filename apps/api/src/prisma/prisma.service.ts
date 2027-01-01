import { Injectable, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnApplicationShutdown {
  async onModuleInit() {
    await this.$connect();
  }

  /** Só depois de o servidor HTTP fechar (`onModuleDestroy` viria antes e cortaria pedidos em curso). */
  async onApplicationShutdown() {
    await this.$disconnect();
  }
}
