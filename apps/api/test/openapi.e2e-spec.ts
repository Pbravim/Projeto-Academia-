/**
 * Trava o contrato observável do documento OpenAPI.
 *
 * O @nestjs/swagger 12 mudou a grafia de schemas nullable (e a major inteira mexeu no
 * pipeline de geração). Este repo não versiona snapshot de OpenAPI, então a migração
 * subiu sem nenhum sinal de que o documento continuava o mesmo. Este spec é esse sinal:
 * se uma major futura trocar a versão do documento, sumir com uma rota ou renomear um
 * schema, ele fica vermelho.
 */
import { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';

import { AppModule } from '../src/app.module';

// Segredos FIXOS (=, não ||=): ver app.e2e-spec.ts — o e2e não depende do .env.
process.env.JWT_ACCESS_SECRET = 'e2e-access-secret-0123456789-abcdefghij';
process.env.JWT_REFRESH_SECRET = 'e2e-refresh-secret-0123456789-abcdefghij';
process.env.DATABASE_URL ||= 'postgresql://academia:academia@localhost:5433/academia_db';

describe('OpenAPI (e2e)', () => {
  let app: INestApplication;
  let doc: ReturnType<typeof SwaggerModule.createDocument>;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    await app.init();
    doc = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().setTitle('Academia API').setVersion('1.0').addBearerAuth().build(),
    );
  });

  afterAll(async () => {
    await app.close();
  });

  it('gera um documento OpenAPI 3.0.0', () => {
    expect(doc.openapi).toBe('3.0.0');
  });

  it('expõe as rotas públicas sob o prefixo /api/v1', () => {
    expect(Object.keys(doc.paths).sort()).toEqual([
      '/api/v1/account/email-verification',
      '/api/v1/account/email-verification/confirm',
      '/api/v1/account/email-verification/request',
      '/api/v1/auth/login',
      '/api/v1/auth/refresh',
      '/api/v1/auth/register',
      '/api/v1/avaliacoes/vinculos/{vinculoId}/consulta/{papel}',
      '/api/v1/avaliacoes/vinculos/{vinculoId}/{id}',
      '/api/v1/avaliacoes/vinculos/{vinculoId}/{id}/publicar',
      '/api/v1/cadastro-profissional',
      '/api/v1/cadastro-profissional/reapresentacao',
      '/api/v1/cadastro-profissional/revisao',
      '/api/v1/cadastro-profissional/revisao/revalidacoes',
      '/api/v1/cadastro-profissional/revisao/{id}',
      '/api/v1/cadastro-profissional/{id}/cip',
      '/api/v1/convites-acompanhamento',
      '/api/v1/convites-acompanhamento/abrir',
      '/api/v1/convites-acompanhamento/aceitar',
      '/api/v1/convites-acompanhamento/consultar',
      '/api/v1/exercises',
      '/api/v1/exercises/{id}',
      '/api/v1/piloto-profissional',
      '/api/v1/piloto-profissional/equipe/{userId}',
      '/api/v1/prescricoes',
      '/api/v1/prescricoes/catalogo',
      '/api/v1/prescricoes/catalogo/{exercicioId}/midia',
      '/api/v1/prescricoes/sessoes/{id}/concluir',
      '/api/v1/prescricoes/vinculos-publicaveis',
      '/api/v1/prescricoes/vinculos/{id}',
      '/api/v1/prescricoes/{id}',
      '/api/v1/prescricoes/{id}/arquivamento',
      '/api/v1/prescricoes/{id}/retirar',
      '/api/v1/prescricoes/{id}/sessoes',
      '/api/v1/prescricoes/{id}/sessoes/sincronizar',
      '/api/v1/prescricoes/{id}/versoes',
      '/api/v1/prescricoes/{id}/versoes/{versao}/exercicios/{exercicioId}/midia',
      '/api/v1/sync',
      '/api/v1/treinos',
      '/api/v1/treinos/{id}',
      '/api/v1/vinculos-acompanhamento/{papel}',
      '/api/v1/vinculos-acompanhamento/{papel}/{id}/encerrar',
    ]);
  });

  it('expõe os schemas dos DTOs', () => {
    expect(Object.keys(doc.components?.schemas ?? {}).sort()).toEqual([
      'ArquivarPrescricaoDto',
      'AtualizarPrescricaoDto',
      'AvaliacaoDto',
      'CircunferenciaAvaliacaoDto',
      'ConcluirSessaoPrescritaDto',
      'ConfirmEmailVerificationDto',
      'ConsultaCadastroProfissionalDto',
      'ConsultaEquipePilotoProfissionalDto',
      'ConsultaPilotoProfissionalDto',
      'CredencialConviteAcompanhamentoDto',
      'DetalhesExercicioPrescritoDto',
      'EnviarConviteAcompanhamentoDto',
      'ExercicioDePrescricaoDto',
      'FilaRevalidacaoCrefDto',
      'IdentidadePrescricaoDto',
      'IniciarSessaoPrescritaDto',
      'LiberacaoPilotoProfissionalDto',
      'ParametrosPrescricaoDto',
      'PedidoCadastroProfissionalDto',
      'PrescricaoRecebidaDto',
      'PublicarPrescricaoDto',
      'ReapresentarCadastroProfissionalDto',
      'RecomendacaoPrescritaDto',
      'RefreshDto',
      'RegisterDto',
      'RegistroExercicioPrescritoDto',
      'RegistroVinculoDto',
      'RevisarCadastroProfissionalDto',
      'SalvarAvaliacaoDto',
      'SessaoPrescritaRecebidaDto',
      'SincronizarSessaoPrescritaDto',
      'SolicitarCadastroProfissionalDto',
      'SyncRequestDto',
      'TesteAvaliacaoDto',
      'VinculoPublicavelDto',
    ]);
  });

  it('documenta autenticação, envio e leitura da CIP e encerramento do cadastro', () => {
    expect(doc.paths['/api/v1/cadastro-profissional/reapresentacao'].post).toMatchObject({
      security: [{ bearer: [] }],
      requestBody: { content: { 'multipart/form-data': { schema: { allOf: expect.arrayContaining([
        { properties: { cip: { type: 'string', format: 'binary', description: expect.any(String) } } },
      ]) } } } },
    });
    expect(doc.paths['/api/v1/cadastro-profissional/{id}/cip'].get).toMatchObject({
      security: [{ bearer: [] }],
      responses: { '200': { content: {
        'image/jpeg': { schema: { type: 'string', format: 'binary' } },
        'image/png': { schema: { type: 'string', format: 'binary' } },
      } } },
    });
    expect(doc.paths['/api/v1/cadastro-profissional'].delete).toMatchObject({ security: [{ bearer: [] }] });
  });

  it('documenta todos os estados do cadastro na consulta administrativa do piloto', () => {
    expect(doc.components?.schemas?.ConsultaEquipePilotoProfissionalDto).toMatchObject({
      properties: {
        estadoCadastro: {
          nullable: true,
          enum: ['PENDENTE', 'APROVADO', 'RECUSADO', 'DEVOLVIDO', 'CIP_SOLICITADA', 'ENCERRADO'],
        },
        ultimaLiberacao: { nullable: true },
      },
    });
  });

  it('documenta a fila autenticada, cursor e validade civil da CIP', () => {
    expect(doc.paths['/api/v1/cadastro-profissional/revisao/revalidacoes'].get).toMatchObject({
      security: [{ bearer: [] }],
      parameters: expect.arrayContaining([{ name: 'cursor', in: 'query', required: false, schema: { type: 'string', format: 'uuid' } }]),
      responses: { '200': { content: { 'application/json': { schema: { $ref: '#/components/schemas/FilaRevalidacaoCrefDto' } } } } },
    });
    expect(doc.components?.schemas?.RevisarCadastroProfissionalDto).toMatchObject({
      properties: { validadeCip: { type: 'string', format: 'date' } },
    });
  });
});
