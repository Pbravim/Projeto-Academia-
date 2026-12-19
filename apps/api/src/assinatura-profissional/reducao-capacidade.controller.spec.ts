import { randomUUID } from 'node:crypto';

import type { ConsultaReducaoCapacidade } from '@academia/contracts';
import { type CanActivate, type ExecutionContext, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';

import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { buildValidationPipe } from '../validation';

import { ReducaoCapacidadeController } from './reducao-capacidade.controller';
import { EscolhaVinculosAtivosException, ReducaoCapacidadeService } from './reducao-capacidade.service';

const consulta: ConsultaReducaoCapacidade = {
  limiteAlunosAtivos: 15, limiteFuturo: 10, reducaoEm: '2027-04-01T12:00:00.000Z', vinculosAtivos: 12, vinculosEmConsulta: 0, vinculos: [],
};

describe('ReducaoCapacidadeController', () => {
  let app: INestApplication;
  const service = { consultar: jest.fn(), escolher: jest.fn() };
  const sessao: CanActivate = {
    canActivate(contexto: ExecutionContext) {
      contexto.switchToHttp().getRequest().user = { id: 'personal-da-sessao' };
      return true;
    },
  };
  const escolha = '/assinatura-profissional/reducao/escolha';

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [ReducaoCapacidadeController],
      providers: [{ provide: ReducaoCapacidadeService, useValue: service }],
    }).overrideGuard(JwtAuthGuard).useValue(sessao).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(buildValidationPipe());
    await app.init();
  });

  beforeEach(() => jest.clearAllMocks());
  afterAll(() => app.close());

  it('consulta a redução da conta da sessão, sem cache', async () => {
    service.consultar.mockResolvedValue(consulta);
    await request(app.getHttpServer()).get('/assinatura-profissional/reducao?userId=outra-conta')
      .expect(200, consulta).expect('Cache-Control', 'no-store');
    expect(service.consultar).toHaveBeenCalledWith('personal-da-sessao');
  });

  it('grava a escolha da conta da sessão e devolve a consulta atualizada', async () => {
    service.escolher.mockResolvedValue(consulta);
    const vinculoIds = [randomUUID(), randomUUID()];
    await request(app.getHttpServer()).put(escolha).send({ vinculoIds }).expect(200, consulta).expect('Cache-Control', 'no-store');
    expect(service.escolher).toHaveBeenCalledWith('personal-da-sessao', vinculoIds);

    await request(app.getHttpServer()).put(escolha).send({ vinculoIds: [] }).expect(200);
    expect(service.escolher).toHaveBeenLastCalledWith('personal-da-sessao', []);
  });

  it.each([
    ['sem a lista', {}],
    ['lista que não é lista', { vinculoIds: 'abc' }],
    ['identificador que não é UUID', { vinculoIds: ['abc'] }],
    ['identificador repetido', { vinculoIds: Array.from({ length: 2 }, () => '6f1f8f0e-5d0c-4f5e-9a55-0d8f2b6b7c11') }],
  ])('recusa com 400 o corpo inválido: %s', async (_caso, corpo) => {
    await request(app.getHttpServer()).put(escolha).send(corpo).expect(400);
    expect(service.escolher).not.toHaveBeenCalled();
  });

  it('propaga a recusa tipada da escolha', async () => {
    service.escolher.mockRejectedValue(new EscolhaVinculosAtivosException('ESCOLHA_ACIMA_DO_LIMITE'));
    await request(app.getHttpServer()).put(escolha).send({ vinculoIds: [] }).expect(400)
      .expect(({ body }) => expect(body).toEqual({ statusCode: 400, code: 'ESCOLHA_ACIMA_DO_LIMITE', message: expect.any(String) }));
  });
});
