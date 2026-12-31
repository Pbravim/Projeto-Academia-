import { randomUUID } from 'node:crypto';

import { type INestApplication, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { Prisma } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import request = require('supertest');

import { FilaConviteAcompanhamentoService } from '../convites-acompanhamento/fila-convite-acompanhamento.service';
import { PrismaModule } from '../prisma/prisma.module';
import { PrismaService } from '../prisma/prisma.service';
import { buildValidationPipe } from '../validation';

import { ContaModule } from './conta.module';
import { SENHA_DE_CONTA_EXCLUIDA } from './exclusao-conta.service';

const senha = randomUUID();
const conta = { id: 'u1', email: 'conta@example.test', name: 'Ana', emailVerifiedAt: null as Date | null, senhaAlteradaEm: null, papel: 'usuario' };

/**
 * Prisma de mentira: cada modelo responde vazio e anota o que foi pedido, na ordem. O efeito no banco (cascata, travas,
 * o que sobra para o aluno) é provado em `test/conta.e2e-spec.ts`; aqui ficam as decisões do serviço e a borda HTTP.
 */
function bancoFalso(password: string) {
  const chamadas: { alvo: string; args: unknown }[] = [];
  const respostas = new Map<string, unknown>();
  const anotar = (alvo: string, args: unknown) => { chamadas.push({ alvo, args }); };
  const vazio: Record<string, unknown> = { findMany: [], findUnique: null, deleteMany: { count: 0 }, updateMany: { count: 0 } };
  const modelo = (nome: string) => new Proxy({}, {
    get: (_, operacao: string) => async (args: unknown) => {
      anotar(`${nome}.${operacao}`, args);
      const resposta = respostas.get(`${nome}.${operacao}`);
      return resposta === undefined ? vazio[operacao] ?? {} : resposta;
    },
  });
  const sql = (alvo: string) => async (texto: TemplateStringsArray, ...valores: unknown[]) => {
    anotar(alvo, { texto: texto.join('?'), valores });
    return texto.join('').includes('SELECT password FROM users') ? respostas.get('trava') : [];
  };
  respostas.set('trava', [{ password }]);
  respostas.set('user.findUnique', { ...conta, password });
  respostas.set('user.create', { id: 'anonimo' });
  const cliente: Record<string, unknown> = {
    $queryRaw: sql('$queryRaw'), $executeRaw: sql('$executeRaw'), onModuleInit: undefined, onModuleDestroy: undefined, then: undefined,
  };
  const prisma = new Proxy(cliente, { get: (alvo, nome: string) => (nome in alvo ? alvo[nome] : modelo(nome)) });
  cliente.$transaction = jest.fn((trabalho: (tx: unknown) => Promise<unknown>) => trabalho(prisma));
  return { prisma, chamadas, respostas, transacao: cliente.$transaction as jest.Mock, alvos: () => chamadas.map(({ alvo }) => alvo) };
}

describe('Conta: excluir e exportar', () => {
  let app: INestApplication;
  let banco: ReturnType<typeof bancoFalso>;
  let hash: string;
  const reconciliar = jest.fn<Promise<void>, [string]>();
  const segredoAnterior = process.env.JWT_ACCESS_SECRET;

  beforeAll(async () => {
    process.env.JWT_ACCESS_SECRET = 'x'.repeat(40);
    hash = await bcrypt.hash(senha, 4);
  });
  afterAll(() => {
    if (segredoAnterior === undefined) delete process.env.JWT_ACCESS_SECRET;
    else process.env.JWT_ACCESS_SECRET = segredoAnterior;
  });
  beforeEach(async () => {
    banco = bancoFalso(hash);
    reconciliar.mockReset().mockResolvedValue(undefined);
    const modulo = await Test.createTestingModule({ imports: [PrismaModule, ContaModule] })
      .overrideProvider(PrismaService).useValue(banco.prisma)
      .overrideProvider(FilaConviteAcompanhamentoService).useValue({ reconciliar, reconciliarPendente: async () => undefined })
      .compile();
    app = modulo.createNestApplication();
    app.useGlobalPipes(buildValidationPipe());
    await app.init();
  });
  afterEach(async () => { await app.close(); jest.restoreAllMocks(); });

  const token = () => app.get(JwtService).sign({ sub: conta.id, email: conta.email }, { secret: process.env.JWT_ACCESS_SECRET });
  const excluir = (senhaAtual: string = senha) =>
    request(app.getHttpServer()).post('/conta/excluir').auth(token(), { type: 'bearer' }).send({ senhaAtual });
  const exportar = () => request(app.getHttpServer()).get('/conta/exportacao').auth(token(), { type: 'bearer' });
  const args = (alvo: string) => banco.chamadas.filter((chamada) => chamada.alvo === alvo).map((chamada) => chamada.args);

  it('exige a senha atual: errada responde 400 e a transação nem começa', async () => {
    await excluir(randomUUID()).expect(400).expect(({ body }) => expect(body).toMatchObject({ code: 'SENHA_ATUAL_INCORRETA' }));
    expect(banco.transacao).not.toHaveBeenCalled();
  });

  it('senha trocada ou conta apagada enquanto a exclusão esperava a trava: nada é apagado', async () => {
    banco.respostas.set('trava', [{ password: 'outro-hash' }]);
    await excluir().expect(400);
    banco.respostas.set('trava', []);
    await excluir().expect(401);
    expect(banco.alvos()).not.toContain('user.delete');
  });

  it('aluno: apaga a conta e as linhas anônimas que só existiam por ele, e libera a vaga dos vínculos ativos', async () => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    banco.respostas.set('vinculoAcompanhamento.findMany', []);
    const comoAluno = [
      { personalId: 'p1', encerradoEm: null }, { personalId: 'p2', encerradoEm: null }, { personalId: 'p3', encerradoEm: new Date() },
    ];
    let leituras = 0;
    banco.prisma.vinculoAcompanhamento = { findMany: async () => (leituras++ === 0 ? comoAluno : []) };
    reconciliar.mockRejectedValueOnce(new Error('banco fora'));

    await excluir().expect(204);

    expect(args('user.delete')).toEqual([{ where: { id: 'u1' } }]);
    expect(args('user.deleteMany')).toEqual([{
      where: { id: { in: ['p1', 'p2', 'p3'] }, password: SENHA_DE_CONTA_EXCLUIDA, vinculosComoPersonal: { none: {} } },
    }]);
    expect(banco.alvos()).not.toContain('user.create');
    // A falha ao preencher a vaga de um personal não desfaz a exclusão nem impede o outro.
    expect(reconciliar.mock.calls).toEqual([['p1'], ['p2']]);
  });

  it('só apaga convites de outros personais quando o e-mail da conta é confirmado', async () => {
    await excluir().expect(204);
    expect(banco.alvos()).not.toContain('conviteAcompanhamento.deleteMany');
    banco.respostas.set('user.findUnique', { ...conta, password: hash, emailVerifiedAt: new Date() });
    await excluir().expect(204);
    expect(args('conviteAcompanhamento.deleteMany')).toEqual([{ where: { email: { equals: conta.email, mode: 'insensitive' } } }]);
  });

  it('personal com material publicado: o vínculo passa para uma linha anônima antes de a conta sair', async () => {
    let leituras = 0;
    banco.prisma.vinculoAcompanhamento = { findMany: async () => (leituras++ === 0 ? [] : [{ id: 'v1' }]) };
    await excluir().expect(204);
    const [{ data }] = args('user.create') as { data: { email: string; password: string } }[];
    expect(data).toEqual({ email: expect.stringMatching(/^conta-excluida-[0-9a-f-]{36}@conta-excluida\.invalid$/), password: SENHA_DE_CONTA_EXCLUIDA });
    expect(await bcrypt.compare(SENHA_DE_CONTA_EXCLUIDA, SENHA_DE_CONTA_EXCLUIDA)).toBe(false);
    expect(args('avaliacao.deleteMany')).toEqual([{ where: { vinculoId: { in: ['v1'] }, publicadaEm: null } }]);
    const ordem = banco.alvos();
    expect(ordem.indexOf('$executeRaw')).toBeGreaterThan(ordem.indexOf('pecaDivulgacao.deleteMany'));
    expect(ordem.indexOf('user.delete')).toBeGreaterThan(ordem.indexOf('midiaExercicioPrescrito.updateMany'));
  });

  it('impasse no banco: recomeça, e desiste na terceira vez; outro erro não se repete', async () => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const erro = (code: string, meta?: Record<string, unknown>) => new Prisma.PrismaClientKnownRequestError('x', { code, clientVersion: 'x', meta });
    banco.transacao.mockRejectedValueOnce(erro('P2034')).mockRejectedValueOnce(erro('P2010', { code: '40P01' }));
    await excluir().expect(204);
    expect(banco.transacao).toHaveBeenCalledTimes(3);

    banco.transacao.mockClear().mockRejectedValue(erro('P2034'));
    await excluir().expect(500);
    expect(banco.transacao).toHaveBeenCalledTimes(3);

    banco.transacao.mockClear().mockRejectedValue(erro('P2010', { code: '23503' }));
    await excluir().expect(500);
    expect(banco.transacao).toHaveBeenCalledTimes(1);
  });

  it('limita os pedidos por conta', async () => {
    for (let i = 0; i < 5; i++) await excluir(randomUUID()).expect(400);
    await excluir().expect(429);
    expect(banco.transacao).not.toHaveBeenCalled();
    for (let i = 0; i < 5; i++) await exportar().expect(200);
    await exportar().expect(429);
  });

  it('exporta uma conta sem nada: todas as seções presentes', async () => {
    await exportar().expect(200).expect('Cache-Control', 'no-store').expect(({ body }) => {
      expect(body).toMatchObject({ formato: 'academia-dados-da-conta', versao: 1 });
      expect(Object.keys(body.secoes as object)).toEqual([
        'perfil', 'acesso', 'cadastroProfissional', 'assinaturaProfissional', 'treino', 'vinculos', 'recebidoDoPersonal', 'enviadoAosAlunos',
        'consentimentos', 'convites', 'conversas',
      ]);
    });
  });
});
