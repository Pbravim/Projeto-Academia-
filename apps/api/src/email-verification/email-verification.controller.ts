import { Body, Controller, Get, Header, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiTags } from '@nestjs/swagger';
import { IsString, Length, Matches } from 'class-validator';

import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

import { EmailVerificationService } from './email-verification.service';

class ConfirmEmailVerificationDto {
  @ApiProperty({ minLength: 24, maxLength: 24, writeOnly: true })
  @IsString()
  @Length(24, 24)
  @Matches(/^[a-f0-9]{24}$/i)
  code!: string;
}

@ApiTags('email-verification')
@ApiBearerAuth()
@Controller('account/email-verification')
@UseGuards(JwtAuthGuard)
export class EmailVerificationController {
  constructor(private readonly service: EmailVerificationService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  status(@CurrentUser() user: { id: string }) {
    return this.service.getStatus(user.id);
  }

  @Post('request')
  @HttpCode(HttpStatus.OK)
  request(@CurrentUser() user: { id: string }) {
    return this.service.request(user.id);
  }

  @Post('confirm')
  @HttpCode(HttpStatus.OK)
  confirm(@CurrentUser() user: { id: string }, @Body() body: ConfirmEmailVerificationDto) {
    return this.service.confirm(user.id, body.code);
  }
}
