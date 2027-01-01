import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { CadastroProfissionalModule } from '../cadastro-profissional/cadastro-profissional.module';
import { PapeisModule } from '../papeis/papeis.module';

import { PilotoProfissionalController } from './piloto-profissional.controller';
import { PilotoProfissionalService } from './piloto-profissional.service';

@Module({
  imports: [AuthModule, CadastroProfissionalModule, PapeisModule],
  controllers: [PilotoProfissionalController],
  providers: [PilotoProfissionalService],
  exports: [PilotoProfissionalService],
})
export class PilotoProfissionalModule {}
