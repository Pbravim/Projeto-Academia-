import { randomUUID } from 'node:crypto';

import type { ConsultaEquipePilotoProfissional } from '@academia/contracts';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';

import { AppModule } from '../src/app.module';
import { AuthService } from '../src/auth/auth.service';
import { CadastroProfissionalService } from '../src/cadastro-profissional/cadastro-profissional.service';
import { PilotoProfissionalService } from '../src/piloto-profissional/piloto-profissional.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildValidationPipe } from '../src/validation';

process.env.JWT_ACCESS_SECRET = randomUUID().repeat(2);
process.env.DATABASE_URL ||= 'postgresql://academia:academia@localhost:5433/academia_db';

const rotaTitular = '/api/v1/piloto-profissional';
const rotaEquipe = (id: string) => `${rotaTitular}/equipe/${id}`;
const dados = { nome: 'Profissional de Teste', numeroRegistro: '000123-G/SP', conselhoRegional: 'CREF4/SP' };
interface Conta { id: string; token: string }

describe('Piloto profissional (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let piloto: PilotoProfissionalService;
  let cadastro: CadastroProfissionalService;
  let titular: Conta;
  let outraConta: Conta;
  let operadora: Conta;
  let segundoOperador: Conta;
  let revisora: Conta;
  const contas: string[] = [];
  const equipeAnterior = process.env.PILOTO_PROFISSIONAL_EQUIPE;
  const revisoresAnteriores = process.env.CADASTRO_PROFISSIONAL_REVISORES;

  async function criarConta(): Promise<Conta> {
    const email = `piloto-${randomUUID()}@test.local`;
    const { id } = await prisma.user.create({ data: { email, password: randomUUID() } });
    contas.push(id);
    const { accessToken } = await app.get(AuthService).login(id, email);
    return { id, token: `Bearer ${accessToken}` };
  }

  async function revisar(conta: Conta, estado: 'APROVADO' | 'RECUSADO') {
    const pedido = await cadastro.solicitar(conta.id, dados);
    await cadastro.revisar(revisora.id, pedido.id, { resultado: estado, validadeCip: '2099-12-31' });
  }

  function chamar(metodo: 'get' | 'put' | 'delete', rota: string, conta: Conta) {
    return request(app.getHttpServer())[metodo](rota).set('Authorization', conta.token);
  }

  function acesso(conta: Conta, acessoLiberado: boolean) {
    return chamar('get', rotaTitular, conta).expect(200, { acessoLiberado });
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(buildValidationPipe());
    await app.init();
    prisma = app.get(PrismaService);
    piloto = app.get(PilotoProfissionalService);
    cadastro = app.get(CadastroProfissionalService);
    [titular, outraConta, operadora, segundoOperador, revisora] = await Promise.all(
      Array.from({ length: 5 }, () => criarConta()),
    );
    process.env.CADASTRO_PROFISSIONAL_REVISORES = revisora.id;
  });

  beforeEach(() => {
    process.env.PILOTO_PROFISSIONAL_EQUIPE = ` ${operadora.id}, ${segundoOperador.id} `;
  });

  afterEach(async () => {
    await prisma?.liberacaoPilotoProfissional.deleteMany({ where: { userId: { in: contas } } });
    await prisma?.cadastroProfissional.deleteMany({ where: { userId: { in: contas } } });
  });

  afterAll(async () => {
    if (equipeAnterior === undefined) delete process.env.PILOTO_PROFISSIONAL_EQUIPE;
    else process.env.PILOTO_PROFISSIONAL_EQUIPE = equipeAnterior;
    if (revisoresAnteriores === undefined) delete process.env.CADASTRO_PROFISSIONAL_REVISORES;
    else process.env.CADASTRO_PROFISSIONAL_REVISORES = revisoresAnteriores;
    await prisma?.user.deleteMany({ where: { id: { in: contas } } });
    await app?.close();
  });

  it('exige identidade autenticada e permissão própria para administrar qualquer conta', async () => {
    const rota = rotaEquipe(titular.id);
    const api = request(app.getHttpServer());
    await api.get(rotaTitular).expect(401);
    await api.get(rota).expect(401);
    await api.put(rota).expect(401);
    await api.delete(rota).expect(401);

    await revisar(titular, 'APROVADO');
    for (const conta of [titular, outraConta, revisora]) {
      await chamar('get', rota, conta).expect(403);
      await chamar('put', rota, conta).set('X-Operador-Id', operadora.id).expect(403);
      await chamar('delete', rota, conta).expect(403);
    }
    await chamar('get', rotaEquipe('id-inválido'), operadora).expect(400);
    const desconhecida = rotaEquipe(randomUUID());
    for (const metodo of ['get', 'put', 'delete'] as const) {
      await chamar(metodo, desconhecida, operadora).expect(404);
    }
    delete process.env.PILOTO_PROFISSIONAL_EQUIPE;
    await chamar('put', rota, operadora).expect(403);
    await acesso(titular, false);
  });

  it('nega acesso a conta comum, pendente, recusada e aprovada sem convite', async () => {
    const rota = rotaEquipe(titular.id);
    await chamar('get', rota, operadora).expect(200, {
      userId: titular.id, estadoCadastro: null, acessoLiberado: false, ultimaLiberacao: null,
    });
    await chamar('delete', rota, operadora).expect(200, {
      userId: titular.id, estadoCadastro: null, acessoLiberado: false, ultimaLiberacao: null,
    });
    await acesso(titular, false);
    await chamar('put', rota, operadora).expect(403);
    const pedido = await cadastro.solicitar(titular.id, dados);
    await acesso(titular, false);
    await chamar('put', rota, operadora).expect(403);
    await cadastro.revisar(revisora.id, pedido.id, { resultado: 'RECUSADO' });
    await acesso(titular, false);
    await chamar('put', rota, operadora).expect(403);

    await revisar(outraConta, 'APROVADO');
    await acesso(outraConta, false);
    await expect(piloto.exigirAcesso(outraConta.id)).rejects.toMatchObject({ status: 403 });
    await chamar('get', '/api/v1/treinos', titular).expect(200);
    await chamar('get', '/api/v1/treinos', outraConta).expect(200);
    expect(await prisma.liberacaoPilotoProfissional.count({ where: { userId: { in: contas } } })).toBe(0);
  });

  it('vincula a liberação à conta indicada e reavalia o cadastro usando o mesmo token', async () => {
    await revisar(titular, 'APROVADO');
    await revisar(outraConta, 'APROVADO');
    const rota = rotaEquipe(titular.id);
    const resposta = await chamar('put', rota, operadora).send({ userId: outraConta.id, concedidoPor: outraConta.id })
      .expect(200).expect('Cache-Control', 'no-store');
    const concedido: ConsultaEquipePilotoProfissional = resposta.body;
    expect(concedido).toEqual({
      userId: titular.id, estadoCadastro: 'APROVADO', acessoLiberado: true,
      ultimaLiberacao: { concedidoPor: operadora.id, concedidoEm: expect.any(String), revogadoPor: null, revogadoEm: null },
    });
    await chamar('get', rota, operadora).expect(200, concedido).expect('Cache-Control', 'no-store');
    await acesso(titular, true).expect('Cache-Control', 'no-store');
    await chamar('get', `${rotaTitular}?userId=${titular.id}`, outraConta).expect(200, { acessoLiberado: false });
    await expect(piloto.exigirAcesso(titular.id)).resolves.toBeUndefined();

    await prisma.cadastroProfissional.update({ where: { userId: titular.id }, data: { estado: 'RECUSADO' } });
    await acesso(titular, false);
    await expect(piloto.exigirAcesso(titular.id)).rejects.toMatchObject({ status: 403 });
    await chamar('get', rota, operadora).expect(200, { ...concedido, estadoCadastro: 'RECUSADO', acessoLiberado: false });
    await chamar('put', rota, operadora).expect(403);
    const revogacao = await chamar('delete', rota, segundoOperador).expect(200);
    expect(revogacao.body.ultimaLiberacao).toMatchObject({ revogadoPor: segundoOperador.id, revogadoEm: expect.any(String) });
    await chamar('get', '/api/v1/treinos', titular).expect(200);
  });

  it('serializa concessões e revogações concorrentes e preserva o histórico na nova concessão', async () => {
    await revisar(titular, 'APROVADO');
    const rota = rotaEquipe(titular.id);
    const operadores = [operadora, segundoOperador];
    const concedidas = await Promise.all(operadores.map((ator) => chamar('put', rota, ator).expect(200)));
    const concedida: ConsultaEquipePilotoProfissional = concedidas[0].body;
    expect(concedidas[1].body).toEqual(concedida);
    expect(operadores.map(({ id }) => id)).toContain(concedida.ultimaLiberacao?.concedidoPor);
    await acesso(titular, true);
    await expect(prisma.liberacaoPilotoProfissional.create({
      data: { userId: titular.id, concedidoPor: segundoOperador.id, concedidoEm: new Date() },
    })).rejects.toMatchObject({ code: 'P2002' });

    const revogadas = await Promise.all(operadores.map((ator) => chamar('delete', rota, ator).expect(200)));
    const revogada: ConsultaEquipePilotoProfissional = revogadas[0].body;
    expect(revogadas[1].body).toEqual(revogada);
    expect(revogada).toEqual({
      ...concedida,
      acessoLiberado: false,
      ultimaLiberacao: { ...concedida.ultimaLiberacao, revogadoPor: expect.any(String), revogadoEm: expect.any(String) },
    });
    expect(operadores.map(({ id }) => id)).toContain(revogada.ultimaLiberacao?.revogadoPor);
    expect(Date.parse(revogada.ultimaLiberacao!.revogadoEm!)).toBeGreaterThanOrEqual(Date.parse(concedida.ultimaLiberacao!.concedidoEm));
    await chamar('delete', rota, segundoOperador).expect(200, revogada);
    await acesso(titular, false);
    await expect(piloto.exigirAcesso(titular.id)).rejects.toMatchObject({ status: 403 });
    await chamar('get', '/api/v1/treinos', titular).expect(200);

    const nova = await chamar('put', rota, segundoOperador).expect(200);
    expect(nova.body.ultimaLiberacao).toMatchObject({ concedidoPor: segundoOperador.id, revogadoPor: null, revogadoEm: null });
    await acesso(titular, true);
    const historico = await prisma.liberacaoPilotoProfissional.findMany({ where: { userId: titular.id }, orderBy: { id: 'asc' } });
    expect(historico).toHaveLength(2);
    expect(historico[0]).toMatchObject({
      concedidoPor: revogada.ultimaLiberacao?.concedidoPor,
      concedidoEm: new Date(revogada.ultimaLiberacao!.concedidoEm),
      revogadoPor: revogada.ultimaLiberacao?.revogadoPor,
      revogadoEm: new Date(revogada.ultimaLiberacao!.revogadoEm!),
    });
    expect(historico[1]).toMatchObject({ concedidoPor: segundoOperador.id, revogadoPor: null, revogadoEm: null });
  });

  it('mantém acesso e histórico consistentes quando concessão e revogação disputam a mesma conta', async () => {
    await revisar(titular, 'APROVADO');
    const rota = rotaEquipe(titular.id);
    await chamar('put', rota, operadora).expect(200);
    const [concessao, revogacao] = await Promise.all([
      chamar('put', rota, segundoOperador).expect(200),
      chamar('delete', rota, operadora).expect(200),
    ]);
    const registros = await prisma.liberacaoPilotoProfissional.findMany({ where: { userId: titular.id }, orderBy: { id: 'asc' } });
    expect(registros[0].revogadoPor).toBe(operadora.id);
    expect(revogacao.body.acessoLiberado).toBe(false);
    const houveNovaConcessao = concessao.body.ultimaLiberacao.concedidoPor === segundoOperador.id;
    expect(registros).toHaveLength(houveNovaConcessao ? 2 : 1);
    await chamar('get', rota, operadora).expect(200, houveNovaConcessao ? concessao.body : revogacao.body);
    await acesso(titular, houveNovaConcessao);
  });
});
