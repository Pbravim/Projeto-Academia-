import { randomUUID } from 'node:crypto';

import type { AvaliacaoTreinoIaConcluida } from '@academia/contracts';
import type { CanActivate, ExecutionContext, INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';

import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ThrottlePorContaGuard } from '../transferencias-binarias/limites-transferencia';
import { buildValidationPipe } from '../validation';

import { AvaliacaoTreinoIaController } from './avaliacao-treino-ia.controller';
import { AvaliacaoTreinoIaService } from './avaliacao-treino-ia.service';

const rota = '/ia/treinos/avaliacoes';
const id = randomUUID();
const vinculoId = randomUUID();
const concluida: AvaliacaoTreinoIaConcluida = {
  id, vinculoId, estado: 'relatorio', concluidaEm: '2026-12-20T12:00:00.000Z', pontosFortes: ['Boa frequência.'],
  problemas: [{ categoria: 'volume', descricao: 'Pouco volume de costas.' }],
  propostas: [{
    numero: 1, prescricaoId: 'ficha-1', nomeFicha: 'Treino A', tipo: 'remover', estado: 'pendente', justificativa: 'Dor no joelho.',
    exercicio: { id: 'agachamento', nome: 'Agachamento', tipo: 'reps_load' },
  }],
};

describe('AvaliacaoTreinoIaController', () => {
  let app: INestApplication;
  const service = { avaliar: jest.fn(), recentes: jest.fn(), decidir: jest.fn() };
  const sessao: CanActivate = {
    canActivate(contexto: ExecutionContext) {
      contexto.switchToHttp().getRequest().user = { id: 'personal-da-sessao' };
      return true;
    },
  };
  const pedir = (corpo: object) => request(app.getHttpServer()).post(rota).send(corpo);
  const decidir = (avaliacao: string, numero: string, corpo: object) => request(app.getHttpServer()).post(`${rota}/${avaliacao}/propostas/${numero}/decisao`).send(corpo);

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [AvaliacaoTreinoIaController],
      providers: [{ provide: AvaliacaoTreinoIaService, useValue: service }],
    }).overrideGuard(JwtAuthGuard).useValue(sessao).overrideGuard(ThrottlePorContaGuard).useValue({ canActivate: () => true }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(buildValidationPipe());
    await app.init();
  });

  beforeEach(() => jest.clearAllMocks());
  afterAll(() => app.close());

  it('avalia para o personal da sessão, sem cache, com os textos aparados', async () => {
    service.avaliar.mockResolvedValue(concluida);
    const corpo = { id, vinculoId, orientacoes: ' Olhe as costas ', respostas: [{ pergunta: ' Qual o objetivo? ', resposta: ' Hipertrofia ' }] };

    await pedir(corpo).expect(200, concluida).expect('Cache-Control', 'no-store');

    expect(service.avaliar).toHaveBeenCalledWith('personal-da-sessao', {
      id, vinculoId, orientacoes: 'Olhe as costas', respostas: [{ pergunta: 'Qual o objetivo?', resposta: 'Hipertrofia' }],
    });
  });

  it('aceita o pedido mínimo', async () => {
    service.avaliar.mockResolvedValue({ id, estado: 'perguntas', perguntas: ['Qual o objetivo?'] });
    await pedir({ id, vinculoId }).expect(200, { id, estado: 'perguntas', perguntas: ['Qual o objetivo?'] });
  });

  it.each([
    ['id que não é UUID', { id: 'abc' }],
    ['vínculo que não é UUID', { vinculoId: 'abc' }],
    ['orientações em branco', { orientacoes: '   ' }],
    ['orientações acima de 2000 caracteres', { orientacoes: 'a'.repeat(2001) }],
    ['resposta sem texto', { respostas: [{ pergunta: 'Qual?', resposta: ' ' }] }],
    ['mais de vinte respostas', { respostas: Array.from({ length: 21 }, () => ({ pergunta: 'Qual?', resposta: 'Sim' })) }],
    ['conta do personal enviada no corpo', { personalId: 'outra-conta' }],
    ['ficha escolhida pelo corpo', { prescricaoId: 'ficha-1' }],
    ['foto enviada no corpo', { fotos: ['foto-1'] }],
  ])('recusa com 400 %s', async (_, extra) => {
    await pedir({ id, vinculoId, ...extra }).expect(400);
    expect(service.avaliar).not.toHaveBeenCalled();
  });

  it('lista as avaliações recentes do vínculo para o personal da sessão, sem cache', async () => {
    service.recentes.mockResolvedValue([concluida]);
    await request(app.getHttpServer()).get(`${rota}?vinculoId=${vinculoId}`).expect(200, [concluida]).expect('Cache-Control', 'no-store');
    expect(service.recentes).toHaveBeenCalledWith('personal-da-sessao', vinculoId);
  });

  it('recusa a consulta sem um vínculo válido', async () => {
    await request(app.getHttpServer()).get(rota).expect(400);
    await request(app.getHttpServer()).get(`${rota}?vinculoId=abc`).expect(400);
  });

  it.each(['aprovar', 'rejeitar'])('registra a decisão "%s" de uma proposta, pelo número, para o personal da sessão', async (decisao) => {
    service.decidir.mockResolvedValue(concluida);
    await decidir(id, '2', { decisao }).expect(200, concluida).expect('Cache-Control', 'no-store');
    expect(service.decidir).toHaveBeenCalledWith('personal-da-sessao', id, 2, { decisao });
  });

  it.each([
    ['avaliação que não é UUID', 'abc', '1', { decisao: 'aprovar' }],
    ['número zero', id, '0', { decisao: 'aprovar' }],
    ['número acima do limite de propostas', id, '21', { decisao: 'aprovar' }],
    ['número que não é inteiro', id, '1.5', { decisao: 'aprovar' }],
    ['número que não é número', id, 'um', { decisao: 'aprovar' }],
    ['decisão desconhecida', id, '1', { decisao: 'talvez' }],
    ['decisão ausente', id, '1', {}],
    ['alteração editada pelo corpo', id, '1', { decisao: 'aprovar', recomendacao: { series: 9 } }],
  ])('recusa com 400 a decisão com %s', async (_, avaliacao, numero, corpo) => {
    await decidir(avaliacao, numero, corpo).expect(400);
    expect(service.decidir).not.toHaveBeenCalled();
  });

  it('descreve as rotas no OpenAPI com schemas completos de pedido, resposta e erro', () => {
    const doc = SwaggerModule.createDocument(app, new DocumentBuilder().addBearerAuth().build());
    const decisao = `${rota}/{id}/propostas/{numero}/decisao`;
    const { post, get } = doc.paths[rota];
    const schema = (resposta: unknown) => (resposta as { content: Record<string, { schema: unknown }> }).content['application/json'].schema;
    const dto = (nome: string) => ({ $ref: `#/components/schemas/${nome}` });

    expect(Object.keys(doc.paths).sort()).toEqual([rota, decisao]);
    expect(post!.security).toEqual([{ bearer: [] }]);
    expect(schema(post!.requestBody)).toEqual(dto('AvaliarTreinoIaDto'));
    expect(schema(post!.responses['200'])).toEqual(dto('ResultadoAvaliacaoTreinoIaDto'));
    for (const status of ['400', '401', '403', '404', '409', '503']) expect(schema(post!.responses[status])).toEqual(dto('ErroAvaliacaoTreinoIaDto'));
    expect(schema(get!.responses['200'])).toEqual({ type: 'array', items: dto('AvaliacaoTreinoIaConcluidaDto') });
    expect(get!.parameters).toEqual([{ name: 'vinculoId', in: 'query', required: true, schema: { type: 'string', format: 'uuid' } }]);

    const decidirDoc = doc.paths[decisao].post!;
    expect(schema(decidirDoc.requestBody)).toEqual(dto('DecidirPropostaAlteracaoIaDto'));
    expect(schema(decidirDoc.responses['200'])).toEqual(dto('AvaliacaoTreinoIaConcluidaDto'));
    for (const status of ['400', '401', '403', '404', '409']) expect(schema(decidirDoc.responses[status])).toEqual(dto('ErroAvaliacaoTreinoIaDto'));
    expect(decidirDoc.parameters).toEqual(expect.arrayContaining([
      { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
      expect.objectContaining({ name: 'numero', in: 'path', required: true, schema: { type: 'integer', minimum: 1, maximum: 20 } }),
    ]));

    const schemas = doc.components!.schemas! as Record<string, { required?: string[]; properties: Record<string, unknown> }>;
    expect(schemas.AvaliarTreinoIaDto.required).toEqual(['id', 'vinculoId']);
    expect(schemas.AvaliarTreinoIaDto.properties).toMatchObject({ respostas: { type: 'array', maxItems: 20, items: dto('RespostaPerguntaIaDto') } });
    expect(schemas.DecidirPropostaAlteracaoIaDto.properties).toMatchObject({ decisao: { type: 'string', enum: ['aprovar', 'rejeitar'] } });
    expect(schemas.ResultadoAvaliacaoTreinoIaDto.required).toEqual(['id', 'estado']);
    expect(schemas.ResultadoAvaliacaoTreinoIaDto.properties).toMatchObject({ estado: { type: 'string', enum: ['relatorio', 'perguntas'] } });
    expect(schemas.AvaliacaoTreinoIaConcluidaDto.required).toEqual(['id', 'vinculoId', 'estado', 'concluidaEm', 'pontosFortes', 'problemas', 'propostas']);
    expect(schemas.AvaliacaoTreinoIaConcluidaDto.properties).toMatchObject({
      pontosFortes: { type: 'array', maxItems: 10, items: { type: 'string' } },
      problemas: { type: 'array', maxItems: 20, items: dto('ProblemaAvaliacaoIaDto') },
      propostas: { type: 'array', maxItems: 20, items: dto('PropostaAlteracaoIaDto') },
    });
    expect(schemas.ProblemaAvaliacaoIaDto.properties).toMatchObject({ categoria: { type: 'string', enum: ['volume', 'progressao', 'aderencia', 'outro'] } });
    expect(schemas.PropostaAlteracaoIaDto.required).toEqual(['numero', 'prescricaoId', 'nomeFicha', 'tipo', 'justificativa', 'estado']);
    expect(schemas.PropostaAlteracaoIaDto.properties).toMatchObject({
      tipo: { type: 'string', enum: ['ajustar', 'substituir', 'adicionar', 'remover'] },
      estado: { type: 'string', enum: ['pendente', 'aprovada', 'rejeitada'] },
      exercicio: { allOf: [dto('ExercicioDaPropostaIaDto')] }, novoExercicio: { allOf: [dto('ExercicioDaPropostaIaDto')] },
      recomendacao: { allOf: [dto('ParametrosPrescricaoDto')] },
    });
    expect(schemas.ErroAvaliacaoTreinoIaDto.properties).toMatchObject({ code: { type: 'string', enum: expect.arrayContaining([
      'AVALIACAO_IA_EM_ANDAMENTO', 'AVALIACAO_IA_ID_REUTILIZADO', 'AVALIACAO_IA_SEM_FICHA', 'FICHA_ALTERADA_DESDE_A_AVALIACAO',
      'PROPOSTA_IA_JA_DECIDIDA', 'PROPOSTA_IA_NAO_APLICAVEL', 'IA_INDISPONIVEL', 'COTA_IA_SEM_CREDITO',
    ]) } });
  });
});
