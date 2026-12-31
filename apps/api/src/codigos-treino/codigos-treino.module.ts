import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';

import { CodigosTreinoController } from './codigos-treino.controller';
import { CodigosTreinoService } from './codigos-treino.service';

@Module({
  imports: [AuthModule],
  providers: [CodigosTreinoService],
  controllers: [CodigosTreinoController],
})
export class CodigosTreinoModule {}
