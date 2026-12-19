import { randomUUID } from 'node:crypto';

import type { ConsultaAssinaturaProfissional } from '@academia/contracts';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';

import { AppModule } from '../src/app.module';
import { AssinaturaProfissionalService } from '../src/assinatura-profissional/assinatura-profissional.service';
import { OFERTA_ASSINATURA_PROFISSIONAL } from '../src/assinatura-profissional/oferta-assinatura-profissional';
import type { EventoCobranca, TipoEventoCobranca } from '../src/assinatura-profissional/projecao-assinatura';
import { ProvedorCobrancaEmMemoria } from '../src/assinatura-profissional/provedor-cobranca-em-memoria';
import { AuthService } from '../src/auth/auth.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildValidationPipe } from '../src/validation';

process.env.JWT_ACCESS_SECRET = randomUUID().repeat(2);
process.env.DATABASE_URL ||= 'postgresql://academia:academia@localhost:5433/academia_db';

const rota = '/api/v1/assinatura-profissional';
const DIA = 24 * 60 * 60 * 1_000;
const em = (dias: number) => new Date(Date.now() + dias * DIA);
const vagas = OFERTA_ASSINATURA_PROFISSIONAL.assinatura.vagas;
interface Conta { id: string; token: string }

describe('Assinatura profissional (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let assinatura: AssinaturaProfissionalService;
  let provedor: ProvedorCobrancaEmMemoria;
  const contas: string[] = [];

  async function criarConta(limiteAlunosAtivos?: number): Promise<Conta> {
    const email = `assinatura-${randomUUID()}@test.local`;
    const { id } = await prisma.user.create({ data: { email, password: randomUUID() } });
    contas.push(id);
    if (limiteAlunosAtivos !== undefined) {
      await prisma.cadastroProfissional.create({
        data: { userId: id, nome: 'Profissional de Teste', numeroRegistro: '000123-G/SP', conselhoRegional: 'CREF4/SP', limiteAlunosAtivos },
      });
    }
    const { accessToken } = await app.get(AuthService).login(id, email);
    return { id, token: `Bearer ${accessToken}` };
  }

  function evento(conta: Conta, tipo: TipoEventoCobranca, ocorridoEm: Date, vigencia: (Date | null)[] = []): EventoCobranca {
    return {
      provedor: 'teste', eventoId: randomUUID(), userId: conta.id, tipo, ocorridoEm,
      vigenciaInicio: vigencia[0] ?? null, vigenciaFim: vigencia[1] ?? null,
    };
  }

  async function consultar(conta: Conta): Promise<ConsultaAssinaturaProfissional> {
    const { body } = await request(app.getHttpServer()).get(rota).set('Authorization', conta.token)
      .expect(200).expect('Cache-Control', 'no-store');
    return body;
  }

  const limite = async (conta: Conta) =>
    (await prisma.cadastroProfissional.findUniqueOrThrow({ where: { userId: conta.id } })).limiteAlunosAtivos;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(buildValidationPipe());
    await app.init();
    prisma = app.get(PrismaService);
    assinatura = app.get(AssinaturaProfissionalService);
    provedor = app.get(ProvedorCobrancaEmMemoria);
  });

  afterEach(() => provedor?.limpar());

  afterAll(async () => {
    await prisma?.user.deleteMany({ where: { id: { in: contas } } });
    await app?.close();
  });

  it('exige identidade autenticada', async () => {
    await request(app.getHttpServer()).get(rota).expect(401);
    await request(app.getHttpServer()).post(`${rota}/restauracao`).expect(401);
  });

  it('sem assinatura, informa a oferta configurada no servidor e o limite do cadastro', async () => {
    const personal = await criarConta(4);
    expect(await consultar(personal)).toEqual({
      estado: 'sem-assinatura', vigenciaInicio: null, vigenciaFim: null,
      limiteAlunosAtivos: 4, vinculosAtivos: 0, oferta: OFERTA_ASSINATURA_PROFISSIONAL,
    });
    expect((await consultar(await criarConta())).limiteAlunosAtivos).toBeNull();
  });

  it('a assinatura confirmada habilita as vagas da oferta no limite de alunos ativos', async () => {
    const personal = await criarConta(1);
    const inicio = em(-3);
    const fim = em(14);
    await assinatura.processarEventos([evento(personal, 'ATIVACAO', inicio, [inicio, fim])]);

    expect(await limite(personal)).toBe(vagas);
    expect(await consultar(personal)).toMatchObject({
      estado: 'ativa', vigenciaInicio: inicio.toISOString(), vigenciaFim: fim.toISOString(), limiteAlunosAtivos: vagas,
    });
    expect(await prisma.assinaturaProfissional.findUnique({ where: { userId: personal.id } }))
      .toMatchObject({ capacidade: vagas, provedor: 'teste', canceladaEm: null });
  });

  it('chega à mesma vigência e capacidade em qualquer ordem, com repetidos, gravando cada evento uma vez', async () => {
    const historia = (conta: Conta) => {
      const ativacao = evento(conta, 'ATIVACAO', em(-70), [em(-70), em(-40)]);
      const renovacao = evento(conta, 'RENOVACAO', em(-40), [em(-40), em(-10)]);
      const expiracao = evento(conta, 'EXPIRACAO', em(-10));
      const restauracao = evento(conta, 'RESTAURACAO', em(-5), [em(-5), em(25)]);
      const cancelamento = evento(conta, 'CANCELAMENTO', em(-1));
      return { ativacao, renovacao, expiracao, restauracao, cancelamento };
    };
    const emOrdem = await criarConta(1);
    const h = historia(emOrdem);
    for (const e of Object.values(h)) await assinatura.processarEventos([e]);
    const esperado = await prisma.assinaturaProfissional.findUniqueOrThrow({ where: { userId: emOrdem.id } });
    expect(esperado).toMatchObject({ vigenciaInicio: h.restauracao.vigenciaInicio, vigenciaFim: h.restauracao.vigenciaFim });
    expect(esperado.canceladaEm).toEqual(h.cancelamento.ocorridoEm);
    expect((await consultar(emOrdem)).estado).toBe('cancelada');

    const ordens: (keyof typeof h)[][] = [
      ['cancelamento', 'restauracao', 'expiracao', 'renovacao', 'ativacao'],
      ['expiracao', 'cancelamento', 'ativacao', 'restauracao', 'renovacao'],
      ['restauracao', 'ativacao', 'cancelamento', 'renovacao', 'expiracao'],
    ];
    for (const ordem of ordens) {
      const conta = await criarConta(1);
      // Mesmos instantes da história em ordem, para a comparação ser exata.
      const copia = Object.fromEntries(Object.entries(h).map(([nome, e]) => [nome, { ...e, eventoId: randomUUID(), userId: conta.id }]));
      for (const nome of ordem) await assinatura.processarEventos([copia[nome], copia[ordem[0]]]);
      await assinatura.processarEventos(Object.values(copia));

      const final = await prisma.assinaturaProfissional.findUniqueOrThrow({ where: { userId: conta.id } });
      expect({ ...final, userId: '', atualizadaEm: null }).toEqual({ ...esperado, userId: '', atualizadaEm: null });
      expect(await prisma.eventoAssinaturaProfissional.count({ where: { userId: conta.id } })).toBe(5);
      expect(await limite(conta)).toBe(vagas);
      expect((await consultar(conta)).estado).toBe('cancelada');
    }
  });

  it('a expiração atrasada não derruba a renovação, e a ativação atrasada não reabre a expirada', async () => {
    const renovada = await criarConta(1);
    await assinatura.processarEventos([evento(renovada, 'RENOVACAO', em(-2), [em(-2), em(28)])]);
    await assinatura.processarEventos([evento(renovada, 'EXPIRACAO', em(-3))]);
    expect((await consultar(renovada)).estado).toBe('ativa');

    const expirada = await criarConta(1);
    const fim = em(-1);
    await assinatura.processarEventos([evento(expirada, 'EXPIRACAO', fim)]);
    await assinatura.processarEventos([evento(expirada, 'ATIVACAO', em(-31), [em(-31), fim])]);
    expect(await consultar(expirada)).toMatchObject({ estado: 'expirada', vigenciaFim: fim.toISOString(), limiteAlunosAtivos: 1 });
  });

  it('a UNIQUE do banco impede o mesmo evento duas vezes, inclusive em entregas concorrentes', async () => {
    const personal = await criarConta(0);
    const ativacao = evento(personal, 'ATIVACAO', em(-1), [em(-1), em(29)]);
    await Promise.all(Array.from({ length: 6 }, () => assinatura.processarEventos([ativacao, ativacao])));

    expect(await prisma.eventoAssinaturaProfissional.count({ where: { provedor: 'teste', eventoId: ativacao.eventoId } })).toBe(1);
    expect(await limite(personal)).toBe(vagas);
    const { userId, provedor: nome, eventoId, tipo, ocorridoEm } = ativacao;
    await expect(prisma.eventoAssinaturaProfissional.create({ data: { userId, provedor: nome, eventoId, tipo, ocorridoEm } }))
      .rejects.toMatchObject({ code: 'P2002' });
  });

  it('eventos concorrentes de uma mesma conta convergem para a história completa', async () => {
    const personal = await criarConta(1);
    const eventos = [
      evento(personal, 'ATIVACAO', em(-60), [em(-60), em(-30)]),
      evento(personal, 'RENOVACAO', em(-30), [em(-30), em(0.5)]),
      evento(personal, 'CANCELAMENTO', em(-20)),
      evento(personal, 'RENOVACAO', em(-10), [em(-10), em(20)]),
    ];
    await Promise.all([...eventos, ...eventos].reverse().map((e) => assinatura.processarEventos([e])));
    expect(await consultar(personal)).toMatchObject({
      estado: 'ativa', vigenciaInicio: eventos[3].vigenciaInicio!.toISOString(), vigenciaFim: eventos[3].vigenciaFim!.toISOString(),
    });
  });

  it('não reduz um limite maior que as vagas da assinatura nem o limite de quem expirou', async () => {
    const ampliado = await criarConta(vagas + 5);
    await assinatura.processarEventos([evento(ampliado, 'ATIVACAO', em(-1), [em(-1), em(29)])]);
    expect(await limite(ampliado)).toBe(vagas + 5);
    await assinatura.processarEventos([evento(ampliado, 'EXPIRACAO', em(-0.5))]);
    expect(await limite(ampliado)).toBe(vagas + 5);
    expect((await consultar(ampliado)).estado).toBe('expirada');
  });

  it('guarda no banco o limite anterior do cadastro na primeira elevação, sem sobrescrever depois', async () => {
    const personal = await criarConta(3);
    const anterior = async () =>
      (await prisma.assinaturaProfissional.findUniqueOrThrow({ where: { userId: personal.id } })).limiteAlunosAtivosAnterior;
    await assinatura.processarEventos([evento(personal, 'ATIVACAO', em(-60), [em(-60), em(-30)])]);
    expect(await anterior()).toBeNull();
    expect(await limite(personal)).toBe(3);

    await assinatura.processarEventos([evento(personal, 'RENOVACAO', em(-1), [em(-1), em(29)])]);
    expect(await anterior()).toBe(3);
    expect(await limite(personal)).toBe(vagas);

    await assinatura.processarEventos([evento(personal, 'RENOVACAO', em(-0.5), [em(29), em(59)])]);
    expect(await anterior()).toBe(3);

    const semCadastro = await criarConta();
    await assinatura.processarEventos([evento(semCadastro, 'ATIVACAO', em(-1), [em(-1), em(29)])]);
    expect((await prisma.assinaturaProfissional.findUniqueOrThrow({ where: { userId: semCadastro.id } })).limiteAlunosAtivosAnterior).toBeNull();
  });

  it('o mesmo evento chegando para outra conta é avisado no log e não muda nenhuma das duas', async () => {
    const dona = await criarConta(1);
    const outra = await criarConta(1);
    const ativacao = evento(dona, 'ATIVACAO', em(-1), [em(-1), em(29)]);
    await assinatura.processarEventos([ativacao]);
    const avisos = jest.spyOn(assinatura['logger'], 'warn').mockImplementation(() => undefined);
    try {
      await assinatura.processarEventos([ativacao]);
      expect(avisos).not.toHaveBeenCalled();
      await assinatura.processarEventos([{ ...ativacao, userId: outra.id }]);
      expect(avisos).toHaveBeenCalledWith(
        `Evento teste/${ativacao.eventoId} ignorado para a conta ${outra.id}: já pertence à conta ${dona.id}.`,
      );
    } finally {
      avisos.mockRestore();
    }
    expect(await consultar(outra)).toMatchObject({ estado: 'sem-assinatura', limiteAlunosAtivos: 1 });
    expect(await consultar(dona)).toMatchObject({ estado: 'ativa', limiteAlunosAtivos: vagas });
    expect(await prisma.eventoAssinaturaProfissional.count({ where: { eventoId: ativacao.eventoId } })).toBe(1);
  });

  it('a expiração não alonga a vigência encurtada por um cancelamento com estorno', async () => {
    const personal = await criarConta(1);
    const fimEstorno = em(-20);
    await assinatura.processarEventos([evento(personal, 'EXPIRACAO', em(-1))]);
    await assinatura.processarEventos([evento(personal, 'CANCELAMENTO', fimEstorno, [null, fimEstorno])]);
    await assinatura.processarEventos([evento(personal, 'ATIVACAO', em(-31), [em(-31), em(-1)])]);
    expect(await consultar(personal)).toMatchObject({ estado: 'expirada', vigenciaFim: fimEstorno.toISOString() });
  });

  it('restaurar reconsulta o provedor, reaplica o acesso da própria conta e é idempotente', async () => {
    const personal = await criarConta(2);
    const alheia = await criarConta(2);
    const restaurar = (conta: Conta) => request(app.getHttpServer()).post(`${rota}/restauracao`).set('Authorization', conta.token);
    expect((await restaurar(personal).expect(200)).body).toMatchObject({ estado: 'sem-assinatura', limiteAlunosAtivos: 2 });

    const fim = em(12);
    provedor.publicar(evento(personal, 'RESTAURACAO', em(-1), [em(-18), fim]));
    const primeira = (await restaurar(personal).expect(200).expect('Cache-Control', 'no-store')).body;
    expect(primeira).toMatchObject({ estado: 'ativa', vigenciaFim: fim.toISOString(), limiteAlunosAtivos: vagas });
    expect((await restaurar(personal).expect(200)).body).toEqual(primeira);
    expect(await prisma.eventoAssinaturaProfissional.count({ where: { userId: personal.id } })).toBe(1);

    expect((await restaurar(alheia).expect(200)).body).toMatchObject({ estado: 'sem-assinatura', limiteAlunosAtivos: 2 });
  });

  it('responde 503 quando o provedor não responde e preserva a assinatura', async () => {
    const personal = await criarConta(1);
    await assinatura.processarEventos([evento(personal, 'ATIVACAO', em(-1), [em(-1), em(29)])]);
    provedor.falharNaProximaConsulta();
    await request(app.getHttpServer()).post(`${rota}/restauracao`).set('Authorization', personal.token).expect(503);
    expect((await consultar(personal)).estado).toBe('ativa');
  });

  it('apaga assinatura e eventos junto com a conta', async () => {
    const personal = await criarConta(1);
    await assinatura.processarEventos([evento(personal, 'ATIVACAO', em(-1), [em(-1), em(29)])]);
    await prisma.user.delete({ where: { id: personal.id } });
    expect(await prisma.assinaturaProfissional.count({ where: { userId: personal.id } })).toBe(0);
    expect(await prisma.eventoAssinaturaProfissional.count({ where: { userId: personal.id } })).toBe(0);
  });
});
