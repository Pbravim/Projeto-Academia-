import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';

import type { DiaDaSemana, EnviarPropostaPlanoSemanal, PublicarPrescricao, RegistroExercicioPrescrito } from '@academia/contracts';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';

import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildValidationPipe } from '../src/validation';

process.env.JWT_ACCESS_SECRET = 'prescricoes-e2e-' + 'x'.repeat(32);
process.env.DATABASE_URL ||= 'postgresql://academia:academia@localhost:5433/academia_db';

const rota = '/api/v1/prescricoes';
const prefixo = `prescricao-${randomUUID()}`;
interface Conta { id: string; token: string }

describe('Prescrições conectadas (PostgreSQL)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let personal: Conta;
  let aluno: Conta;
  let outroPersonal: Conta;
  let outroAluno: Conta;
  let cadastroSemPiloto: Conta;
  let vinculo: string;
  let outroVinculo: string;
  let vinculoSemPiloto: string;

  const supino = `${prefixo}-supino`;
  const remada = `${prefixo}-remada`;
  const corrida = `${prefixo}-corrida`;
  const apoio = `${prefixo}-apoio`;
  const personalizado = `${prefixo}-custom`;
  const removido = `${prefixo}-removido`;
  const dados = (overrides?: Partial<PublicarPrescricao>): PublicarPrescricao => ({
    id: randomUUID(), vinculoId: vinculo, nome: 'Ficha A', exercicioIds: [supino, corrida, apoio], ...overrides,
  });
  const get = (conta: Conta, path: string) => request(app.getHttpServer()).get(`${rota}${path}`).auth(conta.token, { type: 'bearer' });
  const post = (conta: Conta, path: string, body: object) =>
    request(app.getHttpServer()).post(`${rota}${path}`).auth(conta.token, { type: 'bearer' }).send(body);

  async function criarConta(nome: string, profissional = false, piloto = profissional) {
    const conta = await prisma.user.create({
      data: {
        email: `${prefixo}-${randomUUID()}@example.test`, password: randomUUID(), name: nome,
        cadastroProfissional: profissional ? { create: {
          nome: `${nome} CREF`, estado: 'APROVADO', numeroRegistro: '123G', conselhoRegional: 'CREF',
          aprovadoEm: new Date(), revisadoEm: new Date(), revisorId: 'revisor-e2e', validadeCip: new Date('2099-12-31'),
        } } : undefined,
        liberacoesPilotoProfissional: piloto ? { create: { concedidoEm: new Date(), concedidoPor: 'operador-e2e' } } : undefined,
      },
    });
    const token = app.get(JwtService).sign({ sub: conta.id, email: conta.email }, { secret: process.env.JWT_ACCESS_SECRET });
    return { id: conta.id, token };
  }

  async function criarVinculo(titular: Conta, destinatario: Conta) {
    const linha = await prisma.vinculoAcompanhamento.create({
      data: { personalId: titular.id, alunoId: destinatario.id, iniciadoEm: new Date() },
    });
    return linha.id;
  }

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = modulo.createNestApplication();
    app.useGlobalPipes(buildValidationPipe());
    app.setGlobalPrefix('api/v1');
    await app.init();
    prisma = app.get(PrismaService);
    personal = await criarConta('Personal', true);
    aluno = await criarConta('Aluno');
    outroPersonal = await criarConta('Outro personal', true);
    outroAluno = await criarConta('Outro aluno');
    cadastroSemPiloto = await criarConta('Personal sem piloto', true, false);
    vinculo = await criarVinculo(personal, aluno);
    outroVinculo = await criarVinculo(outroPersonal, aluno);
    vinculoSemPiloto = await criarVinculo(cadastroSemPiloto, aluno);
    const global = {
      category: 'Teste', groupMuscle: 'Teste', createdAt: '2026-01-01', updatedAt: '2026-01-01', isCustom: false,
    };
    await prisma.exercise.createMany({ data: [
      { ...global, id: supino, name: `${prefixo} Supino`, normalizedName: `${prefixo} supino` },
      { ...global, id: remada, name: `${prefixo} Remada`, normalizedName: `${prefixo} remada` },
      { ...global, id: corrida, name: `${prefixo} Corrida`, normalizedName: `${prefixo} corrida`, trackingType: 'cardio' },
      { ...global, id: apoio, name: `${prefixo} Apoio`, normalizedName: `${prefixo} apoio`, trackingType: 'reps_only' },
      { ...global, id: personalizado, name: `${prefixo} Custom`, normalizedName: `${prefixo} custom`, isCustom: true, userId: personal.id },
      { ...global, id: removido, name: `${prefixo} Removido`, normalizedName: `${prefixo} removido`, deletedAt: '2026-01-02' },
    ] });
  });

  afterAll(async () => {
    await prisma?.exercise.deleteMany({ where: { id: { startsWith: prefixo } } });
    await prisma?.user.deleteMany({ where: { email: { startsWith: prefixo } } });
    await app?.close();
  });

  it('oferece uma substituta por dia e vínculo e invalida propostas anteriores à indisponibilidade', async () => {
    const path = '/propostas-plano';
    const substituicoes = `${path}/substituicoes`;
    const [titular, segundoPersonal, estudante] = await Promise.all([
      criarConta('Titular da troca', true), criarConta('Personal de outro vínculo', true), criarConta('Aluno da troca'),
    ]);
    const [vinculoId, vinculoSecundario] = await Promise.all([
      criarVinculo(titular, estudante), criarVinculo(segundoPersonal, estudante),
    ]);
    const original = dados({ vinculoId, nome: 'Original' });
    const substituta = dados({ vinculoId, nome: 'Substituta' });
    const outraFicha = dados({ vinculoId: vinculoSecundario });
    await post(titular, '', original).expect(200);
    await post(titular, '', substituta).expect(200);
    await post(segundoPersonal, '', outraFicha).expect(200);
    const semana: DiaDaSemana[] = ['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom'];
    const proposta = { id: randomUUID(), vinculoId, dias: semana.map((dia) => ({ dia, prescricaoId: original.id })) };
    const troca = { id: randomUUID(), vinculoId, substituiPrescricaoId: original.id,
      dias: [{ dia: 'seg', prescricaoId: substituta.id }] };
    const aplicar = (id: string) => `${path}/${id}/aplicar`;
    await post(titular, path, proposta).expect(200);
    await post(titular, substituicoes, troca).expect(400);
    await post(estudante, `/${original.id}/arquivamento`, { arquivada: true }).expect(200);
    await post(estudante, aplicar(proposta.id), { dia: 'seg' }).expect(409);
    await post(titular, substituicoes, { ...troca, dias: [{ dia: 'seg', prescricaoId: outraFicha.id }] }).expect(400);
    await post(segundoPersonal, substituicoes, { ...troca, vinculoId: vinculoSecundario, dias: [{ dia: 'seg', prescricaoId: outraFicha.id }] }).expect(400);
    await post(titular, substituicoes, { ...troca, dias: [{ dia: 'seg', prescricaoId: null }] }).expect(400);
    await post(titular, substituicoes, troca).expect(200).expect(({ body }) => expect(body).toMatchObject(troca));
    await post(titular, substituicoes, { ...troca, id: randomUUID(), dias: [{ dia: 'ter', prescricaoId: substituta.id }] }).expect(200);
    await get(estudante, `${path}/recebidas`).expect(200).expect(({ body }) => expect(body).toMatchObject([{ id: proposta.id }]));
    await get(estudante, substituicoes).expect(200).expect(({ body }) => {
      expect(body).toHaveLength(2);
      expect(body).toContainEqual(expect.objectContaining({ id: troca.id }));
    });
    await get(outroAluno, substituicoes).expect(200, []);
    await post(outroAluno, aplicar(troca.id), { dia: 'seg' }).expect(404);
    await post(estudante, aplicar(troca.id), { dia: 'ter' }).expect(404);
    await post(estudante, aplicar(troca.id), { dia: 'seg' }).expect(200, {
      dia: 'seg', prescricaoId: substituta.id, nome: 'Substituta', substituiPrescricaoId: original.id,
    });
    await post(estudante, `/${original.id}/arquivamento`, { arquivada: false }).expect(200);
    await post(estudante, aplicar(proposta.id), { dia: 'seg' }).expect(409);
    const propostaNova = { ...proposta, id: randomUUID() };
    await post(titular, path, propostaNova).expect(200);
    await post(estudante, aplicar(propostaNova.id), { dia: 'seg' }).expect(200, {
      dia: 'seg', prescricaoId: original.id, nome: 'Original', estadoRev: 2,
    });
    await post(titular, `/${substituta.id}/retirar`, {}).expect(200);
    await post(estudante, aplicar(troca.id), { dia: 'seg' }).expect(409);
  });

  it('documenta o envio, a listagem e a aplicação de substituições no OpenAPI', () => {
    const { paths, components } = SwaggerModule.createDocument(app, new DocumentBuilder().addBearerAuth().build());
    const propostas = `${rota}/propostas-plano`;
    expect(paths[`${propostas}/substituicoes`]).toMatchObject({
      post: { security: [{ bearer: [] }], requestBody: { content: { 'application/json': {
        schema: { $ref: '#/components/schemas/EnviarSubstituicaoPlanoDto' },
      } } }, responses: { '400': { content: { 'application/json': { schema: { required: ['statusCode', 'message'] } } } } } },
      get: { security: [{ bearer: [] }], responses: { '200': { content: { 'application/json': {
        schema: { type: 'array', items: { $ref: '#/components/schemas/PropostaPlanoSemanalRecebidaDto' } },
      } } } } },
    });
    expect(components?.schemas?.EnviarSubstituicaoPlanoDto).toMatchObject({
      required: expect.arrayContaining(['id', 'vinculoId', 'substituiPrescricaoId', 'dias']), properties: {
        substituiPrescricaoId: { type: 'string', format: 'uuid' }, dias: { minItems: 1, maxItems: 1 },
      },
    });
    expect(paths[`${propostas}/{id}/aplicar`].post?.responses?.['200']).toMatchObject({
      content: { 'application/json': { schema: { $ref: '#/components/schemas/DiaPlanoAplicadoDto' } } },
    });
  });

  it('aceita o dia escolhido entre dois personais e valida o vínculo, a ficha e a versão da proposta', async () => {
    const path = '/propostas-plano';
    const dias: DiaDaSemana[] = ['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom'];
    const [titular, segundoPersonal, estudante] = await Promise.all([
      criarConta('Titular', true), criarConta('Segundo personal', true), criarConta('Estudante'),
    ]);
    const [vinculoTitular, vinculoSecundario] = await Promise.all([criarVinculo(titular, estudante), criarVinculo(segundoPersonal, estudante)]);
    const ficha = dados({ vinculoId: vinculoTitular, nome: 'Força' });
    const outraFicha = dados({ vinculoId: vinculoSecundario, nome: 'Mobilidade' });
    await post(titular, '', ficha).expect(200);
    await post(segundoPersonal, '', outraFicha).expect(200);
    const proposta = (prescricao: PublicarPrescricao): EnviarPropostaPlanoSemanal => ({
      id: randomUUID(), vinculoId: prescricao.vinculoId,
      dias: dias.map((dia) => ({ dia, prescricaoId: dia === 'seg' ? prescricao.id : null })),
    });
    const primeira = proposta(ficha);
    const segunda = proposta(outraFicha);
    const aplicar = (id: string) => `${path}/${id}/aplicar`;
    await request(app.getHttpServer()).post(`${rota}${path}`).send(primeira).expect(401);
    await request(app.getHttpServer()).get(`${rota}${path}/recebidas`).expect(401);
    await request(app.getHttpServer()).post(`${rota}${aplicar(primeira.id)}`).send({ dia: 'seg' }).expect(401);
    await post(estudante, path, primeira).expect(403);
    await post(cadastroSemPiloto, path, { ...primeira, vinculoId: vinculoSemPiloto }).expect(403);
    await post(segundoPersonal, path, primeira).expect(404);
    await post(titular, path, { ...segunda, vinculoId: vinculoTitular }).expect(400);
    await post(titular, path, { ...primeira, dias: primeira.dias.map(() => primeira.dias[0]) }).expect(400);
    await post(titular, path, { ...primeira, dias: [null, ...primeira.dias.slice(1)] }).expect(400);
    await post(titular, path, { ...primeira, dias: [{ dia: 'seg' }, ...primeira.dias.slice(1)] }).expect(400);
    const envios = await Promise.all([post(titular, path, primeira).expect(200), post(titular, path, primeira).expect(200)]);
    expect(envios[1].body).toEqual(envios[0].body);
    await post(titular, path, { ...primeira, dias: dias.map((dia) => ({ dia, prescricaoId: null })) }).expect(409);
    await post(segundoPersonal, path, segunda).expect(200);
    await get(estudante, `${path}/recebidas`).expect(200).expect(({ body }) => expect(body).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: primeira.id, nomePersonal: 'Titular CREF' }),
      expect.objectContaining({ id: segunda.id, nomePersonal: 'Segundo personal CREF' }),
    ])));
    await get(outroAluno, `${path}/recebidas`).expect(200, []);
    await post(outroAluno, aplicar(primeira.id), { dia: 'seg' }).expect(404);
    await post(titular, aplicar(primeira.id), { dia: 'seg' }).expect(404);
    await post(estudante, aplicar(primeira.id), { dia: 'domingo' }).expect(400);
    await post(estudante, aplicar(primeira.id), { dia: 'seg' }).expect(200, { dia: 'seg', prescricaoId: ficha.id, nome: 'Força' });
    await post(estudante, aplicar(segunda.id), { dia: 'seg' }).expect(200, { dia: 'seg', prescricaoId: outraFicha.id, nome: 'Mobilidade' });
    await post(estudante, aplicar(segunda.id), { dia: 'ter' }).expect(200, { dia: 'ter', prescricaoId: null, nome: null });

    await prisma.prescricao.update({ where: { id: outraFicha.id }, data: { arquivada: true } });
    await post(estudante, aplicar(segunda.id), { dia: 'seg' }).expect(409);
    await post(segundoPersonal, path, proposta(outraFicha)).expect(400);
    const nova = proposta(ficha);
    await post(titular, path, nova).expect(200);
    await post(estudante, aplicar(primeira.id), { dia: 'seg' }).expect(409);
    await request(app.getHttpServer()).post(`/api/v1/vinculos-acompanhamento/aluno/${vinculoTitular}/encerrar`)
      .auth(estudante.token, { type: 'bearer' }).expect(200);
    await post(titular, path, proposta(ficha)).expect(404);
    await post(estudante, aplicar(nova.id), { dia: 'ter' }).expect(404);
    await get(estudante, `${path}/recebidas`).expect(200).expect(({ body }) => expect(body).toMatchObject([{ id: segunda.id }]));
  });

  it('documenta os contratos de publicação e registro e exige autenticação', async () => {
    const { paths, components } = SwaggerModule.createDocument(app, new DocumentBuilder().addBearerAuth().build());
    expect(paths[rota].post).toMatchObject({
      security: [{ bearer: [] }],
      requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/PublicarPrescricaoDto' } } } },
      responses: { '200': { content: { 'application/json': { schema: { $ref: '#/components/schemas/PrescricaoRecebidaDto' } } } } },
    });
    expect(paths[`${rota}/sessoes/{id}/concluir`].post?.responses?.['400']).toMatchObject({
      content: { 'application/json': { schema: { required: ['statusCode', 'message'] } } },
    });
    expect(components?.schemas?.ConcluirSessaoPrescritaDto).toMatchObject({
      properties: { registros: { items: { $ref: '#/components/schemas/RegistroExercicioPrescritoDto' } } },
    });
    expect(paths[`${rota}/vinculos/{id}/resumo`].get).toMatchObject({
      security: [{ bearer: [] }],
      responses: { '200': { content: { 'application/json': { schema: { $ref: '#/components/schemas/ResumoAcompanhamentoDto' } } } } },
    });
    await request(app.getHttpServer()).get(rota).expect(401);
  });

  it('resume a última proposta e as cargas de sessões concluídas nas próprias fichas do vínculo', async () => {
    const [responsavel, segundo, acompanhado] = await Promise.all([
      criarConta('Responsável pelo resumo', true), criarConta('Segundo responsável', true), criarConta('Acompanhado'),
    ]);
    const [vinculoPrincipal, vinculoSegundo] = await Promise.all([
      criarVinculo(responsavel, acompanhado), criarVinculo(segundo, acompanhado),
    ]);
    const resumo = `/vinculos/${vinculoPrincipal}/resumo`;
    const outroResumo = `/vinculos/${vinculoSegundo}/resumo`;
    const vazio = { treinosPrevistos: null, treinosRealizados: 0, ultimaSessao: null, evolucao: [] };
    await request(app.getHttpServer()).get(`${rota}${resumo}`).expect(401);
    await get(acompanhado, resumo).expect(403);
    await get(segundo, resumo).expect(404);
    await get(responsavel, outroResumo).expect(404);
    await get(cadastroSemPiloto, `/vinculos/${vinculoSemPiloto}/resumo`).expect(403);
    await get(responsavel, '/vinculos/invalid/resumo').expect(400);
    await get(responsavel, resumo).expect('Cache-Control', 'no-store').expect(200, vazio);
    await get(segundo, outroResumo).expect(200, vazio);

    const ficha = dados({ vinculoId: vinculoPrincipal, nome: 'Força inicial', exercicioIds: [supino, corrida, apoio, remada] });
    const segundaFicha = dados({ vinculoId: vinculoPrincipal, nome: 'Força complementar' });
    const outraFicha = dados({ vinculoId: vinculoSegundo, nome: 'Treino do outro personal' });
    await post(responsavel, '', ficha).expect(200);
    await post(responsavel, '', segundaFicha).expect(200);
    await post(segundo, '', outraFicha).expect(200);
    const dias: DiaDaSemana[] = ['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom'];
    const proposta = ({ id, vinculoId }: PublicarPrescricao, treinos: DiaDaSemana[]) => ({
      id: randomUUID(), vinculoId, dias: dias.map((dia) => ({ dia, prescricaoId: treinos.includes(dia) ? id : null })),
    });
    await post(responsavel, '/propostas-plano', proposta(ficha, ['seg', 'ter', 'qua', 'qui'])).expect(200);
    await post(responsavel, '/propostas-plano', proposta(ficha, ['seg', 'sex'])).expect(200);
    await post(segundo, '/propostas-plano', proposta(outraFicha, [])).expect(200);

    const sincronizar = (f: PublicarPrescricao, dia: string, registros: RegistroExercicioPrescrito[]) => {
      const sessao = {
        id: randomUUID(), versao: 1, iniciadaEm: `2026-11-${dia}T13:00:00.000Z`,
        concluidaEm: `2026-11-${dia}T14:00:00.000Z`, registros,
      };
      return { sessao, enviar: () => post(acompanhado, `/${f.id}/sessoes/sincronizar`, sessao).expect(200) };
    };
    const recente = sincronizar(ficha, '22', [
      { exercicioId: supino, repeticoes: 10, cargaKg: 42.5 },
      { exercicioId: supino, repeticoes: 10, cargaKg: 35 },
      { exercicioId: corrida, duracaoSegundos: 120 },
      { exercicioId: apoio, repeticoes: 20 },
      { exercicioId: remada, repeticoes: 8, cargaKg: 20 },
    ]);
    const antiga = sincronizar(segundaFicha, '20', [{ exercicioId: supino, repeticoes: 10, cargaKg: 0 }]);
    const externa = sincronizar(outraFicha, '23', [{ exercicioId: supino, repeticoes: 10, cargaKg: 90 }]);
    await recente.enviar();
    await antiga.enviar();
    await antiga.enviar();
    await externa.enviar();
    await post(responsavel, `/${ficha.id}/versoes`, {
      versaoBase: 1, nome: 'Força atualizada', exercicioIds: [supino],
    }).expect(200);
    await post(acompanhado, `/${ficha.id}/sessoes`, { id: randomUUID() }).expect(200);

    await post(acompanhado, `/${ficha.id}/arquivamento`, { arquivada: true }).expect(200);
    await post(responsavel, '/propostas-plano/substituicoes', {
      id: randomUUID(),
      vinculoId: vinculoPrincipal,
      substituiPrescricaoId: ficha.id,
      dias: [{ dia: 'seg', prescricaoId: segundaFicha.id }],
    }).expect(200);

    const carga = ({ id, concluidaEm }: typeof recente.sessao, cargaMaximaKg: number) => ({
      sessaoId: id, concluidaEm, cargaMaximaKg,
    });
    const supinoComCargas = (cargas: ReturnType<typeof carga>[]) => ({ exercicioId: supino, nome: `${prefixo} Supino`, cargas });
    await get(responsavel, resumo).expect(200, {
      treinosPrevistos: 2,
      treinosRealizados: 2,
      ultimaSessao: { id: recente.sessao.id, nomeFicha: ficha.nome, concluidaEm: recente.sessao.concluidaEm },
      evolucao: [
        supinoComCargas([carga(antiga.sessao, 0), carga(recente.sessao, 42.5)]),
        { exercicioId: remada, nome: `${prefixo} Remada`, cargas: [carga(recente.sessao, 20)] },
      ],
    });
    const resumoExterno = {
      treinosPrevistos: 0,
      treinosRealizados: 1,
      ultimaSessao: { id: externa.sessao.id, nomeFicha: outraFicha.nome, concluidaEm: externa.sessao.concluidaEm },
      evolucao: [supinoComCargas([carga(externa.sessao, 90)])],
    };
    await get(segundo, outroResumo).expect(200, resumoExterno);

    const meuVinculo = await criarVinculo(responsavel, outroAluno);
    await get(responsavel, `/vinculos/${meuVinculo}/resumo`).expect(200, vazio);
    await request(app.getHttpServer()).post(`/api/v1/vinculos-acompanhamento/aluno/${vinculoPrincipal}/encerrar`)
      .auth(acompanhado.token, { type: 'bearer' }).expect(200);
    await get(responsavel, resumo).expect(404);
    await get(segundo, outroResumo).expect(200, resumoExterno);
  });

  it('valida o catálogo global, a habilitação e o vínculo, e publica uma vez sob repetição concorrente', async () => {
    const { body: catalogo } = await get(personal, `/catalogo?busca=${prefixo}`).expect(200);
    expect(catalogo.map((x: { id: string }) => x.id)).toEqual([apoio, corrida, personalizado, remada, supino]);
    expect((await get(personal, '/vinculos-publicaveis').expect(200)).body).toEqual([
      expect.objectContaining({ id: vinculo, aluno: { id: aluno.id, nome: 'Aluno' } }),
    ]);
    await get(cadastroSemPiloto, '/vinculos-publicaveis').expect(200, []);
    await post(cadastroSemPiloto, '', dados({ vinculoId: vinculoSemPiloto })).expect(403);
    await post(outroPersonal, '', dados()).expect(404);
    for (const exercicioId of [removido, 'inexistente']) {
      const invalida = dados({ exercicioIds: [supino, exercicioId] });
      await post(personal, '', invalida).expect(400);
      expect(await prisma.prescricao.findUnique({ where: { id: invalida.id } })).toBeNull();
    }
    await post(personal, '', dados({ exercicioIds: [supino, supino] })).expect(400);
    await post(personal, '', { ...dados(), alunoId: outroAluno.id }).expect(400);

    const publicar = dados({ id: '019b40b5-47bd-7946-952d-019a69bb7ea4', nome: '  Ficha A  ' });
    const [primeira, segunda] = await Promise.all([post(personal, '', publicar).expect(200), post(personal, '', publicar).expect(200)]);
    expect(segunda.body).toEqual(primeira.body);
    expect(primeira.body).toMatchObject({
      id: publicar.id, nome: 'Ficha A', vinculoId: vinculo, versao: 1,
      autor: { id: personal.id, nome: 'Personal CREF' },
      aluno: { id: aluno.id, nome: 'Aluno' },
      exercicios: [{ id: supino, tipo: 'reps_load' }, { id: corrida, tipo: 'cardio' }, { id: apoio, tipo: 'reps_only' }],
    });
    await post(personal, '', { ...publicar, nome: 'Outra ficha' }).expect(409);
    await get(aluno, '').expect(200).expect(({ body }) => expect(body).toContainEqual(primeira.body));
    await get(personal, `/vinculos/${vinculo}`).expect(200).expect(({ body }) => expect(body).toContainEqual(primeira.body));
    await get(outroPersonal, `/vinculos/${vinculo}`).expect(404);
    await get(outroPersonal, `/vinculos/${outroVinculo}`).expect(200, []);
  });

  it('preserva a versão iniciada, valida o registro pelas séries e isola os dados de outro vínculo', async () => {
    const publicar = dados();
    const { body: ficha } = await post(personal, '', publicar).expect(200);
    const path = `/${ficha.id}/sessoes`;
    const id = randomUUID();
    const conc = `/sessoes/${id}/concluir`;
    const registros: RegistroExercicioPrescrito[] = [
      { exercicioId: supino, repeticoes: 12, cargaKg: 8.5 },
      { exercicioId: supino, repeticoes: 10, cargaKg: 10 },
      { exercicioId: corrida, duracaoSegundos: 60 },
      { exercicioId: apoio, repeticoes: 20 },
    ];

    await get(personal, `/${ficha.id}`).expect(200, ficha);
    await post(personal, path, { id }).expect(404);
    for (const conta of [outroPersonal, outroAluno]) {
      await get(conta, `/${ficha.id}`).expect(404);
      await get(conta, path).expect(404);
      await post(conta, path, { id }).expect(404);
    }

    const inicios = await Promise.all([post(aluno, path, { id }).expect(200), post(aluno, path, { id }).expect(200)]);
    expect(inicios[1].body).toEqual(inicios[0].body);
    expect(inicios[0].body).toMatchObject({ id, ficha, concluidaEm: null, registros: [] });
    await post(aluno, path, { id: randomUUID() }).expect(409);

    await prisma.versaoPrescricao.create({ data: {
      prescricaoId: ficha.id, numero: 2, nome: 'Segunda versão',
      exercicios: { create: { exercicioId: apoio, nome: 'Novo apoio', ordem: 0, tipo: 'reps_only' } },
    } });
    await prisma.exercise.update({ where: { id: supino }, data: { name: 'Nome atual do catálogo' } });
    await get(aluno, `/${ficha.id}`).expect(200).expect(({ body }) => expect(body.versao).toBe(2));
    await get(aluno, path).expect(200, [inicios[0].body]);
    for (const conta of [personal, outroPersonal, outroAluno]) await post(conta, conc, { registros }).expect(404);
    for (const invalido of [
      { exercicioId: removido, repeticoes: 5 }, { exercicioId: corrida, repeticoes: 4 },
      { exercicioId: apoio, repeticoes: 4, cargaKg: 1 }, { exercicioId: supino, repeticoes: null },
    ]) await post(aluno, conc, { registros: [invalido] }).expect(400);
    await post(aluno, conc, { registros: [null] }).expect(400);
    const conclusoes = await Promise.all([post(aluno, conc, { registros }).expect(200), post(aluno, conc, { registros }).expect(200)]);
    expect(conclusoes[1].body).toEqual(conclusoes[0].body);
    expect(conclusoes[0].body).toMatchObject({ ficha, concluidaEm: expect.any(String), registros: expect.arrayContaining(registros) });
    expect(conclusoes[0].body.registros).toHaveLength(4);
    await post(aluno, conc, { registros: [{ exercicioId: apoio, repeticoes: 5 }] }).expect(409);
    await get(personal, path).expect(200, [conclusoes[0].body]);
    await get(outroPersonal, path).expect(404);
    await post(aluno, path, { id }).expect(200, conclusoes[0].body);
    await post(aluno, path, { id: randomUUID() }).expect(200)
      .expect(({ body }) => expect(body.ficha).toMatchObject({ versao: 2, exercicios: [{ id: apoio, nome: 'Novo apoio' }] }));
  });

  it('sincroniza uma sessão offline na versão usada e deduplica reenvios simultâneos', async () => {
    const publicar = dados();
    const { body: ficha } = await post(personal, '', publicar).expect(200);
    await prisma.versaoPrescricao.create({ data: {
      prescricaoId: publicar.id, numero: 2, nome: 'Versão nova',
      exercicios: { create: { exercicioId: apoio, nome: 'Apoio', ordem: 0, tipo: 'reps_only' } },
    } });
    const caminho = `/${publicar.id}/sessoes`;
    const sincronizar = `${caminho}/sincronizar`;
    const dadosLocais = {
      id: randomUUID(), versao: 1, iniciadaEm: '2026-11-28T15:00:00.000Z', concluidaEm: '2026-11-28T15:30:00.000Z',
      registros: [{ exercicioId: supino, repeticoes: 8 }],
    };
    await post(outroAluno, sincronizar, dadosLocais).expect(404);
    await post(aluno, sincronizar, { ...dadosLocais, versao: 99 }).expect(404);
    await post(aluno, sincronizar, { ...dadosLocais, registros: [{ exercicioId: corrida, repeticoes: 8 }] }).expect(400);
    expect(await prisma.sessaoPrescrita.findUnique({ where: { id: dadosLocais.id } })).toBeNull();

    const ativa = randomUUID();
    await post(aluno, caminho, { id: ativa, versao: 2 }).expect(200);
    const enviar = () => post(aluno, sincronizar, dadosLocais).expect(200);
    const [primeira, repetida] = await Promise.all([enviar(), enviar()]);
    expect(primeira.body).toMatchObject({
      id: dadosLocais.id, ficha, registros: dadosLocais.registros,
      iniciadaEm: dadosLocais.iniciadaEm, concluidaEm: dadosLocais.concluidaEm,
    });
    expect(repetida.body).toEqual(primeira.body);
    await post(aluno, sincronizar, { ...dadosLocais, concluidaEm: '2026-11-28T16:00:00.000Z' }).expect(409);
    await get(aluno, caminho).expect(200).expect(({ body }) => {
      expect(body).toHaveLength(2);
      expect(body).toContainEqual(primeira.body);
      expect(body).toContainEqual(expect.objectContaining({ id: ativa, concluidaEm: null }));
    });
  });

  it('publica novas versões sem alterar sessões abertas nem restaurar o arquivamento do aluno', async () => {
    const publicacao = dados();
    await post(personal, '', publicacao).expect(200);
    const path = `/${publicacao.id}`;
    const id = randomUUID();
    await post(aluno, `${path}/sessoes`, { id }).expect(200);
    await post(aluno, `${path}/arquivamento`, { arquivada: true }).expect(200);
    const nova = { versaoBase: 1, nome: 'Ficha revisada', exercicioIds: [apoio] };
    await post(outroPersonal, `${path}/versoes`, nova).expect(404);
    await post(aluno, `${path}/versoes`, nova).expect(404);
    const publicar = () => post(personal, `${path}/versoes`, nova).expect(200);
    const [publicada, repetida] = await Promise.all([publicar(), publicar()]);
    expect(repetida.body).toEqual(publicada.body);
    await post(personal, `${path}/versoes`, { ...nova, nome: 'Edição desatualizada' }).expect(409);
    await get(aluno, path).expect(200).expect(({ body }) => {
      expect(body).toMatchObject({ versao: 2, arquivada: true, exercicios: [{ id: apoio }] });
    });
    await post(aluno, `/sessoes/${id}/concluir`, { registros: [{ exercicioId: supino, repeticoes: 8 }] }).expect(200)
      .expect(({ body }) => expect(body.ficha.versao).toBe(1));
    await post(aluno, `${path}/sessoes`, { id: randomUUID() }).expect(409);
    await post(aluno, `${path}/arquivamento`, { arquivada: false }).expect(200);
    await post(aluno, `${path}/sessoes`, { id: randomUUID() }).expect(200)
      .expect(({ body }) => expect(body.ficha.versao).toBe(2));
  });

  it('retira a ficha, protege novos inícios e mantém a conclusão de sessões em andamento ou offline', async () => {
    const publicacao = dados();
    await post(personal, '', publicacao).expect(200);
    const path = `/${publicacao.id}`;
    const id = randomUUID();
    await post(aluno, `${path}/sessoes`, { id }).expect(200);
    await post(outroPersonal, `${path}/retirar`, {}).expect(404);
    const { body: retirada } = await post(personal, `${path}/retirar`, {}).expect(200);
    expect(retirada.retiradaEm).toEqual(expect.any(String));
    await post(personal, `${path}/retirar`, {}).expect(200, retirada);
    await get(aluno, path).expect(200, retirada);
    await post(aluno, `${path}/arquivamento`, { arquivada: false }).expect(409);
    const versao = { versaoBase: 1, nome: 'Ficha revisada', exercicioIds: [apoio] };
    await post(personal, `${path}/versoes`, versao).expect(409);
    const registros = [{ exercicioId: supino, repeticoes: 8 }];
    await post(aluno, `/sessoes/${id}/concluir`, { registros }).expect(200);
    await post(aluno, `${path}/sessoes`, { id: randomUUID() }).expect(409);
    await post(aluno, `${path}/sessoes/sincronizar`, {
      id: randomUUID(), versao: 1, iniciadaEm: '2026-11-28T15:00:00.000Z', concluidaEm: '2026-11-28T15:30:00.000Z', registros,
    }).expect(200);
    await get(aluno, `${path}/sessoes`).expect(200).expect(({ body }) => expect(body).toHaveLength(2));
  });

  it('individualiza recomendações do mesmo modelo e preserva a prescrição do outro aluno', async () => {
    const autor = await criarConta('Personal dos modelos', true);
    const vinculoA = await criarVinculo(autor, aluno);
    const vinculoB = await criarVinculo(autor, outroAluno);
    const exercicioIds = [supino, corrida];
    const modelo = [{ exercicioId: supino, series: 3, repeticoes: 8, cargaKg: 10, descansoSegundos: 60 },
      { exercicioId: corrida, duracaoSegundos: 300 }];
    const fichaA = { ...dados({ vinculoId: vinculoA, exercicioIds }), recomendacoes: modelo };
    const fichaB = { ...dados({ vinculoId: vinculoB, exercicioIds }), recomendacoes: [
      { ...modelo[0], cargaKg: 15 }, modelo[1],
    ] };
    const invalida = { ...fichaA, recomendacoes: [{ exercicioId: corrida, repeticoes: 8 }] };
    await post(autor, '', invalida).expect(400);
    await post(autor, '', { ...fichaA, recomendacoes: [{ exercicioId: apoio, series: 3 }] }).expect(400);
    const original = await post(autor, '', fichaA).expect(200);
    await post(autor, '', fichaA).expect(200, original.body);
    const outra = await post(autor, '', fichaB).expect(200);
    expect(original.body.exercicios[0].recomendacao.cargaKg).toBe(10);
    expect(outra.body.exercicios[0].recomendacao.cargaKg).toBe(15);
    const atualizacao = {
      versaoBase: 1, nome: fichaA.nome, exercicioIds,
      recomendacoes: [{ ...modelo[0], cargaKg: 12 }, modelo[1]],
    };
    const revisada = await post(autor, `/${fichaA.id}/versoes`, atualizacao).expect(200);
    await post(autor, `/${fichaA.id}/versoes`, atualizacao).expect(200, revisada.body);
    expect(revisada.body.exercicios[0].recomendacao.cargaKg).toBe(12);
    await get(outroAluno, `/${fichaB.id}`).expect(200, outra.body);
  });

  it('preserva instruções e mídia da versão após o vínculo, com acesso restrito ao seu aluno', async () => {
    const autor = await criarConta('Autor da mídia', true);
    const idVinculo = await criarVinculo(autor, aluno);
    const proprio = `${prefixo}-midia-propria`;
    const externo = `${prefixo}-midia-externa`;
    const base = {
      userId: autor.id, isCustom: true, category: 'Teste', groupMuscle: 'Teste', createdAt: '2026-01-01', updatedAt: '2026-01-01',
    };
    await prisma.exercise.createMany({ data: [
      { ...base, id: proprio, name: 'Remada particular', normalizedName: proprio },
      { ...base, id: externo, name: 'Flexão particular', normalizedName: externo, mediaOnline: 'https://example.test/video.mp4' },
    ] });
    await get(autor, '/catalogo?busca=Remada').expect(200).expect(({ body }) => {
      expect(body).toContainEqual(expect.objectContaining({ id: proprio, proprio: true }));
    });
    await get(outroPersonal, '/catalogo?busca=Remada').expect(200).expect(({ body }) => {
      expect(body).not.toContainEqual(expect.objectContaining({ id: proprio }));
    });
    await post(personal, '', dados({ exercicioIds: [proprio] })).expect(400);

    const imagem = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=', 'base64');
    const enviar = (conta: Conta, arquivo: Buffer = imagem) => request(app.getHttpServer())
      .post(`${rota}/catalogo/${proprio}/midia`).auth(conta.token, { type: 'bearer' })
      .attach('midia', arquivo, { filename: 'demonstracao.png', contentType: 'image/png' });
    await enviar(outroPersonal).expect(404);
    await enviar(autor, Buffer.from('<html>arquivo inválido</html>')).expect(400);
    const { body: midia } = await enviar(autor).expect(200);
    await enviar(autor).expect(200, midia);
    const publicar = {
      ...dados({ vinculoId: idVinculo, exercicioIds: [proprio, externo] }),
      detalhesExercicios: [{ exercicioId: proprio, instrucoes: 'Apoie as costas.', midiaId: midia.id }],
    };
    await post(autor, '', { ...publicar, exercicioIds: [externo], detalhesExercicios: [
      { exercicioId: externo, midiaId: midia.id },
    ] }).expect(400);
    const { body: ficha } = await post(autor, '', publicar).expect(200);
    expect(ficha.exercicios).toMatchObject([{ proprio: true, instrucoes: 'Apoie as costas.', temMidia: true }, { proprio: true, temMidia: true }]);
    expect(ficha.exercicios[0]).not.toHaveProperty('midiaId');
    const caminho = `/${ficha.id}/versoes/1/exercicios`;
    await get(outroAluno, `${caminho}/${proprio}/midia`).expect(404);
    await get(outroPersonal, `${caminho}/${externo}/midia`).expect(404);
    await get(aluno, `${caminho}/${proprio}/midia`).expect(200).expect('Content-Type', /image\/png/)
      .expect('Cache-Control', 'private, no-store').expect(({ body }) => expect(body).toEqual(imagem));
    await prisma.exercise.update({ where: { id: externo }, data: { deletedAt: '2026-12-01', mediaOnline: null } });
    await request(app.getHttpServer()).post(`/api/v1/vinculos-acompanhamento/personal/${idVinculo}/encerrar`)
      .auth(autor.token, { type: 'bearer' }).expect(200);
    await get(autor, `${caminho}/${proprio}/midia`).expect(404);
    await get(aluno, `/${ficha.id}`).expect(200, ficha);
    await get(aluno, `${caminho}/${proprio}/midia`).expect(200).expect(({ body }) => expect(body).toEqual(imagem));
    await get(aluno, `${caminho}/${externo}/midia`).expect(200, { url: 'https://example.test/video.mp4' });
  });

  it('mantém consulta no piloto durante revalidação e preserva o acesso do aluno após encerramento', async () => {
    const habilitado = await criarConta('Titular', true);
    const idVinculo = await criarVinculo(habilitado, aluno);
    const publicar = dados({ vinculoId: idVinculo });
    const { body: ficha } = await post(habilitado, '', publicar).expect(200);
    await prisma.cadastroProfissional.update({ where: { userId: habilitado.id }, data: { validadeCip: new Date('2000-01-01') } });
    await post(habilitado, '', dados({ vinculoId: idVinculo })).expect(403);
    await get(habilitado, `/${ficha.id}`).expect(200, ficha);
    await prisma.liberacaoPilotoProfissional.updateMany({
      where: { userId: habilitado.id }, data: { revogadoEm: new Date(), revogadoPor: 'operador-e2e' },
    });
    await get(habilitado, `/${ficha.id}`).expect(404);
    await prisma.liberacaoPilotoProfissional.create({
      data: { userId: habilitado.id, concedidoEm: new Date(), concedidoPor: 'operador-e2e' },
    });
    await prisma.cadastroProfissional.update({ where: { userId: habilitado.id }, data: { validadeCip: new Date('2099-12-31') } });
    await prisma.vinculoAcompanhamento.update({ where: { id: idVinculo }, data: { encerradoEm: new Date() } });
    await criarVinculo(habilitado, aluno);
    await post(habilitado, '', dados({ vinculoId: idVinculo })).expect(404);
    await get(habilitado, `/${ficha.id}`).expect(404);
    await get(habilitado, `/${ficha.id}/sessoes`).expect(404);
    await get(aluno, `/${ficha.id}`).expect(200, ficha);
    const id = randomUUID();
    await post(aluno, `/${ficha.id}/sessoes`, { id }).expect(200);
    await post(aluno, `/sessoes/${id}/concluir`, { registros: [{ exercicioId: supino, repeticoes: 3 }] }).expect(200);
  });

  it('aguarda a atualização concorrente de encerramento e reavalia se o vínculo está ativo', async () => {
    const idVinculo = await criarVinculo(personal, outroAluno);
    const publicar = dados({ vinculoId: idVinculo });
    let resposta!: Promise<request.Response>;
    await prisma.$transaction(async (tx) => {
      await tx.vinculoAcompanhamento.update({ where: { id: idVinculo }, data: { encerradoEm: new Date() } });
      resposta = post(personal, '', publicar).then((res) => res);
      let bloqueada = false;
      for (let i = 0; i < 80 && !bloqueada; i++) {
        const [estado] = await prisma.$queryRaw<{ ativa: boolean }[]>`
          SELECT EXISTS(
            SELECT 1 FROM pg_stat_activity
            WHERE wait_event_type = 'Lock' AND query LIKE '%vinculos_acompanhamento%FOR SHARE%'
          ) AS ativa`;
        bloqueada = estado.ativa;
        if (!bloqueada) await setTimeout(25);
      }
      expect(bloqueada).toBe(true);
    });
    expect((await resposta).status).toBe(404);
    expect(await prisma.prescricao.findUnique({ where: { id: publicar.id } })).toBeNull();
  });

  it('conclui a publicação que reservou o vínculo antes de efetivar o encerramento pelo aluno', async () => {
    const participante = await criarConta('Aluno da publicação concorrente');
    const idVinculo = await criarVinculo(personal, participante);
    const publicar = dados({ vinculoId: idVinculo });
    const desfazerReserva = new Error('Desfazer a reserva sintética da chave da prescrição');
    const bloqueadoPor = async (bloqueador: number, consulta: string) => {
      const limite = Date.now() + 2_000;
      while (Date.now() < limite) {
        const [bloqueado] = await prisma.$queryRaw<{ pid: number }[]>`
          SELECT pid FROM pg_stat_activity
          WHERE ${bloqueador}::int = ANY(pg_blocking_pids(pid)) AND query LIKE ${consulta}`;
        if (bloqueado) return bloqueado.pid;
        await setTimeout(20);
      }
      throw new Error(`Nenhuma transação bloqueada para ${consulta}`);
    };
    let publicacao: Promise<request.Response> | undefined;
    let encerramento: Promise<request.Response> | undefined;
    try {
      await expect(prisma.$transaction(async (tx) => {
        const [{ pid }] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
        // A chave ainda sem commit bloqueia a inserção da API depois que o gate já reservou o vínculo.
        await tx.prescricao.create({ data: { id: publicar.id, vinculoId: idVinculo, nomeAutor: 'Reserva sintética' } });
        publicacao = post(personal, '', publicar).then((res) => res);
        const publicador = await bloqueadoPor(pid, '%INSERT%prescricoes%');
        encerramento = request(app.getHttpServer()).post(`/api/v1/vinculos-acompanhamento/aluno/${idVinculo}/encerrar`)
          .auth(participante.token, { type: 'bearer' }).then((res) => res);
        await bloqueadoPor(publicador, '%vinculos_acompanhamento%FOR NO KEY UPDATE%');
        throw desfazerReserva;
      }, { timeout: 12_000 })).rejects.toBe(desfazerReserva);
    } finally {
      await Promise.allSettled([publicacao, encerramento]);
    }
    expect(await publicacao).toMatchObject({ status: 200, body: { id: publicar.id, vinculoId: idVinculo } });
    expect(await encerramento).toMatchObject({ status: 200, body: { estado: 'encerrado', encerradoPor: 'aluno' } });
    await get(personal, `/${publicar.id}`).expect(404);
    await get(participante, `/${publicar.id}`).expect(200);
    await post(personal, '', publicar).expect(404);
  });

  it('mantém o treino próprio e a sessão própria no fluxo por conta', async () => {
    const treinoId = randomUUID();
    const sessaoId = randomUUID();
    const timestamp = new Date().toISOString();
    const changes = {
      exercises: [], treinoExercicios: [], sessaoExercicios: [],
      seriesRegistradas: [], serieSegmentos: [], registrosPeso: [], userSettings: [],
      treinos: [{
        id: treinoId, name: 'Treino próprio', objetivo: null, createdAt: timestamp, updatedAt: timestamp, deletedAt: null,
      }],
      sessaoTreinos: [{
        id: sessaoId, treinoId, treinoNomeSnapshot: 'Treino próprio', dataHoraInicio: timestamp, dataHoraFim: timestamp,
        status: 'finalizada', arquivado: false, createdAt: timestamp, updatedAt: timestamp, deletedAt: null,
      }],
    };
    const sync = (conta: Conta) => request(app.getHttpServer()).post('/api/v1/sync').auth(conta.token, { type: 'bearer' });
    await sync(aluno).send({ since: null, changes }).expect(201);
    const pull = { since: null, changes: { ...changes, treinos: [], sessaoTreinos: [] } };
    const { body: alunoSync } = await sync(aluno).send(pull).expect(201);
    const { body: personalSync } = await sync(personal).send(pull).expect(201);
    expect(alunoSync.serverChanges.treinos).toEqual([expect.objectContaining({ id: treinoId })]);
    expect(alunoSync.serverChanges.sessaoTreinos).toEqual([expect.objectContaining({ id: sessaoId, treinoId })]);
    expect(personalSync.serverChanges.treinos).toEqual([]);
    expect(personalSync.serverChanges.sessaoTreinos).toEqual([]);
    await get(aluno, `/${treinoId}/sessoes`).expect(404);
  });
});
