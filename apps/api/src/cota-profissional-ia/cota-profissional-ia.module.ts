import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';

import { CotaProfissionalIaController } from './cota-profissional-ia.controller';
import { CotaProfissionalIaService } from './cota-profissional-ia.service';

/** Importe este módulo onde uma operação de IA do personal for executada (#135, #136). */
@Module({
  imports: [AuthModule],
  controllers: [CotaProfissionalIaController],
  providers: [CotaProfissionalIaService],
  exports: [CotaProfissionalIaService],
})
export class CotaProfissionalIaModule {}
