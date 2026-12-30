import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';

import { ContaAtualController } from './conta-atual.controller';
import { PapeisService } from './papeis.service';

@Module({
  imports: [AuthModule],
  controllers: [ContaAtualController],
  providers: [PapeisService],
  exports: [PapeisService],
})
export class PapeisModule {}
