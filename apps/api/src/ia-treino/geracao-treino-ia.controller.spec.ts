import { randomUUID } from 'node:crypto';

import type { GeracaoTreinoIaConcluida } from '@academia/contracts';
import type { CanActivate, ExecutionContext, INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';

import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ThrottlePorContaGuard } from '../transferencias-binarias/limites-transferencia';
import { buildValidationPipe } from '../validation';

import { GeracaoTreinoIaController } from './geracao-treino-ia.controller';
import { GeracaoTreinoIaService } from './geracao-treino-ia.service';

const rota = '/ia/treinos/geracoes';
const id = randomUUID();
const vinculoId = randomUUID();
const concluida: GeracaoTreinoIaConcluida = {
  id, vinculoId, tipo: 'ficha', estado: 'proposta', concluidaEm: '2026-12-20T12:00:00.000Z',
  proposta: { fichas: [{ nome: 'Treino A', exercicios: [{ id: 'supino', nome: 'Supino reto', tipo: 'reps_load' }] }] },
};

describe('GeracaoTreinoIaController', () => {
  let app: INestApplication;
  const service = { gerar: jest.fn(), recentes: jest.fn() };
  const sessao: CanActivate = {
    canActivate(contexto: ExecutionContext) {
      contexto.switchToHttp().getRequest().user = { id: 'personal-da-sessao' };
      return true;
    },
  };
  const pedir = (corpo: object) => request(app.getHttpServer()).post(rota).send(corpo);

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [GeracaoTreinoIaController],
      providers: [{ provide: GeracaoTreinoIaService, useValue: service }],
    }).overrideGuard(JwtAuthGuard).useValue(sessao).overrideGuard(ThrottlePorContaGuard).useValue({ canActivate: () => true }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(buildValidationPipe());
    await app.init();
  });

  beforeEach(() => jest.clearAllMocks());
  afterAll(() => app.close());

  it('gera para o personal da sessão, sem cache, com os textos aparados', async () => {
    service.gerar.mockResolvedValue(concluida);
    const corpo = {
      id, vinculoId, tipo: 'conjunto', disponibilidadeDias: 4, duracaoSessaoMinutos: 60, equipamentos: '  Halteres  ',
      orientacoes: ' Sem impacto ', respostas: [{ pergunta: ' Quantos dias? ', resposta: ' Quatro ' }],
    };

    await pedir(corpo).expect(200, concluida).expect('Cache-Control', 'no-store');

    expect(service.gerar).toHaveBeenCalledWith('personal-da-sessao', {
      ...corpo, equipamentos: 'Halteres', orientacoes: 'Sem impacto', respostas: [{ pergunta: 'Quantos dias?', resposta: 'Quatro' }],
    });
  });

  it('aceita o pedido mínimo', async () => {
    service.gerar.mockResolvedValue({ id, estado: 'perguntas', perguntas: ['Quantos dias?'] });
    await pedir({ id, vinculoId, tipo: 'ficha' }).expect(200, { id, estado: 'perguntas', perguntas: ['Quantos dias?'] });
  });

  it.each([
    ['id que não é UUID', { id: 'abc' }],
    ['vínculo que não é UUID', { vinculoId: 'abc' }],
    ['tipo desconhecido', { tipo: 'mensal' }],
    ['disponibilidade acima de sete dias', { disponibilidadeDias: 8 }],
    ['disponibilidade zero', { disponibilidadeDias: 0 }],
    ['duração fracionária', { duracaoSessaoMinutos: 45.5 }],
    ['duração abaixo de cinco minutos', { duracaoSessaoMinutos: 4 }],
    ['equipamentos em branco', { equipamentos: '   ' }],
    ['orientações acima de 2000 caracteres', { orientacoes: 'a'.repeat(2001) }],
    ['resposta sem texto', { respostas: [{ pergunta: 'Qual?', resposta: ' ' }] }],
    ['mais de vinte respostas', { respostas: Array.from({ length: 21 }, () => ({ pergunta: 'Qual?', resposta: 'Sim' })) }],
    ['conta do personal enviada no corpo', { personalId: 'outra-conta' }],
    ['foto enviada no corpo', { fotos: ['foto-1'] }],
  ])('recusa com 400 %s', async (_, extra) => {
    await pedir({ id, vinculoId, tipo: 'ficha', ...extra }).expect(400);
    expect(service.gerar).not.toHaveBeenCalled();
  });

  it('lista as gerações recentes do vínculo para o personal da sessão, sem cache', async () => {
    service.recentes.mockResolvedValue([concluida]);
    await request(app.getHttpServer()).get(`${rota}?vinculoId=${vinculoId}`).expect(200, [concluida]).expect('Cache-Control', 'no-store');
    expect(service.recentes).toHaveBeenCalledWith('personal-da-sessao', vinculoId);
  });

  it('recusa a consulta sem um vínculo válido', async () => {
    await request(app.getHttpServer()).get(rota).expect(400);
    await request(app.getHttpServer()).get(`${rota}?vinculoId=abc`).expect(400);
  });

  it('descreve as rotas no OpenAPI com schemas completos de pedido, resposta e erro', () => {
    const doc = SwaggerModule.createDocument(app, new DocumentBuilder().addBearerAuth().build());
    const { post, get } = doc.paths[rota];
    const schema = (resposta: unknown) => (resposta as { content: Record<string, { schema: unknown }> }).content['application/json'].schema;
    const dto = (nome: string) => ({ $ref: `#/components/schemas/${nome}` });

    expect(Object.keys(doc.paths)).toEqual([rota]);
    expect(post!.security).toEqual([{ bearer: [] }]);
    expect(schema(post!.requestBody)).toEqual(dto('GerarTreinoIaDto'));
    expect(schema(post!.responses['200'])).toEqual(dto('ResultadoGeracaoTreinoIaDto'));
    for (const status of ['400', '401', '403', '404', '409', '503']) expect(schema(post!.responses[status])).toEqual(dto('ErroGeracaoTreinoIaDto'));
    expect(schema(get!.responses['200'])).toEqual({ type: 'array', items: dto('GeracaoTreinoIaConcluidaDto') });
    expect(get!.parameters).toEqual([{ name: 'vinculoId', in: 'query', required: true, schema: { type: 'string', format: 'uuid' } }]);

    const schemas = doc.components!.schemas! as Record<string, { required?: string[]; properties: Record<string, unknown> }>;
    expect(schemas.GerarTreinoIaDto.required).toEqual(['id', 'vinculoId', 'tipo']);
    expect(schemas.GerarTreinoIaDto.properties).toMatchObject({
      tipo: { type: 'string', enum: ['ficha', 'conjunto'] },
      disponibilidadeDias: { type: 'integer', minimum: 1, maximum: 7 },
      duracaoSessaoMinutos: { type: 'integer', minimum: 5, maximum: 600 },
      respostas: { type: 'array', maxItems: 20, items: dto('RespostaPerguntaIaDto') },
    });
    expect(schemas.ResultadoGeracaoTreinoIaDto.required).toEqual(['id', 'estado']);
    expect(schemas.ResultadoGeracaoTreinoIaDto.properties).toMatchObject({
      estado: { type: 'string', enum: ['proposta', 'perguntas'] },
      perguntas: { type: 'array', items: { type: 'string' } },
    });
    expect(schemas.PropostaTreinoIaDto.required).toEqual(['fichas']);
    expect(schemas.PropostaTreinoIaDto.properties).toMatchObject({
      fichas: { type: 'array', items: dto('FichaPropostaIaDto') }, plano: { type: 'array', items: dto('DiaPlanoPropostoIaDto') },
    });
    expect(schemas.FichaPropostaIaDto.properties).toMatchObject({ exercicios: { type: 'array', items: dto('ExercicioDePrescricaoDto') } });
    expect(schemas.DiaPlanoPropostoIaDto.properties).toMatchObject({
      dia: { type: 'string', enum: ['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom'] }, ficha: { type: 'integer', nullable: true },
    });
    expect(schemas.ErroGeracaoTreinoIaDto.properties).toMatchObject({ code: { type: 'string', enum: expect.arrayContaining([
      'COTA_IA_SEM_ASSINATURA_VIGENTE', 'COTA_IA_SEM_CREDITO', 'GERACAO_IA_EM_ANDAMENTO', 'GERACAO_IA_ID_REUTILIZADO', 'IA_INDISPONIVEL',
    ]) } });
  });
});
