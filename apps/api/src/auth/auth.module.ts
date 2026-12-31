import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerModule } from '@nestjs/throttler';

import { UsersModule } from '../users/users.module';

import { SenhaController } from './senha/senha.controller';
import { SenhaMailer } from './senha/senha.mailer';
import { SenhaService } from './senha/senha.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';

@Module({
  imports: [
    JwtModule.register({}),
    UsersModule,
    // Storage/options for the ThrottlerGuard applied on AuthController and SenhaController (brute-force guard).
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 30 }]),
  ],
  providers: [AuthService, SenhaService, SenhaMailer],
  controllers: [AuthController, SenhaController],
  // Guards puros são instanciados no módulo CONSUMIDOR: exportar JwtModule e
  // UsersModule é o que permite `@UseGuards(JwtAuthGuard)` em sync/treinos/exercises.
  exports: [AuthService, JwtModule, UsersModule],
})
export class AuthModule {}
