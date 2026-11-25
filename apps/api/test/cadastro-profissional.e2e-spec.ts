import { randomUUID } from 'node:crypto';

import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';

import { AppModule } from '../src/app.module';
import { AuthService } from '../src/auth/auth.service';
import { CadastroProfissionalService } from '../src/cadastro-profissional/cadastro-profissional.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildValidationPipe } from '../src/validation';

process.env.JWT_ACCESS_SECRET = randomUUID().repeat(2);
process.env.DATABASE_URL ||= 'postgresql://academia:academia@localhost:5433/academia_db';

const cadastro = '/api/v1/cadastro-profissional';
const revisao = `${cadastro}/revisao`;
const dados = { nome: '  Rosa de Teste  ', numeroRegistro: ' 000123-G/SP ', conselhoRegional: ' CREF4/SP ' };
interface Conta { id: string; token: string }

describe('Cadastro profissional (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let profissional: CadastroProfissionalService;
  let titular: Conta;
  let outraConta: Conta;
  let revisora: Conta;
  let segundoRevisor: Conta;
  const contas: string[] = [];
  const revisoresAnteriores = process.env.CADASTRO_PROFISSIONAL_REVISORES;

  async function criarConta(): Promise<Conta> {
    const email = `cref-${randomUUID()}@test.local`;
    const { id } = await prisma.user.create({ data: { email, password: randomUUID() } });
    contas.push(id);
    const { accessToken } = await app.get(AuthService).login(id, email);
    return { id, token: `Bearer ${accessToken}` };
  }

  function get(path: string, conta: Conta) {
    return request(app.getHttpServer()).get(path).set('Authorization', conta.token);
  }

  function post(path: string, conta: Conta) {
    return request(app.getHttpServer()).post(path).set('Authorization', conta.token);
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(buildValidationPipe());
    await app.init();
    prisma = app.get(PrismaService);
    profissional = app.get(CadastroProfissionalService);
    [titular, outraConta, revisora, segundoRevisor] = await Promise.all([
      criarConta(), criarConta(), criarConta(), criarConta(),
    ]);
  });

  beforeEach(() => {
    process.env.CADASTRO_PROFISSIONAL_REVISORES = ` ${revisora.id}, ${segundoRevisor.id} `;
  });

  afterEach(async () => {
    await prisma?.cadastroProfissional.deleteMany({ where: { userId: { in: contas } } });
  });

  afterAll(async () => {
    if (revisoresAnteriores === undefined) delete process.env.CADASTRO_PROFISSIONAL_REVISORES;
    else process.env.CADASTRO_PROFISSIONAL_REVISORES = revisoresAnteriores;
    await prisma?.user.deleteMany({ where: { id: { in: contas } } });
    await app?.close();
  });

  it('exige autenticação, limita a consulta ao titular e mantém os treinos disponíveis', async () => {
    await request(app.getHttpServer()).get(cadastro).expect(401);
    await request(app.getHttpServer()).post(cadastro).send(dados).expect(401);
    await request(app.getHttpServer()).get(revisao).expect(401);
    await request(app.getHttpServer()).post(`${revisao}/${randomUUID()}`).send({ resultado: 'APROVADO' }).expect(401);

    await get(cadastro, titular).expect(200, { pedido: null });
    await expect(profissional.exigirAprovacao(titular.id)).rejects.toMatchObject({ status: 403 });
    const pedido = (await post(cadastro, titular).send(dados).expect(201).expect('Cache-Control', 'no-store')).body;
    expect(pedido).toMatchObject({
      nome: 'Rosa de Teste', numeroRegistro: '000123-G/SP', conselhoRegional: 'CREF4/SP',
      estado: 'PENDENTE', solicitadoEm: expect.any(String), revisadoEm: null,
    });
    expect(pedido).not.toHaveProperty('userId');
    await get(cadastro, titular).expect(200, { pedido });
    await get(`${cadastro}?userId=${titular.id}&id=${pedido.id}`, outraConta).expect(200, { pedido: null });
    await get(cadastro, revisora).expect(200, { pedido: null });
    await get(`${cadastro}/${pedido.id}`, outraConta).expect(404);
    await expect(profissional.estaAprovado(titular.id)).resolves.toBe(false);
    await get('/api/v1/treinos', titular).expect(200);
  });

  it('valida os dados e aceita um só primeiro pedido para envios simultâneos', async () => {
    await post(cadastro, titular).send({ ...dados, nome: '   ' }).expect(400);
    await post(cadastro, titular).send({ ...dados, numeroRegistro: 'AB-SP' }).expect(400);
    await post(cadastro, titular).send({ ...dados, conselhoRegional: 4 }).expect(400);
    await post(cadastro, titular).send({ ...dados, userId: outraConta.id, estado: 'APROVADO' }).expect(400);

    const respostas = await Promise.all([
      post(cadastro, titular).send(dados),
      post(cadastro, titular).send({ ...dados, nome: 'Outro Nome' }),
    ]);
    expect(respostas.map((res) => res.status).sort()).toEqual([201, 409]);
    const salvo = respostas.find((res) => res.status === 201)?.body;
    await get(cadastro, titular).expect(200, { pedido: salvo });
    expect(await prisma.cadastroProfissional.count({ where: { userId: titular.id } })).toBe(1);
  });

  it('restringe a fila e impede decisões de contas comuns e do próprio revisor', async () => {
    const pedido = (await post(cadastro, titular).send(dados).expect(201)).body;
    const daRevisora = (await post(cadastro, revisora).send(dados).expect(201)).body;
    await get(revisao, outraConta).expect(403);
    await get(revisao, titular).expect(403);
    await post(`${revisao}/${pedido.id}`, outraConta).send({ resultado: 'APROVADO' }).expect(403);
    await post(`${revisao}/${pedido.id}`, titular).send({ resultado: 'APROVADO' }).expect(403);
    await post(`${revisao}/${daRevisora.id}`, revisora).send({ resultado: 'APROVADO' }).expect(403);

    const fila = (await get(revisao, revisora).expect(200).expect('Cache-Control', 'no-store')).body;
    expect(fila).toContainEqual(pedido);
    expect(fila).not.toContainEqual(daRevisora);
    await post(`${revisao}/${randomUUID()}`, revisora).send({ resultado: 'RECUSADO' }).expect(404);
    await post(`${revisao}/${pedido.id}`, revisora).send({ resultado: 'PENDENTE' }).expect(400);
    await post(`${revisao}/${pedido.id}`, revisora)
      .send({ resultado: 'APROVADO', revisorId: outraConta.id, revisadoEm: '2000-01-01' }).expect(400);

    delete process.env.CADASTRO_PROFISSIONAL_REVISORES;
    await get(revisao, revisora).expect(403);
    await post(`${revisao}/${pedido.id}`, revisora).send({ resultado: 'APROVADO' }).expect(403);
    await get(cadastro, titular).expect(200, { pedido });
  });

  it.each(['APROVADO', 'RECUSADO'] as const)('persiste a decisão %s, o revisor e a data do servidor', async (resultado) => {
    const pedido = (await post(cadastro, titular).send(dados).expect(201)).body;
    await expect(prisma.cadastroProfissional.update({ where: { id: pedido.id }, data: { estado: resultado } }))
      .rejects.toThrow();
    const revisado = (await post(`${revisao}/${pedido.id}`, revisora).send({ resultado }).expect(200)).body;
    expect(revisado).toEqual({ ...pedido, estado: resultado, revisadoEm: expect.any(String) });
    const salvo = await prisma.cadastroProfissional.findUniqueOrThrow({ where: { id: pedido.id } });
    expect(salvo.revisorId).toBe(revisora.id);
    expect(salvo.revisadoEm?.toISOString()).toBe(revisado.revisadoEm);
    expect(Date.parse(revisado.revisadoEm)).toBeGreaterThanOrEqual(Date.parse(revisado.solicitadoEm));
    await get(cadastro, titular).expect(200, { pedido: revisado });
    expect((await get(revisao, revisora).expect(200)).body).not.toContainEqual(revisado);
    await expect(profissional.estaAprovado(titular.id)).resolves.toBe(resultado === 'APROVADO');
    if (resultado === 'APROVADO') await expect(profissional.exigirAprovacao(titular.id)).resolves.toBeUndefined();
    else await expect(profissional.exigirAprovacao(titular.id)).rejects.toMatchObject({ status: 403 });
    await get('/api/v1/treinos', titular).expect(200);
  });

  it('preserva a primeira decisão e seus dados de auditoria sob revisão concorrente', async () => {
    const pedido = (await post(cadastro, titular).send(dados).expect(201)).body;
    const decisoes = await Promise.all([
      post(`${revisao}/${pedido.id}`, revisora).send({ resultado: 'APROVADO' }),
      post(`${revisao}/${pedido.id}`, segundoRevisor).send({ resultado: 'RECUSADO' }),
    ]);
    expect(decisoes.map((res) => res.status).sort()).toEqual([200, 409]);
    const index = decisoes.findIndex((res) => res.status === 200);
    const vencedor = decisoes[index].body;
    await post(`${revisao}/${pedido.id}`, segundoRevisor).send({ resultado: 'RECUSADO' }).expect(409);
    await post(cadastro, titular).send(dados).expect(409);
    await get(cadastro, titular).expect(200, { pedido: vencedor });
    const salvo = await prisma.cadastroProfissional.findUniqueOrThrow({ where: { id: pedido.id } });
    expect(salvo.revisorId).toBe(index === 0 ? revisora.id : segundoRevisor.id);
    expect(salvo.revisadoEm?.toISOString()).toBe(vencedor.revisadoEm);
  });
});
