import { createHash, randomUUID } from 'node:crypto';

import { type INestApplication, Logger } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import type { RedefinicaoSenha } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import request = require('supertest');

import { PrismaService } from '../../prisma/prisma.service';
import { UsersService } from '../../users/users.service';
import { buildValidationPipe } from '../../validation';
import { AuthController } from '../auth.controller';
import { AuthModule } from '../auth.module';
import { AuthService } from '../auth.service';

import { SenhaController } from './senha.controller';
import { SenhaMailer } from './senha.mailer';
import { SenhaService } from './senha.service';

const email = 'conta@example.test';
const outroEmail = 'outra@example.test';
const senhaFake = (letra: string, tamanho = 12) => letra.repeat(tamanho);
const senhaAntiga = senhaFake('a');
const senhaNova = senhaFake('n');
const INICIO = new Date('2026-12-31T12:00:00.000Z').getTime();
const MINUTO = 60_000;
const sha256 = (valor: string) => createHash('sha256').update(valor).digest('hex');

interface Conta { id: string; email: string; password: string; name: string | null; senhaAlteradaEm?: Date | null }
interface Token { id: string; token: string; userId: string; expiresAt: Date }
interface Estado { contas: Conta[]; tokens: Token[]; codigos: RedefinicaoSenha[]; push: { contaId: string }[] }

/** Banco em memória: a transação trabalha numa cópia, que só vale se ela terminar; uma por vez, como com `FOR UPDATE`. */
function bancoFalso(hashAntigo: string) {
  let estado: Estado = {
    contas: [
      { id: 'u1', email, password: hashAntigo, name: 'Ana' },
      { id: 'u2', email: outroEmail, password: hashAntigo, name: null },
    ],
    tokens: [], codigos: [], push: [{ contaId: 'u1' }, { contaId: 'u2' }],
  };
  const cliente = (ler: () => Estado) => ({
    // A busca pelo e-mail ignora maiúsculas e a trava usa o id: nas duas, o primeiro parâmetro.
    $queryRaw: jest.fn(async (_sql: TemplateStringsArray, valor: string) =>
      ler().contas.filter((conta) => conta.email.toLowerCase() === valor.toLowerCase() || conta.id === valor).map((conta) => ({ ...conta }))),
    user: {
      findUnique: async ({ where }: { where: { id?: string; email?: string } }) =>
        ler().contas.find((conta) => (where.id ? conta.id === where.id : conta.email === where.email)) ?? null,
      update: async ({ where, data }: { where: { id: string }; data: Partial<Conta> }) => {
        Object.assign(ler().contas.find((conta) => conta.id === where.id)!, data);
      },
    },
    refreshToken: {
      create: async ({ data }: { data: Omit<Token, 'id'> }) => { ler().tokens.push({ id: randomUUID(), ...data }); },
      findUnique: async ({ where }: { where: { token: string } }) => {
        const achado = ler().tokens.find((token) => token.token === where.token);
        return achado ? { ...achado, user: ler().contas.find((conta) => conta.id === achado.userId) } : null;
      },
      delete: async ({ where }: { where: { id: string } }) => { ler().tokens = ler().tokens.filter((token) => token.id !== where.id); },
      deleteMany: async ({ where }: { where: { userId: string } }) => {
        ler().tokens = ler().tokens.filter((token) => token.userId !== where.userId);
      },
    },
    pushDispositivo: {
      deleteMany: async ({ where }: { where: { contaId: string } }) => {
        ler().push = ler().push.filter((aparelho) => aparelho.contaId !== where.contaId);
      },
    },
    redefinicaoSenha: {
      findUnique: async ({ where }: { where: { userId: string } }) => ler().codigos.find((codigo) => codigo.userId === where.userId) ?? null,
      upsert: async ({ where, create }: { where: { userId: string }; create: RedefinicaoSenha }) => {
        ler().codigos = [...ler().codigos.filter((codigo) => codigo.userId !== where.userId), { ...create }];
      },
      deleteMany: async ({ where }: { where: { userId: string } }) => {
        ler().codigos = ler().codigos.filter((codigo) => codigo.userId !== where.userId);
      },
    },
  });
  let fila: Promise<unknown> = Promise.resolve();
  return {
    ...cliente(() => estado),
    $transaction: jest.fn((trabalho: (tx: unknown) => Promise<unknown>) => {
      const vez = fila.then(async () => {
        const rascunho = structuredClone(estado);
        const resultado = await trabalho(cliente(() => rascunho));
        estado = rascunho;
        return resultado;
      });
      fila = vez.catch(() => undefined);
      return vez;
    }),
    ler: () => estado,
  };
}

describe('Senha: esqueci, redefinir e trocar', () => {
  let app: INestApplication;
  let banco: ReturnType<typeof bancoFalso>;
  let agora: number;
  let hashAntigo: string;
  const enviar = jest.fn<Promise<boolean>, [string, string]>();
  const segredoAnterior = process.env.JWT_ACCESS_SECRET;

  beforeAll(async () => {
    process.env.JWT_ACCESS_SECRET = 'x'.repeat(40);
    hashAntigo = await bcrypt.hash(senhaAntiga, 4);
  });
  afterAll(() => {
    if (segredoAnterior === undefined) delete process.env.JWT_ACCESS_SECRET;
    else process.env.JWT_ACCESS_SECRET = segredoAnterior;
  });

  beforeEach(async () => {
    agora = INICIO;
    // Só o relógio: temporizadores falsos parariam o HTTP e o bcrypt.
    jest.useFakeTimers({ now: INICIO, doNotFake: [
      'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'clearImmediate', 'nextTick', 'queueMicrotask', 'hrtime', 'performance',
    ] });
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    enviar.mockReset().mockResolvedValue(true);
    banco = bancoFalso(hashAntigo);
    const modulo = await Test.createTestingModule({
      imports: [JwtModule.register({}), ThrottlerModule.forRoot([{ ttl: MINUTO, limit: 30 }])],
      controllers: [AuthController, SenhaController],
      providers: [
        AuthService, SenhaService, UsersService,
        { provide: PrismaService, useValue: banco },
        { provide: SenhaMailer, useValue: { enviar } },
      ],
    }).compile();
    app = modulo.createNestApplication();
    // Cada teste escolhe de onde o pedido vem; o limite por endereço tem o próprio teste.
    (app as unknown as { set: (nome: string, valor: unknown) => void }).set('trust proxy', true);
    app.useGlobalPipes(buildValidationPipe());
    await app.init();
  });

  afterEach(async () => {
    await app.close();
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  let ip = 0;
  const post = (rota: string, corpo: object, origem?: string) => {
    ip += 1;
    return request(app.getHttpServer()).post(rota).set('X-Forwarded-For', origem ?? `10.0.${ip >> 8}.${ip & 255}`).send(corpo);
  };
  const esqueci = (de: string, origem?: string) => post('/auth/senha/esqueci', { email: de }, origem);
  const redefinir = (codigo: string, de = email, novaSenha = senhaNova) => post('/auth/senha/redefinir', { email: de, codigo, novaSenha });
  const entrar = (senha: string) => post('/auth/login', { email, password: senha });
  const avancar = (ms: number) => { agora += ms; jest.setSystemTime(agora); };
  /** O envio acontece depois da resposta: espera ele chegar ao remetente. */
  async function codigoEnviado(vez = 1): Promise<string> {
    for (let i = 0; i < 200 && enviar.mock.calls.length < vez; i++) await new Promise((resolve) => { setTimeout(resolve, 5); });
    expect(enviar).toHaveBeenCalledTimes(vez);
    return enviar.mock.calls[vez - 1][1];
  }
  const respirar = () => new Promise((resolve) => { setTimeout(resolve, 50); });
  const errado = (codigo: string) => codigo.replace(/^./, codigo[0] === '0' ? '1' : '0');

  describe('esqueci', () => {
    it('responde igual para e-mail com e sem conta e só escreve para quem tem', async () => {
      const existe = await esqueci(email).expect(204);
      const naoExiste = await esqueci('ninguem@example.test').expect(204);
      const semVariaveis = ({ headers }: request.Response) => Object.fromEntries(
        Object.entries(headers as Record<string, string>).filter(([nome]) => nome !== 'date'),
      );
      expect(naoExiste.text).toBe(existe.text);
      expect(semVariaveis(naoExiste)).toEqual(semVariaveis(existe));
      const codigo = await codigoEnviado();
      await respirar();
      expect(enviar.mock.calls).toEqual([[email, codigo]]);
    });

    it('não espera o banco nem o envio para responder', async () => {
      banco.$transaction.mockImplementation(() => new Promise(() => undefined));
      await esqueci(email).expect(204);
      await esqueci('ninguem@example.test').expect(204);
    });

    it('falha do banco ou do envio não muda a resposta nem registra o e-mail', async () => {
      enviar.mockResolvedValueOnce(false);
      await esqueci(email).expect(204);
      await codigoEnviado();
      banco.$transaction.mockRejectedValueOnce(new Error(`falhou para ${email}`));
      await esqueci(outroEmail).expect(204);
      await respirar();
      const registros = [...jest.mocked(Logger.prototype.warn).mock.calls, ...jest.mocked(Logger.prototype.error).mock.calls];
      expect(registros).toHaveLength(2);
      expect(JSON.stringify(registros)).not.toContain('example.test');
    });

    it('guarda só o hash, com 15 minutos de validade', async () => {
      await esqueci(email).expect(204);
      const codigo = await codigoEnviado();
      expect(codigo).toMatch(/^[a-f0-9]{24}$/);
      expect(banco.ler().codigos).toEqual([{
        userId: 'u1', email, codigoHash: sha256(codigo), envios: [new Date(INICIO)],
        criadoEm: new Date(INICIO), expiraEm: new Date(INICIO + 15 * MINUTO),
      }]);
    });

    it('só reenvia depois de um minuto, e o novo código substitui o anterior', async () => {
      await esqueci(email).expect(204);
      const primeiro = await codigoEnviado();
      avancar(MINUTO - 1);
      await esqueci(email).expect(204);
      await respirar();
      expect(enviar).toHaveBeenCalledTimes(1);
      avancar(1);
      await esqueci(email).expect(204);
      const segundo = await codigoEnviado(2);
      await redefinir(primeiro).expect(400);
      await redefinir(segundo).expect(204);
    });

    it('envia no máximo cinco por hora por conta; o pedido a mais é ignorado e o código vigente continua valendo', async () => {
      for (let vez = 1; vez <= 5; vez++) {
        await esqueci(email).expect(204);
        await codigoEnviado(vez);
        avancar(MINUTO);
      }
      await esqueci(email).expect(204);
      await respirar();
      const vigente = await codigoEnviado(5);
      avancar(14 * MINUTO - 1);
      await esqueci(email).expect(204);
      await respirar();
      expect(enviar).toHaveBeenCalledTimes(5);
      expect(banco.ler().codigos[0].codigoHash).toBe(sha256(vigente));
      await redefinir(vigente).expect(204);
    });

    it('com o teto atingido e nenhum código válido, envia um novo a cada 15 minutos', async () => {
      for (let vez = 1; vez <= 5; vez++) {
        await esqueci(email).expect(204);
        await codigoEnviado(vez);
        avancar(MINUTO);
      }
      avancar(14 * MINUTO);
      for (let vez = 6; vez <= 7; vez++) {
        await esqueci(email).expect(204);
        await codigoEnviado(vez);
        avancar(15 * MINUTO - 1);
        await esqueci(email).expect(204);
        await respirar();
        expect(enviar).toHaveBeenCalledTimes(vez);
        avancar(1);
      }
      await esqueci(email).expect(204);
      await redefinir(await codigoEnviado(8)).expect(204);
    });

    it('acha a conta com espaços e maiúsculas diferentes e escreve para o endereço cadastrado', async () => {
      const digitado = `  ${email.toUpperCase()} `;
      await esqueci(digitado).expect(204);
      const codigo = await codigoEnviado();
      expect(enviar.mock.calls[0][0]).toBe(email);
      await redefinir(codigo, digitado).expect(204);
      await entrar(senhaNova).expect(200);
    });

    it('com duas contas que só diferem nas maiúsculas, vale só o endereço exato', async () => {
      banco.ler().contas[1].email = 'Conta@example.test';
      await esqueci('CONTA@example.test').expect(204);
      await respirar();
      expect(enviar).not.toHaveBeenCalled();
      await esqueci('Conta@example.test').expect(204);
      await codigoEnviado();
      expect(enviar.mock.calls[0][0]).toBe('Conta@example.test');
    });

    it('recusa e-mail malformado e campo desconhecido', async () => {
      await post('/auth/senha/esqueci', { email: 1 }).expect(400);
      await esqueci('sem-arroba').expect(400);
      await post('/auth/senha/esqueci', { email, extra: 1 }).expect(400);
    });
  });

  describe('redefinir', () => {
    it('troca a senha com o hash do cadastro e encerra todas as sessões só desta conta', async () => {
      const { body: aparelhoA } = await entrar(senhaAntiga).expect(200);
      await entrar(senhaAntiga).expect(200);
      const { body: outraConta } = await post('/auth/login', { email: outroEmail, password: senhaAntiga }).expect(200);
      await esqueci(email).expect(204);
      const codigo = await codigoEnviado();

      const resposta = await redefinir(codigo.toUpperCase()).expect(204);
      expect(resposta.text).toBe('');
      expect(banco.ler().contas[0].password).toMatch(/^\$2[aby]\$12\$/);
      expect(banco.ler().tokens.map((token) => token.userId)).toEqual(['u2']);
      expect(banco.ler().push).toEqual([{ contaId: 'u2' }]);

      await post('/auth/refresh', { refreshToken: aparelhoA.refreshToken }).expect(401);
      await post('/auth/refresh', { refreshToken: outraConta.refreshToken }).expect(200);
      await entrar(senhaAntiga).expect(401);
      await entrar(senhaNova).expect(200);
    });

    it('código errado, vencido, reutilizado, de outra conta ou sem pedido recebem o mesmo erro', async () => {
      await esqueci(email).expect(204);
      const codigo = await codigoEnviado();
      await esqueci(outroEmail).expect(204);
      await codigoEnviado(2);
      const respostas = [
        await redefinir(errado(codigo)),
        await redefinir(codigo, outroEmail),
        await redefinir(codigo, 'ninguem@example.test'),
      ];
      await redefinir(codigo).expect(204);
      respostas.push(await redefinir(codigo, email, senhaFake('z')));
      avancar(MINUTO);
      await esqueci(email).expect(204);
      const vencido = await codigoEnviado(3);
      avancar(15 * MINUTO);
      respostas.push(await redefinir(vencido));

      for (const { status, body } of respostas) {
        expect(status).toBe(400);
        expect(body).toEqual({ statusCode: 400, code: 'CODIGO_SENHA_INVALIDO', message: 'Código inválido ou expirado. Peça um novo código.' });
      }
      await entrar(senhaNova).expect(200);
    });

    it('tentativas erradas de terceiros não inutilizam o código certo', async () => {
      await esqueci(email).expect(204);
      const codigo = await codigoEnviado();
      const antes = structuredClone(banco.ler());
      await redefinir(errado(codigo)).expect(400);
      expect(banco.ler()).toEqual(antes);
      await Promise.all(Array.from({ length: 6 }, () => redefinir(errado(codigo)).expect(400)));
      await redefinir(codigo).expect(204);
    });

    it('recusa na hora o token de acesso emitido antes da redefinição', async () => {
      const { body: sessao } = await entrar(senhaAntiga).expect(200);
      await esqueci(email).expect(204);
      await redefinir(await codigoEnviado()).expect(204);
      const trocar = (acesso: string) => post('/auth/senha/trocar', { senhaAtual: senhaNova, novaSenha: senhaFake('z') }).auth(acesso, { type: 'bearer' });
      await trocar(sessao.accessToken).expect(401);
      const { body: nova } = await entrar(senhaNova).expect(200);
      const { body: renovada } = await post('/auth/refresh', { refreshToken: nova.refreshToken }).expect(200);
      await trocar(renovada.accessToken).expect(200);
    });

    it('o login que conferiu a senha antiga antes da redefinição não ganha sessão', async () => {
      await esqueci(email).expect(204);
      const codigo = await codigoEnviado();
      const auth = app.get(AuthService);
      const conferida = (await auth.validateUser(email, senhaAntiga))!;
      await redefinir(codigo).expect(204);
      await expect(auth.login(conferida.id, conferida.email, conferida.password)).rejects.toMatchObject({ status: 401 });
      expect(banco.ler().tokens).toEqual([]);
    });

    it('dois pedidos simultâneos com o mesmo código: só um vale', async () => {
      await esqueci(email).expect(204);
      const codigo = await codigoEnviado();
      const respostas = await Promise.all([redefinir(codigo), redefinir(codigo, email, senhaFake('z'))]);
      expect(respostas.map(({ status }) => status).sort()).toEqual([204, 400]);
    });

    it('o código enviado ao endereço antigo não vale depois de o e-mail da conta mudar', async () => {
      await esqueci(email).expect(204);
      const codigo = await codigoEnviado();
      banco.ler().contas[0].email = 'novo@example.test';
      await redefinir(codigo, 'novo@example.test').expect(400);
    });

    it('calcula o hash da senha nova mesmo sem conta, para o tempo não denunciar', async () => {
      const hash = jest.spyOn(app.get(UsersService), 'gerarHashDaSenha');
      await redefinir('0'.repeat(24), 'ninguem@example.test').expect(400);
      expect(hash).toHaveBeenCalledTimes(1);
    });

    it('exige da senha nova as mesmas regras do cadastro, contando bytes', async () => {
      await esqueci(email).expect(204);
      const codigo = await codigoEnviado();
      await redefinir(codigo, email, senhaFake('n', 7)).expect(400);
      await redefinir(codigo, email, senhaFake('n', 73)).expect(400);
      await redefinir('curto').expect(400);
      await redefinir(codigo, email, `${senhaFake('é', 36)}n`).expect(400);
      await post('/auth/register', { email: 'nova@example.test', password: senhaFake('é', 37) }).expect(400);
      await redefinir(codigo, email, senhaFake('é', 36)).expect(204);
    });
  });

  describe('trocar', () => {
    const trocar = (acesso: string | null, senhaAtual: string, novaSenha = senhaNova) => {
      const pedido = post('/auth/senha/trocar', { senhaAtual, novaSenha });
      return acesso ? pedido.auth(acesso, { type: 'bearer' }) : pedido;
    };

    it('exige sessão', async () => {
      await trocar(null, senhaAntiga).expect(401);
    });

    it('recusa a senha atual errada com 400, sem mexer na conta nem nas sessões', async () => {
      const { body: sessao } = await entrar(senhaAntiga).expect(200);
      const antes = structuredClone(banco.ler());
      const { body } = await trocar(sessao.accessToken, senhaFake('e')).expect(400);
      expect(body).toEqual({ statusCode: 400, code: 'SENHA_ATUAL_INCORRETA', message: 'A senha atual está incorreta.' });
      expect(banco.ler()).toEqual(antes);
    });

    it('troca, derruba as sessões anteriores, anula o código pendente e devolve tokens que valem', async () => {
      const { body: sessao } = await entrar(senhaAntiga).expect(200);
      const { body: outroAparelho } = await entrar(senhaAntiga).expect(200);
      await esqueci(email).expect(204);
      const codigo = await codigoEnviado();

      const { body: tokens, headers } = await trocar(sessao.accessToken, senhaAntiga).expect(200);
      expect(headers['cache-control']).toBe('no-store');
      expect(tokens).toEqual({ accessToken: expect.any(String), refreshToken: expect.any(String) });
      expect(app.get(JwtService).decode<{ sub: string }>(tokens.accessToken).sub).toBe('u1');
      expect(banco.ler().tokens.map((token) => token.token)).toEqual([sha256(tokens.refreshToken)]);

      await post('/auth/refresh', { refreshToken: sessao.refreshToken }).expect(401);
      await post('/auth/refresh', { refreshToken: outroAparelho.refreshToken }).expect(401);
      await post('/auth/refresh', { refreshToken: tokens.refreshToken }).expect(200);
      await trocar(outroAparelho.accessToken, senhaNova).expect(401);
      await trocar(tokens.accessToken, senhaFake('e')).expect(400);
      await redefinir(codigo).expect(400);
      await entrar(senhaNova).expect(200);
    });

    it('duas trocas simultâneas com a mesma senha atual: só uma vale', async () => {
      const { body: sessao } = await entrar(senhaAntiga).expect(200);
      const respostas = await Promise.all([trocar(sessao.accessToken, senhaAntiga), trocar(sessao.accessToken, senhaAntiga, senhaFake('z'))]);
      expect(respostas.map(({ status }) => status).sort()).toEqual([200, 400]);
      expect(banco.ler().tokens).toHaveLength(1);
    });

    it('se os tokens novos falharem, a senha e as sessões ficam como estavam', async () => {
      const { body: sessao } = await entrar(senhaAntiga).expect(200);
      const antes = structuredClone(banco.ler());
      jest.spyOn(app.get(AuthService), 'emitirTokens').mockRejectedValueOnce(new Error('sem conexão'));
      await trocar(sessao.accessToken, senhaAntiga).expect(500);
      expect(banco.ler()).toEqual(antes);
    });

    it('exige da senha nova as mesmas regras do cadastro', async () => {
      const { body: sessao } = await entrar(senhaAntiga).expect(200);
      await trocar(sessao.accessToken, senhaAntiga, senhaFake('n', 7)).expect(400);
      await trocar(sessao.accessToken, senhaAntiga, senhaFake('n', 73)).expect(400);
    });

    it('limita por conta as tentativas vindas de endereços diferentes', async () => {
      const { body: sessao } = await entrar(senhaAntiga).expect(200);
      for (let i = 0; i < 5; i++) await trocar(sessao.accessToken, senhaFake('e')).expect(400);
      await trocar(sessao.accessToken, senhaAntiga).expect(429);
    });
  });

  describe('entrar', () => {
    const entrarCom = (de: string, senha = senhaAntiga) => post('/auth/login', { email: de, password: senha });

    it('acha a conta com espaços e maiúsculas diferentes e emite o token com o endereço cadastrado', async () => {
      const { body } = await entrarCom(`  ${email.toUpperCase()} `).expect(200);
      expect(app.get(JwtService).decode<{ sub: string; email: string }>(body.accessToken)).toMatchObject({ sub: 'u1', email });
      await entrarCom(email.toUpperCase(), senhaFake('e')).expect(401);
    });

    it('com duas contas que só diferem nas maiúsculas, vale só o endereço exato e a recusa é a de conta inexistente', async () => {
      banco.ler().contas[1].email = 'Conta@example.test';
      const exata = await entrarCom('Conta@example.test').expect(200);
      expect(app.get(JwtService).decode<{ sub: string }>(exata.body.accessToken).sub).toBe('u2');
      const ambigua = await entrarCom('CONTA@example.test').expect(401);
      const inexistente = await entrarCom('ninguem@example.test').expect(401);
      expect(ambigua.body).toEqual(inexistente.body);
    });
  });

  it('limita esqueci e redefinir a cinco por minuto por endereço', async () => {
    const origem = '192.0.2.1';
    for (let i = 0; i < 5; i++) await esqueci(`p${i}@example.test`, origem).expect(204);
    await esqueci(email, origem).expect(429);
    const tentar = () => post('/auth/senha/redefinir', { email, codigo: '0'.repeat(24), novaSenha: senhaNova }, origem);
    for (let i = 0; i < 5; i++) await tentar().expect(400);
    await tentar().expect(429);
  });

  it('o módulo de produção liga o controller, o serviço e o remetente', () => {
    expect(Reflect.getMetadata('controllers', AuthModule)).toContain(SenhaController);
    expect(Reflect.getMetadata('providers', AuthModule)).toEqual(expect.arrayContaining([SenhaService, SenhaMailer]));
  });
});
