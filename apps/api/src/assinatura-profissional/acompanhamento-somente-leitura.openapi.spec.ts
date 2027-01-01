import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';

import { PecasDivulgacaoController } from '../pecas-divulgacao/pecas-divulgacao.controller';
import { PropostasPlanoController } from '../prescricoes/propostas-plano.controller';
import { RelatoriosCicloController } from '../prescricoes/relatorios-ciclo.controller';
import { CompartilhamentoItensController } from '../vinculos-acompanhamento/compartilhamento-itens.controller';
import { CompartilhamentoSessoesController } from '../vinculos-acompanhamento/compartilhamento-sessoes.controller';

import { AcompanhamentoSomenteLeituraException } from './acompanhamento-somente-leitura';

const recusa = {
  type: 'object',
  required: ['statusCode', 'code', 'message'],
  properties: {
    statusCode: { type: 'integer', enum: [403] },
    code: { type: 'string', enum: ['ACOMPANHAMENTO_SOMENTE_LEITURA'] },
    message: { type: 'string' },
  },
};

describe('OpenAPI das rotas recusadas ao aluno no acompanhamento só para leitura (#294)', () => {
  let app: INestApplication;
  let doc: ReturnType<typeof SwaggerModule.createDocument>;

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({
      controllers: [
        PecasDivulgacaoController, PropostasPlanoController, RelatoriosCicloController,
        CompartilhamentoItensController, CompartilhamentoSessoesController,
      ],
    }).useMocker(() => ({})).compile();
    app = modulo.createNestApplication();
    doc = SwaggerModule.createDocument(app, new DocumentBuilder().build());
  });
  afterAll(async () => { await app?.close(); });

  const resposta403 = (rota: string, metodo: 'put' | 'post' | 'delete') => doc.paths[rota]?.[metodo]?.responses?.['403'];

  it.each([
    ['/vinculos-acompanhamento/aluno/{id}/compartilhamentos/itens/{tipo}/{itemId}', 'put'],
    ['/vinculos-acompanhamento/aluno/{id}/compartilhamentos/sessoes', 'put'],
    ['/prescricoes/propostas-plano/{id}/aplicar', 'post'],
    ['/pecas-divulgacao/{id}/aceites', 'post'],
  ] as const)('%s declara o `code` do 403', (rota, metodo) => {
    expect(resposta403(rota, metodo)).toEqual({
      description: expect.stringContaining('ACOMPANHAMENTO_SOMENTE_LEITURA'),
      content: { 'application/json': { schema: recusa } },
    });
  });

  it('o envio do relatório também pode recusar por compartilhamento desligado, sem `code`', () => {
    expect(resposta403('/relatorios-ciclo/vinculos/{vinculoId}', 'post')).toMatchObject({
      content: { 'application/json': { schema: { anyOf: [recusa, { required: ['statusCode', 'message'] }] } } },
    });
  });

  it('revogar um item não documenta a recusa', () => {
    expect(doc.paths['/vinculos-acompanhamento/aluno/{id}/compartilhamentos/itens/{tipo}/{itemId}'].delete).toBeDefined();
    expect(resposta403('/vinculos-acompanhamento/aluno/{id}/compartilhamentos/itens/{tipo}/{itemId}', 'delete')).toBeUndefined();
  });

  it('o schema descreve exatamente o corpo que a API responde', () => {
    const corpo = new AcompanhamentoSomenteLeituraException().getResponse() as Record<string, unknown>;
    expect(Object.keys(corpo).sort()).toEqual([...recusa.required].sort());
    expect(recusa.properties.code.enum).toContain(corpo.code);
  });

  it('não cria schema nomeado: a lista de `components.schemas` é contrato fixado no e2e', () => {
    expect(Object.keys(doc.components?.schemas ?? {}).filter((nome) => /SomenteLeitura/i.test(nome))).toEqual([]);
    expect(doc.components?.schemas).toHaveProperty('ErroCompartilhamentoDto');
  });
});
