import type { ConsultaAssinaturaProfissional } from '@academia/contracts';
import { type CanActivate, type ExecutionContext, type INestApplication, ServiceUnavailableException } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';

import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

import { AssinaturaProfissionalController } from './assinatura-profissional.controller';
import { AssinaturaProfissionalService } from './assinatura-profissional.service';
import { OFERTA_ASSINATURA_PROFISSIONAL } from './oferta-assinatura-profissional';

const consulta: ConsultaAssinaturaProfissional = {
  estado: 'ativa', vigenciaInicio: '2027-03-01T00:00:00.000Z', vigenciaFim: '2027-03-19T00:00:00.000Z',
  limiteAlunosAtivos: 10, vinculosAtivos: 4, oferta: OFERTA_ASSINATURA_PROFISSIONAL,
};

describe('AssinaturaProfissionalController', () => {
  let app: INestApplication;
  const service = { consultar: jest.fn(), restaurar: jest.fn() };
  const sessao: CanActivate = {
    canActivate(contexto: ExecutionContext) {
      contexto.switchToHttp().getRequest().user = { id: 'personal-da-sessao' };
      return true;
    },
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [AssinaturaProfissionalController],
      providers: [{ provide: AssinaturaProfissionalService, useValue: service }],
    }).overrideGuard(JwtAuthGuard).useValue(sessao).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  beforeEach(() => jest.clearAllMocks());
  afterAll(() => app.close());

  it('consulta a assinatura da conta da sessão, sem cache', async () => {
    service.consultar.mockResolvedValue(consulta);
    await request(app.getHttpServer()).get('/assinatura-profissional?userId=outra-conta')
      .expect(200, consulta).expect('Cache-Control', 'no-store');
    expect(service.consultar).toHaveBeenCalledWith('personal-da-sessao');
  });

  it('restaura o acesso da conta da sessão com 200, ignorando conta enviada no corpo', async () => {
    service.restaurar.mockResolvedValue(consulta);
    await request(app.getHttpServer()).post('/assinatura-profissional/restauracao').send({ userId: 'outra-conta' })
      .expect(200, consulta).expect('Cache-Control', 'no-store');
    expect(service.restaurar).toHaveBeenCalledWith('personal-da-sessao');
  });

  it('propaga 503 quando o provedor de cobrança não responde', async () => {
    service.restaurar.mockRejectedValue(new ServiceUnavailableException('indisponível'));
    await request(app.getHttpServer()).post('/assinatura-profissional/restauracao').expect(503);
  });

  it('descreve as rotas no OpenAPI com schemas completos de resposta e de erro', () => {
    const doc = SwaggerModule.createDocument(app, new DocumentBuilder().addBearerAuth().build());
    const ref = (nome: string) => ({ $ref: `#/components/schemas/${nome}` });
    const json = (nome: string) => ({ 'application/json': { schema: ref(nome) } });
    const consultar = doc.paths['/assinatura-profissional'].get!;
    const restaurar = doc.paths['/assinatura-profissional/restauracao'].post!;

    expect(consultar.security).toEqual([{ bearer: [] }]);
    expect(consultar.responses).toMatchObject({
      200: { content: json('ConsultaAssinaturaProfissionalDto') },
      401: { content: json('ErroAssinaturaProfissionalDto') },
    });
    expect(Object.keys(restaurar.responses).sort()).toEqual(['200', '401', '503']);
    expect(restaurar.responses).toMatchObject({
      200: { content: json('ConsultaAssinaturaProfissionalDto') },
      503: { content: json('ErroAssinaturaProfissionalDto') },
    });

    const schemas = doc.components!.schemas!;
    expect(schemas.ConsultaAssinaturaProfissionalDto).toMatchObject({
      required: ['estado', 'vigenciaInicio', 'vigenciaFim', 'limiteAlunosAtivos', 'vinculosAtivos', 'oferta'],
      properties: {
        estado: { type: 'string', enum: ['sem-assinatura', 'ativa', 'cancelada', 'expirada'] },
        vigenciaInicio: { type: 'string', format: 'date-time', nullable: true },
        vigenciaFim: { type: 'string', format: 'date-time', nullable: true },
        limiteAlunosAtivos: { type: 'integer', nullable: true },
        vinculosAtivos: { type: 'integer' },
        oferta: ref('OfertaAssinaturaProfissionalDto'),
      },
    });
    expect(schemas.OfertaAssinaturaProfissionalDto).toMatchObject({
      required: ['moeda', 'periodicidade', 'assinatura', 'blocoAdicional'],
      properties: {
        moeda: { type: 'string' },
        periodicidade: { type: 'string', enum: [OFERTA_ASSINATURA_PROFISSIONAL.periodicidade] },
        assinatura: ref('ItemOfertaAssinaturaProfissionalDto'),
        blocoAdicional: ref('ItemOfertaAssinaturaProfissionalDto'),
      },
    });
    expect(schemas.ItemOfertaAssinaturaProfissionalDto).toMatchObject({
      required: ['precoCentavos', 'vagas'],
      properties: { precoCentavos: { type: 'integer' }, vagas: { type: 'integer' } },
    });
  });
});
