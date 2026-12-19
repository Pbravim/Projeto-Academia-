import type { ConsultaCotaProfissionalIa } from '@academia/contracts';
import type { CanActivate, ExecutionContext, INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';

import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

import { CotaProfissionalIaController } from './cota-profissional-ia.controller';
import { CotaProfissionalIaService } from './cota-profissional-ia.service';

const consulta: ConsultaCotaProfissionalIa = {
  recusa: null, creditosPorPeriodo: 33, saldo: 21,
  periodoFim: '2027-03-19T00:00:00.000Z', proximaRenovacao: '2027-03-19T00:00:00.000Z',
};
const rota = '/assinatura-profissional/cota-ia';

describe('CotaProfissionalIaController', () => {
  let app: INestApplication;
  const service = { consultar: jest.fn() };
  const sessao: CanActivate = {
    canActivate(contexto: ExecutionContext) {
      contexto.switchToHttp().getRequest().user = { id: 'personal-da-sessao' };
      return true;
    },
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [CotaProfissionalIaController],
      providers: [{ provide: CotaProfissionalIaService, useValue: service }],
    }).overrideGuard(JwtAuthGuard).useValue(sessao).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  beforeEach(() => jest.clearAllMocks());
  afterAll(() => app.close());

  it('consulta a cota da conta da sessão, sem cache, ignorando conta enviada na URL', async () => {
    service.consultar.mockResolvedValue(consulta);
    await request(app.getHttpServer()).get(`${rota}?userId=outra-conta`)
      .expect(200, consulta).expect('Cache-Control', 'no-store');
    expect(service.consultar).toHaveBeenCalledWith('personal-da-sessao');
  });

  it('descreve a rota no OpenAPI com schemas completos de resposta e de erro', () => {
    const doc = SwaggerModule.createDocument(app, new DocumentBuilder().addBearerAuth().build());
    const { get } = doc.paths[rota];
    const ref = (status: string) => (get!.responses[status] as { content: Record<string, { schema: unknown }> }).content['application/json'].schema;

    expect(Object.keys(doc.paths)).toEqual([rota]);
    expect(get!.security).toEqual([{ bearer: [] }]);
    expect(ref('200')).toEqual({ $ref: '#/components/schemas/ConsultaCotaProfissionalIaDto' });
    expect(ref('401')).toEqual({ $ref: '#/components/schemas/ErroAssinaturaProfissionalDto' });
    expect(doc.components!.schemas!.ConsultaCotaProfissionalIaDto).toEqual({
      type: 'object',
      required: ['recusa', 'creditosPorPeriodo', 'saldo', 'periodoFim', 'proximaRenovacao'],
      properties: {
        recusa: {
          type: 'string', enum: ['sem-assinatura-vigente', 'sem-credito'], nullable: true,
          description: expect.any(String),
        },
        creditosPorPeriodo: { type: 'integer', minimum: 0, description: expect.any(String) },
        saldo: { type: 'integer', minimum: 0, description: expect.any(String) },
        periodoFim: { type: 'string', format: 'date-time', nullable: true, description: expect.any(String) },
        proximaRenovacao: { type: 'string', format: 'date-time', nullable: true, description: expect.any(String) },
      },
    });
  });
});
