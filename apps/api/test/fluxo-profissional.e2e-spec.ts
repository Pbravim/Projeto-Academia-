import { randomUUID } from 'node:crypto';

import type { ConsultaEquipePilotoProfissional, EstadoCadastroProfissional, PedidoCadastroProfissional } from '@academia/contracts';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';

import { AppModule } from '../src/app.module';
import { CadastroProfissionalService } from '../src/cadastro-profissional/cadastro-profissional.service';
import { EmailVerificationMailer } from '../src/email-verification/email-verification.mailer';
import { PilotoProfissionalService } from '../src/piloto-profissional/piloto-profissional.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildValidationPipe } from '../src/validation';

process.env.JWT_ACCESS_SECRET = randomUUID().repeat(2);
process.env.DATABASE_URL ||= 'postgresql://academia:academia@localhost:5433/academia_db';

const cadastro = '/api/v1/cadastro-profissional';
const piloto = '/api/v1/piloto-profissional';
const verificacao = '/api/v1/account/email-verification';
const dados = { nome: 'Profissional Sintético', numeroRegistro: '000000-G/SP', conselhoRegional: 'CREF4/SP' };
const imagem = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aBNsAAAAASUVORK5CYII=', 'base64');

describe('Fluxo profissional integrado (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const prefixo = `fluxo-profissional-${randomUUID()}`;
  const enviar = jest.fn<Promise<boolean>, [string, string]>().mockResolvedValue(true);
  const revisoresAnteriores = process.env.CADASTRO_PROFISSIONAL_REVISORES;
  const equipeAnterior = process.env.PILOTO_PROFISSIONAL_EQUIPE;

  async function criarConta(papel: string) {
    const email = `${prefixo}-${papel}@example.test`;
    const { id } = await prisma.user.create({ data: { email, password: randomUUID() } });
    const token = app.get(JwtService).sign({ sub: id, email }, { secret: process.env.JWT_ACCESS_SECRET });
    return { id, email, token: `Bearer ${token}` };
  }

  function chamar(metodo: 'get' | 'post' | 'put' | 'delete', rota: string, conta: { token: string }) {
    return request(app.getHttpServer())[metodo](rota).set('Authorization', conta.token);
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(EmailVerificationMailer).useValue({ send: enviar }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(buildValidationPipe());
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    if (revisoresAnteriores === undefined) delete process.env.CADASTRO_PROFISSIONAL_REVISORES;
    else process.env.CADASTRO_PROFISSIONAL_REVISORES = revisoresAnteriores;
    if (equipeAnterior === undefined) delete process.env.PILOTO_PROFISSIONAL_EQUIPE;
    else process.env.PILOTO_PROFISSIONAL_EQUIPE = equipeAnterior;
    await prisma?.user.deleteMany({ where: { email: { startsWith: prefixo } } });
    await app?.close();
  });

  it('confirma o e-mail, libera o piloto após a revisão da CIP e encerra o acesso preservando a auditoria', async () => {
    const [titular, revisora, operadora] = await Promise.all([
      criarConta('titular'), criarConta('revisora'), criarConta('operadora'),
    ]);
    process.env.CADASTRO_PROFISSIONAL_REVISORES = revisora.id;
    process.env.PILOTO_PROFISSIONAL_EQUIPE = operadora.id;

    const rotaEquipe = `${piloto}/equipe/${titular.id}`;
    const verificarImpedimento = async (estadoCadastro: EstadoCadastroProfissional | null) => {
      await chamar('get', rotaEquipe, operadora).expect(200, {
        userId: titular.id, estadoCadastro, acessoLiberado: false, ultimaLiberacao: null,
      });
      await chamar('put', rotaEquipe, operadora).expect(403);
    };
    await verificarImpedimento(null);

    const { body: pedido }: { body: PedidoCadastroProfissional } = await chamar('post', cadastro, titular).send(dados).expect(201);
    const rotaRevisao = `${cadastro}/revisao/${pedido.id}`;
    const rotaCip = `${cadastro}/${pedido.id}/cip`;
    const reapresentar = (rodada: number) => chamar('post', `${cadastro}/reapresentacao`, titular)
      .field({ ...dados, rodada: String(rodada) });
    await verificarImpedimento('PENDENTE');

    await chamar('post', `${verificacao}/request`, titular).expect(200);
    expect(enviar).toHaveBeenCalledTimes(1);
    const [[destinatario, code]] = enviar.mock.calls;
    expect(destinatario).toBe(titular.email);
    const emailConfirmado = { email: titular.email, state: 'verified', retryAt: null };
    await chamar('post', `${verificacao}/confirm`, titular).send({ code })
      .expect(200, { result: 'confirmed', status: emailConfirmado });

    await chamar('post', rotaRevisao, revisora).send({ resultado: 'DEVOLVIDO', motivo: 'Revise o registro.' }).expect(200);
    await verificarImpedimento('DEVOLVIDO');
    await reapresentar(1).expect(200);
    await chamar('post', rotaRevisao, revisora).send({ resultado: 'RECUSADO', rodada: 2 }).expect(200);
    await verificarImpedimento('RECUSADO');
    await reapresentar(2).expect(200);
    await chamar('post', rotaRevisao, revisora)
      .send({ resultado: 'CIP_SOLICITADA', motivo: 'Apresente a carteira.', rodada: 3 }).expect(200);
    await verificarImpedimento('CIP_SOLICITADA');

    await reapresentar(3).attach('cip', imagem, 'teste.png').expect(200);
    await verificarImpedimento('PENDENTE');
    await chamar('get', rotaCip, operadora).expect(404);
    for (const conta of [titular, revisora]) {
      const { body } = await chamar('get', rotaCip, conta).expect(200).expect('Cache-Control', 'private, no-store');
      expect(body).toEqual(imagem);
    }

    const habilitacao = app.get(CadastroProfissionalService);
    const acessoPiloto = app.get(PilotoProfissionalService);
    await expect(habilitacao.exigirAprovacao(titular.id)).rejects.toMatchObject({ status: 403 });
    await chamar('post', rotaRevisao, revisora).send({ resultado: 'APROVADO', rodada: 4, validadeCip: '2099-12-31' }).expect(200);
    await expect(habilitacao.exigirAprovacao(titular.id)).resolves.toBeUndefined();
    await chamar('get', piloto, titular).expect(200, { acessoLiberado: false });
    const { body: liberacao }: { body: ConsultaEquipePilotoProfissional } = await chamar('put', rotaEquipe, operadora).expect(200);
    expect(liberacao).toEqual({
      userId: titular.id, estadoCadastro: 'APROVADO', acessoLiberado: true,
      ultimaLiberacao: { concedidoPor: operadora.id, concedidoEm: expect.any(String), revogadoPor: null, revogadoEm: null },
    });
    await expect(acessoPiloto.exigirAcesso(titular.id)).resolves.toBeUndefined();

    await chamar('delete', cadastro, titular).expect(200);
    await expect(acessoPiloto.exigirAcesso(titular.id)).rejects.toMatchObject({ status: 403 });
    await expect(habilitacao.exigirAprovacao(titular.id)).rejects.toMatchObject({ status: 403 });
    await chamar('get', piloto, titular).expect(200, { acessoLiberado: false });
    await chamar('get', rotaEquipe, operadora).expect(200, {
      ...liberacao, estadoCadastro: 'ENCERRADO', acessoLiberado: false,
    });
    await chamar('put', rotaEquipe, operadora).expect(403);
    await chamar('get', rotaCip, titular).expect(404);
    await chamar('get', rotaCip, revisora).expect(404);
    await chamar('get', verificacao, titular).expect(200, emailConfirmado);
    await chamar('get', '/api/v1/treinos', titular).expect(200);
    expect(await prisma.cipCadastroProfissional.count({ where: { cadastroId: pedido.id } })).toBe(0);
    expect(await prisma.revisaoCadastroProfissional.findMany({
      where: { cadastroId: pedido.id }, orderBy: { rodada: 'asc' }, select: { rodada: true, resultado: true, revisorId: true },
    })).toEqual(['DEVOLVIDO', 'RECUSADO', 'CIP_SOLICITADA', 'APROVADO'].map((resultado, i) => ({
      rodada: i + 1, resultado, revisorId: revisora.id,
    })));
  });
});
