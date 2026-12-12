import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';

import { CadastroProfissionalController } from './cadastro-profissional.controller';
import { CadastroProfissionalService } from './cadastro-profissional.service';

@Module({
  imports: [AuthModule],
  controllers: [CadastroProfissionalController],
  providers: [CadastroProfissionalService],
  exports: [CadastroProfissionalService],
})
export class CadastroProfissionalModule {}
