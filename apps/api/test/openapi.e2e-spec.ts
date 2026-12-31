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
      '/api/v1/assinatura-profissional',
      '/api/v1/assinatura-profissional/cota-ia',
      '/api/v1/assinatura-profissional/reducao',
      '/api/v1/assinatura-profissional/reducao/escolha',
      '/api/v1/assinatura-profissional/restauracao',
      '/api/v1/auth/login',
      '/api/v1/auth/me',
      '/api/v1/auth/refresh',
      '/api/v1/auth/register',
      '/api/v1/avaliacoes/vinculos/{vinculoId}/consulta/{papel}',
      '/api/v1/avaliacoes/vinculos/{vinculoId}/consulta/{papel}/{id}/fotos/{fotoId}',
      '/api/v1/avaliacoes/vinculos/{vinculoId}/consulta/{papel}/{id}/historico',
      '/api/v1/avaliacoes/vinculos/{vinculoId}/{id}',
      '/api/v1/avaliacoes/vinculos/{vinculoId}/{id}/corrigir',
      '/api/v1/avaliacoes/vinculos/{vinculoId}/{id}/fotos',
      '/api/v1/avaliacoes/vinculos/{vinculoId}/{id}/publicar',
      '/api/v1/avaliacoes/vinculos/{vinculoId}/{id}/vista',
      '/api/v1/cadastro-profissional',
      '/api/v1/cadastro-profissional/reapresentacao',
      '/api/v1/cadastro-profissional/revisao',
      '/api/v1/cadastro-profissional/revisao/revalidacoes',
      '/api/v1/cadastro-profissional/revisao/{id}',
      '/api/v1/cadastro-profissional/{id}/cip',
      '/api/v1/chat-acompanhamento/dispositivos/{instalacaoId}',
      '/api/v1/chat-acompanhamento/historicos',
      '/api/v1/chat-acompanhamento/{papel}/{id}',
      '/api/v1/chat-acompanhamento/{papel}/{id}/anexos',
      '/api/v1/chat-acompanhamento/{papel}/{id}/mensagens/{mensagemId}',
      '/api/v1/chat-acompanhamento/{papel}/{id}/mensagens/{mensagemId}/anexo',
      '/api/v1/codigos-treino',
      '/api/v1/codigos-treino/{codigo}',
      '/api/v1/convites-acompanhamento',
      '/api/v1/convites-acompanhamento/abrir',
      '/api/v1/convites-acompanhamento/aceitar',
      '/api/v1/convites-acompanhamento/avisos',
      '/api/v1/convites-acompanhamento/consultar',
      '/api/v1/exercises',
      '/api/v1/exercises/{id}',
      '/api/v1/ia/treinos/avaliacoes',
      '/api/v1/ia/treinos/avaliacoes/{id}/propostas/{numero}/decisao',
      '/api/v1/ia/treinos/geracoes',
      '/api/v1/pecas-divulgacao',
      '/api/v1/pecas-divulgacao/aluno',
      '/api/v1/pecas-divulgacao/personal',
      '/api/v1/pecas-divulgacao/{id}/aceites',
      '/api/v1/pecas-divulgacao/{id}/arquivo',
      '/api/v1/pecas-divulgacao/{id}/canais',
      '/api/v1/pecas-divulgacao/{id}/revogacao',
      '/api/v1/piloto-profissional',
      '/api/v1/piloto-profissional/equipe',
      '/api/v1/piloto-profissional/equipe/{userId}',
      '/api/v1/prescricoes',
      '/api/v1/prescricoes/catalogo',
      '/api/v1/prescricoes/catalogo/{exercicioId}/midia',
      '/api/v1/prescricoes/planos',
      '/api/v1/prescricoes/planos/publicados',
      '/api/v1/prescricoes/planos/recebidos',
      '/api/v1/prescricoes/planos/{id}/versoes',
      '/api/v1/prescricoes/propostas-plano',
      '/api/v1/prescricoes/propostas-plano/recebidas',
      '/api/v1/prescricoes/propostas-plano/substituicoes',
      '/api/v1/prescricoes/propostas-plano/{id}/aplicar',
      '/api/v1/prescricoes/sessoes/{id}/concluir',
      '/api/v1/prescricoes/vinculos-publicaveis',
      '/api/v1/prescricoes/vinculos/{id}',
      '/api/v1/prescricoes/vinculos/{id}/resumo',
      '/api/v1/prescricoes/{id}',
      '/api/v1/prescricoes/{id}/arquivamento',
      '/api/v1/prescricoes/{id}/retirar',
      '/api/v1/prescricoes/{id}/sessoes',
      '/api/v1/prescricoes/{id}/sessoes/sincronizar',
      '/api/v1/prescricoes/{id}/versoes',
      '/api/v1/prescricoes/{id}/versoes/{versao}/exercicios/{exercicioId}/midia',
      '/api/v1/relatorios-ciclo/vinculos/{vinculoId}',
      '/api/v1/relatorios-ciclo/vinculos/{vinculoId}/compartilhamento',
      '/api/v1/sync',
      '/api/v1/treinos',
      '/api/v1/treinos/{id}',
      '/api/v1/vinculos-acompanhamento/aluno/{id}/compartilhamentos/itens',
      '/api/v1/vinculos-acompanhamento/aluno/{id}/compartilhamentos/itens/{tipo}/{itemId}',
      '/api/v1/vinculos-acompanhamento/aluno/{id}/compartilhamentos/retorno',
      '/api/v1/vinculos-acompanhamento/aluno/{id}/compartilhamentos/sessoes',
      '/api/v1/vinculos-acompanhamento/personal/{id}/compartilhamentos/itens',
      '/api/v1/vinculos-acompanhamento/personal/{id}/compartilhamentos/itens/avaliacoes/{avaliacaoId}',
      '/api/v1/vinculos-acompanhamento/personal/{id}/compartilhamentos/itens/fotos/{fotoId}',
      '/api/v1/vinculos-acompanhamento/personal/{id}/compartilhamentos/sessoes',
      '/api/v1/vinculos-acompanhamento/{papel}',
      '/api/v1/vinculos-acompanhamento/{papel}/{id}/encerrar',
    ]);
  });

  it('expõe os schemas dos DTOs', () => {
    expect(Object.keys(doc.components?.schemas ?? {}).sort()).toEqual([
      'AceitarConviteAcompanhamentoDto',
      'AderenciaRelatorioCicloDto',
      'AlterarCompartilhamentoRelatorioCicloDto',
      'AnexoMensagemAcompanhamentoDto',
      'ArquivarPrescricaoDto',
      'AtualizarPlanoPrescritoDto',
      'AtualizarPrescricaoDto',
      'AvaliacaoCompartilhadaDto',
      'AvaliacaoCompartilhavelDto',
      'AvaliacaoDto',
      'AvaliacaoTreinoIaConcluidaDto',
      'AvaliarTreinoIaDto',
      'BlocoPrescritoDto',
      'BlocoPrescritoRecebidoDto',
      'BlocoRelatorioCicloDto',
      'CanaisPecaDivulgacaoDto',
      'CanalPecaDivulgacaoDto',
      'CargaDaSessaoDto',
      'CargaPecaDivulgacaoDto',
      'CargaRelatorioCicloDto',
      'CircunferenciaAvaliacaoDto',
      'CodigoTreinoDto',
      'CompartilhamentoRelatorioCicloDto',
      'ComposicaoAvaliacaoDto',
      'ConcederItemDto',
      'ConcluirSessaoPrescritaDto',
      'ConfiguracaoCompartilhamentoDto',
      'ConfiguracaoCompartilhamentoResponseDto',
      'ConfiguracaoRetornoSessoesResponseDto',
      'ConfirmEmailVerificationDto',
      'ConsultaAssinaturaProfissionalDto',
      'ConsultaCadastroProfissionalDto',
      'ConsultaCotaProfissionalIaDto',
      'ConsultaEquipePilotoProfissionalDto',
      'ConsultaPilotoProfissionalDto',
      'ConsultaReducaoCapacidadeDto',
      'ContaEquipePilotoProfissionalDto',
      'CorrigirAvaliacaoDto',
      'CredencialConviteAcompanhamentoDto',
      'CriarPecaDivulgacaoDto',
      'DecidirPropostaAlteracaoIaDto',
      'DetalhesExercicioPrescritoDto',
      'DiaDoPlanoPrescritoDto',
      'DiaPlanoAplicadoDto',
      'DiaPlanoConectadoDto',
      'DiaPlanoPropostoIaDto',
      'DiaPropostoDto',
      'DiaSubstitutoDto',
      'DobrasAvaliacaoDto',
      'EnviarConviteAcompanhamentoDto',
      'EnviarMensagemDto',
      'EnviarPropostaPlanoSemanalDto',
      'EnviarRelatorioCicloDto',
      'EnviarSubstituicaoPlanoDto',
      'ErroAssinaturaProfissionalDto',
      'ErroAvaliacaoTreinoIaDto',
      'ErroCompartilhamentoDto',
      'ErroEscolhaVinculosAtivosDto',
      'ErroGeracaoTreinoIaDto',
      'EscolherVinculosAtivosDto',
      'EstadoItemCompartilhadoDto',
      'EvolucaoDeCargaDto',
      'ExercicioCompartilhadoDto',
      'ExercicioDaPropostaIaDto',
      'ExercicioDePrescricaoDto',
      'ExercicioTreinoCompartilhadoDto',
      'FichaPropostaIaDto',
      'FilaRevalidacaoCrefDto',
      'FotoAvaliacaoDto',
      'FotoAvaliacaoRecebidaDto',
      'FotoCompartilhavelDto',
      'GeracaoTreinoIaConcluidaDto',
      'GerarTreinoIaDto',
      'GorduraAvaliacaoDto',
      'HistoricoConversaDto',
      'IdentidadePrescricaoDto',
      'IniciarSessaoPrescritaDto',
      'ItemCompartilhadoDto',
      'ItemOfertaAssinaturaProfissionalDto',
      'LiberacaoPilotoProfissionalDto',
      'ListaEquipePilotoProfissionalDto',
      'MarcarAvaliacaoVistaDto',
      'MedidaRelatorioCicloDto',
      'MensagemAcompanhamentoDto',
      'OfertaAssinaturaProfissionalDto',
      'PaginaConversaDto',
      'PaginaItensCompartilhadosDto',
      'PaginaItensCompartilhaveisDto',
      'PaginaSessoesCompartilhadasDto',
      'ParametrosPrescricaoDto',
      'PecaDivulgacaoDto',
      'PedidoCadastroProfissionalDto',
      'PlanoPrescritoRecebidoDto',
      'PontoMedidaRelatorioCicloDto',
      'PrescricaoRecebidaDto',
      'ProblemaAvaliacaoIaDto',
      'PropostaAlteracaoIaDto',
      'PropostaPlanoSemanalRecebidaDto',
      'PropostaTreinoIaDto',
      'PublicarPlanoPrescritoDto',
      'PublicarPrescricaoDto',
      'ReapresentarCadastroProfissionalDto',
      'RecomendacaoPrescritaDto',
      'RefreshDto',
      'RegisterDto',
      'RegistrarDispositivoPushDto',
      'RegistroCompartilhadoDto',
      'RegistroExercicioPrescritoDto',
      'RegistroVinculoDto',
      'RelatorioCicloEnviadoDto',
      'RelatorioCicloRecebidoDto',
      'RelatoriosCicloDoVinculoDto',
      'RespostaPerguntaIaDto',
      'ResultadoAvaliacaoTreinoIaDto',
      'ResultadoGeracaoTreinoIaDto',
      'ResumoAcompanhamentoDto',
      'RevisaoAvaliacaoDto',
      'RevisarCadastroProfissionalDto',
      'SalvarAvaliacaoDto',
      'SelecionarDiaPropostaDto',
      'SemanaRelatorioCicloDto',
      'SessaoCompartilhadaDto',
      'SessaoPrescritaRecebidaDto',
      'SincronizarSessaoPrescritaDto',
      'SnapshotPecaDivulgacaoDto',
      'SolicitarCadastroProfissionalDto',
      'SyncRequestDto',
      'TesteAvaliacaoDto',
      'TreinoCompartilhadoDto',
      'UltimaSessaoDoAcompanhamentoDto',
      'VinculoNaReducaoCapacidadeDto',
      'VinculoPublicavelDto',
      'VolumeRelatorioCicloDto',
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

  it('documenta os dados e erros do envio, da consulta e da aplicação por dia', () => {
    const base = '/api/v1/prescricoes/propostas-plano';
    const json = (schema: object) => ({ content: { 'application/json': { schema } } });
    const dto = (nome: string) => ({ $ref: `#/components/schemas/${nome}` });
    const proposta = dto('PropostaPlanoSemanalRecebidaDto');
    const erro = json({ required: ['statusCode', 'message'], properties: {
      statusCode: { type: 'integer' },
      message: { oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] },
    } });
    const autenticada = { security: [{ bearer: [] }] };

    expect(doc.paths[base].post).toMatchObject({
      ...autenticada,
      requestBody: json(dto('EnviarPropostaPlanoSemanalDto')),
      responses: { '200': json(proposta), '400': erro, '401': erro, '403': erro, '404': erro, '409': erro },
    });
    expect(doc.paths[`${base}/recebidas`].get).toMatchObject({
      ...autenticada,
      responses: { '200': json({ type: 'array', items: proposta }), '401': erro },
    });
    expect(doc.paths[`${base}/{id}/aplicar`].post).toMatchObject({
      ...autenticada,
      parameters: expect.arrayContaining([{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }]),
      requestBody: json(dto('SelecionarDiaPropostaDto')),
      responses: { '200': json(dto('DiaPlanoAplicadoDto')), '400': erro, '401': erro, '404': erro, '409': erro },
    });
    expect(doc.components?.schemas?.EnviarPropostaPlanoSemanalDto).toMatchObject({
      properties: { dias: { type: 'array', minItems: 7, maxItems: 7, items: dto('DiaPropostoDto') } },
    });
    expect(doc.components?.schemas?.DiaPlanoConectadoDto).toMatchObject({ properties: {
      dia: { enum: ['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom'] },
      prescricaoId: { type: 'string', format: 'uuid', nullable: true },
      nome: { type: 'string', nullable: true },
    } });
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

  it('documenta remoção de mensagem e registro autenticado de instalação push', () => {
    const mensagens = '/api/v1/chat-acompanhamento/{papel}/{id}/mensagens/{mensagemId}';
    const dispositivos = '/api/v1/chat-acompanhamento/dispositivos/{instalacaoId}';
    expect(doc.paths[mensagens].delete).toMatchObject({
      security: [{ bearer: [] }],
      responses: { '200': { content: { 'application/json': { schema: { $ref: '#/components/schemas/MensagemAcompanhamentoDto' } } } } },
    });
    expect(doc.paths[dispositivos].put).toMatchObject({
      security: [{ bearer: [] }],
      requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/RegistrarDispositivoPushDto' } } } },
      responses: { '204': {} },
    });
    expect(doc.paths[dispositivos].delete).toMatchObject({ security: [{ bearer: [] }], responses: { '204': {} } });
    expect(doc.components?.schemas?.MensagemAcompanhamentoDto).toMatchObject({
      properties: { removidaEm: { type: 'string', format: 'date-time', nullable: true } },
    });
    expect(doc.components?.schemas?.RegistrarDispositivoPushDto).toMatchObject({
      properties: { token: { type: 'string', minLength: 20, maxLength: 255 } },
    });
  });

  it('documenta envio multipart e download privado de anexos do chat', () => {
    expect(doc.paths['/api/v1/chat-acompanhamento/{papel}/{id}/anexos'].post).toMatchObject({
      security: [{ bearer: [] }],
      requestBody: { content: { 'multipart/form-data': { schema: {
        required: ['tentativaId', 'arquivo'],
        properties: { tentativaId: { type: 'string', format: 'uuid' }, arquivo: { type: 'string', format: 'binary' } },
      } } } },
      responses: {
        '200': { content: { 'application/json': { schema: { $ref: '#/components/schemas/MensagemAcompanhamentoDto' } } } },
        '413': expect.any(Object),
      },
    });
    expect(doc.paths['/api/v1/chat-acompanhamento/{papel}/{id}/mensagens/{mensagemId}/anexo'].get).toMatchObject({
      security: [{ bearer: [] }],
      responses: { '200': { content: {
        'image/jpeg': { schema: { type: 'string', format: 'binary' } },
        'image/png': { schema: { type: 'string', format: 'binary' } },
        'application/pdf': { schema: { type: 'string', format: 'binary' } },
      } } },
    });
    expect(doc.components?.schemas?.MensagemAcompanhamentoDto).toMatchObject({
      properties: { anexo: { allOf: [{ $ref: '#/components/schemas/AnexoMensagemAcompanhamentoDto' }] } },
    });
    expect(doc.components?.schemas?.AnexoMensagemAcompanhamentoDto).toMatchObject({
      required: ['tipo', 'tamanho'],
      properties: { tipo: { enum: ['image/jpeg', 'image/png', 'application/pdf'] }, tamanho: { maximum: 20_000_000 } },
    });
  });

  it('documenta a leitura privada e autenticada dos avisos de promoção', () => {
    expect(doc.paths['/api/v1/convites-acompanhamento/avisos'].get).toMatchObject({
      security: [{ bearer: [] }],
      responses: {
        '200': {
          content: {
            'application/json': {
              schema: {
                type: 'array',
                items: {
                  type: 'object', required: ['id', 'evento', 'eventoId', 'criadoEm'], properties: {
                    id: { type: 'string', format: 'uuid' },
                    evento: { type: 'string', enum: ['vinculo-promovido', 'peca-divulgacao-revogada'] },
                    eventoId: { type: 'string', format: 'uuid' },
                    criadoEm: { type: 'string', format: 'date-time' },
                  },
                },
              },
            },
          },
        },
        '401': expect.any(Object),
      },
    });
  });

  it('documenta a escolha de retorno no aceite, a prévia e a revogação pelo aluno', () => {
    const aceitar = doc.paths['/api/v1/convites-acompanhamento/aceitar'].post;
    expect(aceitar?.requestBody).toMatchObject({
      content: { 'application/json': { schema: { $ref: '#/components/schemas/AceitarConviteAcompanhamentoDto' } } },
    });
    expect(doc.components?.schemas?.AceitarConviteAcompanhamentoDto).toMatchObject({
      required: ['token'],
      properties: {
        compartilharSessoesAnteriores: { type: 'boolean' },
        impressaoSessoesAnteriores: { type: 'string', pattern: '^[0-9a-f]{64}$' },
      },
    });
    expect(JSON.stringify(aceitar?.responses['200'])).toContain('retorno-alterado');
    const consulta = JSON.stringify(doc.paths['/api/v1/convites-acompanhamento/consultar'].post?.responses['200']);
    expect(consulta).toContain('primeiraConcluidaEm');
    expect(consulta).toContain('impressao');
    const retorno = doc.paths['/api/v1/vinculos-acompanhamento/aluno/{id}/compartilhamentos/retorno'];
    for (const operacao of [retorno.get, retorno.delete]) {
      expect(operacao).toMatchObject({
        security: [{ bearer: [] }],
        responses: {
          '200': { content: { 'application/json': { schema: { $ref: '#/components/schemas/ConfiguracaoRetornoSessoesResponseDto' } } } },
          '204': { description: expect.any(String) },
        },
      });
    }
    expect(retorno.put).toBeUndefined();
    expect(doc.components?.schemas?.PaginaSessoesCompartilhadasDto).toMatchObject({
      properties: { retorno: { nullable: true } },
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
