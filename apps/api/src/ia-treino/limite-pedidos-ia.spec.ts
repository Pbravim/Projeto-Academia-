import { randomUUID } from 'node:crypto';

import type { ExecutionContext, INestApplication } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import * as request from 'supertest';

import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ThrottlePorContaGuard } from '../transferencias-binarias/limites-transferencia';
import { buildValidationPipe } from '../validation';

import { AvaliacaoTreinoIaController } from './avaliacao-treino-ia.controller';
import { AvaliacaoTreinoIaService } from './avaliacao-treino-ia.service';
import { GeracaoTreinoIaController } from './geracao-treino-ia.controller';
import { GeracaoTreinoIaService } from './geracao-treino-ia.service';
import { LIMITE_PEDIDOS_IA_POR_MINUTO, THROTTLE_PEDIDOS_IA } from './limite-pedidos-ia';

const vinculoId = randomUUID();
// Cada caso faz mais de dez pedidos HTTP em sequência: com a suíte inteira em paralelo, 5 s é pouco.
jest.setTimeout(30_000);

describe('limite de pedidos à IA por conta', () => {
  let app: INestApplication;
  const perguntas = { estado: 'perguntas', perguntas: ['Qual o objetivo?'] };
  const geracoes = { gerar: jest.fn().mockResolvedValue(perguntas), recentes: jest.fn().mockResolvedValue([]) };
  const avaliacoes = { avaliar: jest.fn().mockResolvedValue(perguntas), recentes: jest.fn().mockResolvedValue([]), decidir: jest.fn().mockResolvedValue({}) };

  beforeEach(async () => {
    jest.clearAllMocks();
    const modulo = await Test.createTestingModule({
      // As mesmas opções globais do AuthModule.
      imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 30 }])],
      controllers: [GeracaoTreinoIaController, AvaliacaoTreinoIaController],
      providers: [{ provide: GeracaoTreinoIaService, useValue: geracoes }, { provide: AvaliacaoTreinoIaService, useValue: avaliacoes }],
    }).overrideGuard(JwtAuthGuard).useValue({
      canActivate: (contexto: ExecutionContext) => {
        const pedido = contexto.switchToHttp().getRequest();
        pedido.user = { id: pedido.headers['x-conta'] };
        return true;
      },
    }).compile();
    app = modulo.createNestApplication({ logger: false });
    app.useGlobalPipes(buildValidationPipe());
    await app.init();
  });
  afterEach(() => app.close());

  const pedir = (conta: string, rota: string, corpo: object) => request(app.getHttpServer()).post(`/ia/treinos/${rota}`).set('x-conta', conta)
    .send({ id: randomUUID(), vinculoId, ...corpo });

  // Os specs dos controllers trocam o guard por um que sempre passa: é aqui que a remoção dele reprova.
  it.each([
    ['POST de geração', GeracaoTreinoIaController.prototype.gerar],
    ['POST de avaliação', AvaliacaoTreinoIaController.prototype.avaliar],
  ])('o %s tem o ThrottlePorContaGuard, com 10 pedidos por minuto', (_rota, metodo) => {
    expect(Reflect.getMetadata(GUARDS_METADATA, metodo)).toEqual([ThrottlePorContaGuard]);
    expect(LIMITE_PEDIDOS_IA_POR_MINUTO).toBe(10);
    expect(THROTTLE_PEDIDOS_IA).toEqual({ default: { limit: 10, ttl: 60_000 } });
  });

  it.each([
    ['geracoes', { tipo: 'ficha' }, geracoes.gerar],
    ['avaliacoes', {}, avaliacoes.avaliar],
  ])('%s: além do limite é 429 com Retry-After, sem chegar ao serviço; outra conta segue', async (rota, corpo, servico) => {
    for (let i = 0; i < LIMITE_PEDIDOS_IA_POR_MINUTO; i += 1) await pedir('a', rota, corpo).expect(200);
    const { headers } = await pedir('a', rota, corpo).expect(429);
    expect(Number(headers['retry-after'])).toBeGreaterThan(0);
    expect(servico).toHaveBeenCalledTimes(LIMITE_PEDIDOS_IA_POR_MINUTO);
    await pedir('b', rota, corpo).expect(200);
    // Reabrir um resultado já pago não chama a IA e não entra no limite.
    await request(app.getHttpServer()).get(`/ia/treinos/${rota}?vinculoId=${vinculoId}`).set('x-conta', 'a').expect(200);
  });

  it('decidir uma proposta não entra no limite', async () => {
    const decidir = () => request(app.getHttpServer()).post(`/ia/treinos/avaliacoes/${randomUUID()}/propostas/1/decisao`).set('x-conta', 'a').send({ decisao: 'rejeitar' });
    for (let i = 0; i <= LIMITE_PEDIDOS_IA_POR_MINUTO; i += 1) await decidir().expect(200);
  });
});
