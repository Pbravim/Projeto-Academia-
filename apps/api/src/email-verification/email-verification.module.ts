import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';

import { EmailVerificationController } from './email-verification.controller';
import { EmailVerificationMailer } from './email-verification.mailer';
import { EmailVerificationService } from './email-verification.service';

@Module({
  imports: [AuthModule],
  providers: [EmailVerificationService, EmailVerificationMailer],
  controllers: [EmailVerificationController],
  exports: [EmailVerificationService],
})
export class EmailVerificationModule {}
