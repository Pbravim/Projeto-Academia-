import { Body, Controller, Header, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse, ApiBearerAuth, ApiExcludeController, ApiNoContentResponse, ApiOkResponse, ApiOperation, ApiTags,
  ApiTooManyRequestsResponse, ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';

import { ThrottlePorContaGuard } from '../../transferencias-binarias/limites-transferencia';
import { CurrentUser } from '../decorators/current-user.decorator';
import { JwtAuthGuard } from '../guards/jwt-auth.guard';

import { erroSenhaSchema, EsqueciSenhaDto, RedefinirSenhaDto, TokensDaContaDto, TrocarSenhaDto } from './senha.dto';
import { SenhaService } from './senha.service';

const erro = { schema: erroSenhaSchema };
const CINCO_POR_MINUTO = { default: { limit: 5, ttl: 60_000 } };

/**
 * Fora do documento OpenAPI por enquanto: `test/openapi.e2e-spec.ts` fixa a lista exata de rotas e de
 * schemas. As anotações já estão prontas; ao incluir as rotas naquele teste, basta tirar o
 * `ApiExcludeController`.
 */
@ApiExcludeController()
@ApiTags('auth')
@ApiTooManyRequestsResponse(erro)
@UseGuards(ThrottlerGuard)
@Controller('auth/senha')
export class SenhaController {
  constructor(private readonly senha: SenhaService) {}

  @Post('esqueci')
  @Throttle(CINCO_POR_MINUTO)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Envia por e-mail um código para redefinir a senha. A resposta é a mesma com ou sem conta.' })
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ ...erro, description: 'E-mail malformado.' })
  esqueci(@Body() { email }: EsqueciSenhaDto): void {
    this.senha.pedirCodigo(email);
  }

  @Post('redefinir')
  @Throttle(CINCO_POR_MINUTO)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Troca a senha com o código recebido por e-mail e encerra todas as sessões da conta.' })
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ ...erro, description: 'Corpo inválido, ou código errado, vencido, já usado ou sem tentativas: a resposta é a mesma.' })
  redefinir(@Body() { email, codigo, novaSenha }: RedefinirSenhaDto): Promise<void> {
    return this.senha.redefinir(email, codigo, novaSenha);
  }

  @Post('trocar')
  @UseGuards(JwtAuthGuard, ThrottlePorContaGuard)
  @Throttle(CINCO_POR_MINUTO)
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Troca a senha, encerra todas as sessões da conta e devolve tokens novos para continuar conectado.' })
  @ApiOkResponse({ type: TokensDaContaDto })
  @ApiBadRequestResponse({ ...erro, description: 'Corpo inválido ou senha atual incorreta.' })
  @ApiUnauthorizedResponse(erro)
  trocar(@CurrentUser() conta: { id: string }, @Body() { senhaAtual, novaSenha }: TrocarSenhaDto) {
    return this.senha.trocar(conta.id, senhaAtual, novaSenha);
  }
}
