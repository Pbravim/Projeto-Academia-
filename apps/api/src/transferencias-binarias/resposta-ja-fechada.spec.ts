import * as http from 'node:http';
import type { AddressInfo } from 'node:net';

import { type CanActivate, Controller, type ExecutionContext, Get, type INestApplication, Injectable, UseGuards, UseInterceptors } from '@nestjs/common';
import { Test } from '@nestjs/testing';

import { ANEXOS_SIMULTANEOS, SemaforoAnexos, SemaforoAnexosInterceptor } from './limites-transferencia';

const passos = { noGuard: 0, noServico: 0 };
let liberarServico: Promise<void> = Promise.resolve();

/** Como o `JwtAuthGuard` à espera do banco, só que até o cliente ter ido embora. */
@Injectable()
class GuardLento implements CanActivate {
  async canActivate(contexto: ExecutionContext) {
    const resposta = contexto.switchToHttp().getResponse<http.ServerResponse>();
    passos.noGuard += 1;
    await new Promise<void>((resolve) => { resposta.once('close', resolve); });
    return true;
  }
}

@Controller()
class ArquivoController {
  @Get('arquivo')
  @UseGuards(GuardLento)
  @UseInterceptors(SemaforoAnexosInterceptor)
  async abrir() {
    passos.noServico += 1;
    await liberarServico;
    return 'arquivo';
  }
}

const esperar = async (condicao: () => boolean) => {
  for (let i = 0; i < 200 && !condicao(); i++) await new Promise((resolve) => { setTimeout(resolve, 10); });
  expect(condicao()).toBe(true);
};

describe('cliente que cai antes de o semáforo ouvir a resposta', () => {
  let app: INestApplication;
  afterEach(() => app.close());

  it('não prende a vaga: ela sai quando o serviço termina, e só então', async () => {
    let terminar!: () => void;
    liberarServico = new Promise((resolve) => { terminar = resolve; });
    const modulo = await Test.createTestingModule({
      controllers: [ArquivoController], providers: [SemaforoAnexos, { provide: ANEXOS_SIMULTANEOS, useValue: 2 }],
    }).compile();
    app = modulo.createNestApplication({ logger: false });
    await app.listen(0, '127.0.0.1');
    const semaforo = app.get(SemaforoAnexos);
    const pedido = http.get({ host: '127.0.0.1', port: (app.getHttpServer().address() as AddressInfo).port, path: '/arquivo' });
    pedido.on('error', () => undefined);
    await esperar(() => passos.noGuard === 1);
    pedido.destroy();
    await esperar(() => passos.noServico === 1);
    expect(semaforo.ocupados).toBe(1);
    terminar();
    await esperar(() => semaforo.ocupados === 0);
  });
});
