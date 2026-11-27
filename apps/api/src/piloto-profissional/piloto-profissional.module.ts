import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';

import { PilotoProfissionalController } from './piloto-profissional.controller';
import { PilotoProfissionalService } from './piloto-profissional.service';

@Module({
  imports: [AuthModule],
  controllers: [PilotoProfissionalController],
  providers: [PilotoProfissionalService],
  exports: [PilotoProfissionalService],
})
export class PilotoProfissionalModule {}
