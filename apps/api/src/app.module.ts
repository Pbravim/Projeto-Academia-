import { Module } from '@nestjs/common';

import { AssinaturaProfissionalModule } from './assinatura-profissional/assinatura-profissional.module';
import { AuthModule } from './auth/auth.module';
import { AvaliacoesModule } from './avaliacoes/avaliacoes.module';
import { CadastroProfissionalModule } from './cadastro-profissional/cadastro-profissional.module';
import { ChatAcompanhamentoModule } from './chat-acompanhamento/chat-acompanhamento.module';
import { CodigosTreinoModule } from './codigos-treino/codigos-treino.module';
import { ContaModule } from './conta/conta.module';
import { ConviteAcompanhamentoModule } from './convites-acompanhamento/convite-acompanhamento.module';
import { CotaProfissionalIaModule } from './cota-profissional-ia/cota-profissional-ia.module';
import { EmailVerificationModule } from './email-verification/email-verification.module';
import { ExercisesModule } from './exercises/exercises.module';
import { IaTreinoModule } from './ia-treino/ia-treino.module';
import { PapeisModule } from './papeis/papeis.module';
import { PecasDivulgacaoModule } from './pecas-divulgacao/pecas-divulgacao.module';
import { PilotoProfissionalModule } from './piloto-profissional/piloto-profissional.module';
import { PrescricoesModule } from './prescricoes/prescricoes.module';
import { PrismaModule } from './prisma/prisma.module';
import { SaudeController } from './saude/saude.controller';
import { SyncModule } from './sync/sync.module';
import { TreinosModule } from './treinos/treinos.module';
import { UsersModule } from './users/users.module';
import { VinculoAcompanhamentoModule } from './vinculos-acompanhamento/vinculo-acompanhamento.module';

@Module({
  imports: [
    PrismaModule,
    AuthModule,
    AssinaturaProfissionalModule,
    AvaliacoesModule,
    CodigosTreinoModule,
    CadastroProfissionalModule,
    ChatAcompanhamentoModule,
    ContaModule,
    ConviteAcompanhamentoModule,
    CotaProfissionalIaModule,
    EmailVerificationModule,
    IaTreinoModule,
    PecasDivulgacaoModule,
    PapeisModule,
    PilotoProfissionalModule,
    PrescricoesModule,
    UsersModule,
    ExercisesModule,
    TreinosModule,
    SyncModule,
    VinculoAcompanhamentoModule,
  ],
  controllers: [SaudeController],
})
export class AppModule {}
