import { randomUUID } from 'node:crypto';

import type { ConsultaCotaProfissionalIa } from '@academia/contracts';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';

import { AppModule } from '../src/app.module';
import { AssinaturaProfissionalService } from '../src/assinatura-profissional/assinatura-profissional.service';
import { COTA_PROFISSIONAL_IA } from '../src/assinatura-profissional/oferta-assinatura-profissional';
import type { EventoCobranca, TipoEventoCobranca } from '../src/assinatura-profissional/projecao-assinatura';
import { AuthService } from '../src/auth/auth.service';
import { VALIDADE_RESERVA_COTA_IA_MS } from '../src/cota-profissional-ia/cota-profissional-ia';
import { CotaProfissionalIaService } from '../src/cota-profissional-ia/cota-profissional-ia.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildValidationPipe } from '../src/validation';

process.env.JWT_ACCESS_SECRET = randomUUID().repeat(2);
process.env.DATABASE_URL ||= 'postgresql://academia:academia@localhost:5433/academia_db';

const rota = '/api/v1/assinatura-profissional/cota-ia';
const DIA = 24 * 60 * 60 * 1_000;
const em = (dias: number) => new Date(Date.now() + dias * DIA);
const creditos = COTA_PROFISSIONAL_IA.creditosPorPeriodo;
interface Conta { id: string; token: string }

describe('Cota profissional de IA (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let assinatura: AssinaturaProfissionalService;
  let cota: CotaProfissionalIaService;
  const contas: string[] = [];

  async function criarConta(): Promise<Conta> {
    const email = `cota-ia-${randomUUID()}@test.local`;
    const { id } = await prisma.user.create({ data: { email, password: randomUUID() } });
    contas.push(id);
    const { accessToken } = await app.get(AuthService).login(id, email);
    return { id, token: `Bearer ${accessToken}` };
  }

  function evento(conta: Conta, tipo: TipoEventoCobranca, ocorridoEm: Date, vigencia: (Date | null)[] = []): EventoCobranca {
    return {
      provedor: 'teste', eventoId: randomUUID(), userId: conta.id, tipo, ocorridoEm,
      vigenciaInicio: vigencia[0] ?? null, vigenciaFim: vigencia[1] ?? null,
    };
  }

  /** Personal com assinatura profissional vigente de `inicio` a `fim`. */
  async function assinante(inicio = em(-3), fim = em(27)): Promise<Conta> {
    const conta = await criarConta();
    await assinatura.processarEventos([evento(conta, 'ATIVACAO', inicio, [inicio, fim])]);
    return conta;
  }

  async function consultar(conta: Conta): Promise<ConsultaCotaProfissionalIa> {
    const { body } = await request(app.getHttpServer()).get(rota).set('Authorization', conta.token)
      .expect(200).expect('Cache-Control', 'no-store');
    return body;
  }

  const saldo = async (conta: Conta) => (await consultar(conta)).saldo;
  const reservar = (conta: Conta, chave: string = randomUUID(), agora?: Date) =>
    cota.reservar({ userId: conta.id, chave, operacao: 'GERACAO_TREINO' }, agora);
  const usos = (conta: Conta) => prisma.usoCotaProfissionalIa.findMany({ where: { userId: conta.id } });

  /** Grava `quantos` créditos já consumidos no período que começa em `periodoInicio`. */
  async function consumir(conta: Conta, quantos: number, periodoInicio: Date) {
    const agora = new Date();
    await prisma.usoCotaProfissionalIa.createMany({
      data: Array.from({ length: quantos }, () => ({
        userId: conta.id, chaveIdempotencia: randomUUID(), operacao: 'AVALIACAO_TREINO' as const, estado: 'CONFIRMADO' as const,
        periodoInicio, reservadoEm: agora, expiraEm: agora, confirmadoEm: agora,
      })),
    });
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(buildValidationPipe());
    await app.init();
    prisma = app.get(PrismaService);
    assinatura = app.get(AssinaturaProfissionalService);
    cota = app.get(CotaProfissionalIaService);
  });

  afterAll(async () => {
    await prisma?.user.deleteMany({ where: { id: { in: contas } } });
    await app?.close();
  });

  it('exige identidade autenticada', async () => {
    await request(app.getHttpServer()).get(rota).expect(401);
  });

  it('a assinatura vigente concede a cota da configuração e renova no fim da vigência', async () => {
    const fim = em(27);
    const personal = await assinante(em(-3), fim);
    expect(await consultar(personal)).toEqual({
      recusa: null, creditosPorPeriodo: creditos, saldo: creditos,
      periodoFim: fim.toISOString(), proximaRenovacao: fim.toISOString(),
    });
  });

  it('sem assinatura, ou com a vigência encerrada, recusa com motivo tipado e não grava uso', async () => {
    const semAssinatura = await criarConta();
    const expirada = await assinante(em(-40), em(-10));
    for (const conta of [semAssinatura, expirada]) {
      expect(await consultar(conta)).toEqual({
        recusa: 'sem-assinatura-vigente', creditosPorPeriodo: creditos, saldo: 0, periodoFim: null, proximaRenovacao: null,
      });
      expect(await reservar(conta)).toEqual({ resultado: 'recusada', motivo: 'sem-assinatura-vigente' });
      expect(await usos(conta)).toHaveLength(0);
    }
  });

  it('renovação cancelada: os créditos valem até o fim do período e não há próxima renovação', async () => {
    const fim = em(27);
    const personal = await assinante(em(-3), fim);
    await assinatura.processarEventos([evento(personal, 'CANCELAMENTO', em(-1))]);
    expect(await consultar(personal)).toMatchObject({ recusa: null, saldo: creditos, periodoFim: fim.toISOString(), proximaRenovacao: null });
    expect(await reservar(personal)).toMatchObject({ resultado: 'reservada' });
  });

  it('operação concluída consome um crédito; pedidos repetidos da mesma operação não consomem em dobro', async () => {
    const personal = await assinante();
    const chave = randomUUID();

    expect(await reservar(personal, chave)).toMatchObject({ resultado: 'reservada' });
    expect(await saldo(personal)).toBe(creditos - 1);
    expect(await reservar(personal, chave)).toMatchObject({ resultado: 'em-andamento' });
    expect(await cota.confirmar(personal.id, chave)).toEqual({ resultado: 'confirmada' });
    expect(await cota.confirmar(personal.id, chave)).toEqual({ resultado: 'confirmada' });
    expect(await reservar(personal, chave)).toEqual({ resultado: 'ja-concluida' });
    expect(await cota.liberar(personal.id, chave, 'FALHA')).toEqual({ resultado: 'ja-confirmada' });

    expect(await saldo(personal)).toBe(creditos - 1);
    expect(await usos(personal)).toMatchObject([{ chaveIdempotencia: chave, estado: 'CONFIRMADO', operacao: 'GERACAO_TREINO' }]);
  });

  it('operação que falha ou termina por informação insuficiente não consome crédito', async () => {
    const personal = await assinante();
    const [falhou, faltouInformacao] = [randomUUID(), randomUUID()];
    await reservar(personal, falhou);
    await reservar(personal, faltouInformacao);
    expect(await saldo(personal)).toBe(creditos - 2);

    expect(await cota.liberar(personal.id, falhou, 'FALHA')).toEqual({ resultado: 'liberada' });
    expect(await cota.liberar(personal.id, faltouInformacao, 'INFORMACAO_INSUFICIENTE')).toEqual({ resultado: 'liberada' });
    expect(await cota.liberar(personal.id, falhou, 'FALHA')).toEqual({ resultado: 'liberada' });
    expect(await cota.confirmar(personal.id, falhou)).toEqual({ resultado: 'reserva-liberada' });

    expect(await saldo(personal)).toBe(creditos);
    expect((await usos(personal)).map((uso) => uso.motivoLiberacao).sort()).toEqual(['FALHA', 'INFORMACAO_INSUFICIENTE']);
  });

  it('pedidos concorrentes da MESMA operação reservam e consomem um único crédito', async () => {
    const personal = await assinante();
    const chave = randomUUID();

    const reservas = await Promise.all(Array.from({ length: 12 }, () => reservar(personal, chave)));
    expect(reservas.map((r) => r.resultado).sort()).toEqual(['reservada', ...Array<string>(11).fill('em-andamento')].sort());
    expect(await usos(personal)).toHaveLength(1);

    const confirmacoes = await Promise.all(Array.from({ length: 12 }, () => cota.confirmar(personal.id, chave)));
    expect(new Set(confirmacoes.map((c) => c.resultado))).toEqual(new Set(['confirmada']));
    expect(await saldo(personal)).toBe(creditos - 1);
    expect(await usos(personal)).toHaveLength(1);
  });

  it('pedidos concorrentes de operações DIFERENTES nunca passam da cota: o último crédito sai uma vez só', async () => {
    const inicio = em(-3);
    const personal = await assinante(inicio);
    await consumir(personal, creditos - 1, inicio);

    const reservas = await Promise.all(Array.from({ length: 10 }, () => reservar(personal)));
    expect(reservas.filter((r) => r.resultado === 'reservada')).toHaveLength(1);
    expect(reservas.filter((r) => r.resultado === 'recusada' && r.motivo === 'sem-credito')).toHaveLength(9);
    expect(await usos(personal)).toHaveLength(creditos);
    expect(await consultar(personal)).toMatchObject({ recusa: 'sem-credito', saldo: 0 });
  });

  it('confirmação e liberação concorrentes da mesma operação terminam em um único desfecho', async () => {
    const personal = await assinante();
    for (let rodada = 0; rodada < 5; rodada += 1) {
      const chave = randomUUID();
      await reservar(personal, chave);
      const [confirmacao, liberacao] = await Promise.all([cota.confirmar(personal.id, chave), cota.liberar(personal.id, chave, 'FALHA')]);
      const { estado } = await prisma.usoCotaProfissionalIa.findUniqueOrThrow({
        where: { userId_chaveIdempotencia: { userId: personal.id, chaveIdempotencia: chave } },
      });
      expect([confirmacao.resultado, liberacao.resultado]).toEqual(
        estado === 'CONFIRMADO' ? ['confirmada', 'ja-confirmada'] : ['reserva-liberada', 'liberada'],
      );
    }
    const confirmados = (await usos(personal)).filter((uso) => uso.estado === 'CONFIRMADO').length;
    expect(await saldo(personal)).toBe(creditos - confirmados);
  });

  it('o banco impõe a unicidade da chave de idempotência por conta', async () => {
    const personal = await assinante();
    const outro = await assinante();
    const chave = randomUUID();
    const agora = new Date();
    const uso = (userId: string) => ({
      userId, chaveIdempotencia: chave, operacao: 'GERACAO_TREINO' as const, estado: 'RESERVADO' as const,
      periodoInicio: agora, reservadoEm: agora, expiraEm: agora,
    });

    await prisma.usoCotaProfissionalIa.create({ data: uso(personal.id) });
    await expect(prisma.usoCotaProfissionalIa.create({ data: uso(personal.id) })).rejects.toMatchObject({ code: 'P2002' });
    await expect(prisma.usoCotaProfissionalIa.create({ data: uso(outro.id) })).resolves.toMatchObject({ userId: outro.id });
  });

  it('na renovação a cota volta cheia: a sobra não acumula e o período anterior não é cobrado de novo', async () => {
    const [inicio, virada, novoFim] = [em(-29), em(1), em(31)];
    const personal = await assinante(inicio, virada);
    await consumir(personal, 7, inicio);
    expect(await saldo(personal)).toBe(creditos - 7);

    // A loja cobra antes do vencimento: até a virada, o saldo do período atual continua valendo.
    await assinatura.processarEventos([evento(personal, 'RENOVACAO', em(-1), [virada, novoFim])]);
    expect(await consultar(personal)).toEqual({
      recusa: null, creditosPorPeriodo: creditos, saldo: creditos - 7,
      periodoFim: virada.toISOString(), proximaRenovacao: virada.toISOString(),
    });

    const depoisDaVirada = em(2);
    expect(await cota.consultar(personal.id, depoisDaVirada)).toEqual({
      recusa: null, creditosPorPeriodo: creditos, saldo: creditos,
      periodoFim: novoFim.toISOString(), proximaRenovacao: novoFim.toISOString(),
    });
    const chave = randomUUID();
    await reservar(personal, chave, depoisDaVirada);
    await cota.confirmar(personal.id, chave, depoisDaVirada);
    expect((await cota.consultar(personal.id, depoisDaVirada)).saldo).toBe(creditos - 1);
    expect(await saldo(personal)).toBe(creditos - 7);
    expect(await usos(personal)).toHaveLength(8);
  });

  it('renovação recebida depois de o período novo já ter começado concede a cota cheia na hora', async () => {
    const [inicio, virada, novoFim] = [em(-31), em(-1), em(29)];
    const personal = await assinante(inicio, virada);
    await consumir(personal, 7, inicio);
    expect(await consultar(personal)).toMatchObject({ recusa: 'sem-assinatura-vigente', saldo: 0 });

    await assinatura.processarEventos([evento(personal, 'RENOVACAO', virada, [virada, novoFim])]);
    expect(await consultar(personal)).toMatchObject({ recusa: null, saldo: creditos, proximaRenovacao: novoFim.toISOString() });
  });

  it('cota esgotada recusa por falta de crédito e volta inteira na renovação', async () => {
    const [inicio, virada] = [em(-29), em(1)];
    const personal = await assinante(inicio, virada);
    await consumir(personal, creditos, inicio);
    expect(await reservar(personal)).toEqual({ resultado: 'recusada', motivo: 'sem-credito' });

    // Renovação cobrada um dia antes: a cota nova só existe quando o período novo começa.
    await assinatura.processarEventos([evento(personal, 'RENOVACAO', em(-1), [virada, em(31)])]);
    expect(await reservar(personal)).toEqual({ resultado: 'recusada', motivo: 'sem-credito' });
    expect(await consultar(personal)).toMatchObject({ recusa: 'sem-credito', saldo: 0, proximaRenovacao: virada.toISOString() });

    const depoisDaVirada = em(2);
    expect(await cota.consultar(personal.id, depoisDaVirada)).toMatchObject({ recusa: null, saldo: creditos });
    expect(await reservar(personal, randomUUID(), depoisDaVirada)).toMatchObject({ resultado: 'reservada' });
    expect((await usos(personal)).filter((uso) => uso.periodoInicio.getTime() === virada.getTime())).toHaveLength(1);
  });

  it('período pago que ainda não começou não concede crédito antes da hora', async () => {
    const personal = await assinante(em(1), em(31));
    expect(await consultar(personal)).toMatchObject({ recusa: 'sem-assinatura-vigente', saldo: 0, periodoFim: null });
    expect(await reservar(personal)).toEqual({ resultado: 'recusada', motivo: 'sem-assinatura-vigente' });
    expect(await usos(personal)).toHaveLength(0);
  });

  it('a chave é única por execução: com outra operação é recusada, e a concluída segue concluída após a renovação', async () => {
    const [inicio, virada] = [em(-29), em(1)];
    const personal = await assinante(inicio, virada);
    const chave = randomUUID();
    await reservar(personal, chave);
    expect(await cota.reservar({ userId: personal.id, chave, operacao: 'AVALIACAO_TREINO' }))
      .toEqual({ resultado: 'chave-de-outra-operacao', operacaoGravada: 'GERACAO_TREINO' });
    await cota.confirmar(personal.id, chave);

    await assinatura.processarEventos([evento(personal, 'RENOVACAO', em(-1), [virada, em(31)])]);
    const depoisDaVirada = em(2);
    expect(await reservar(personal, chave, depoisDaVirada)).toEqual({ resultado: 'ja-concluida' });
    expect(await cota.consultar(personal.id, depoisDaVirada)).toMatchObject({ saldo: creditos });
    expect(await usos(personal)).toMatchObject([{ operacao: 'GERACAO_TREINO', estado: 'CONFIRMADO', periodoInicio: inicio }]);
  });

  it('reserva abandonada deixa de prender o crédito quando a validade passa', async () => {
    const inicio = em(-3);
    const personal = await assinante(inicio);
    await consumir(personal, creditos - 1, inicio);
    const abandonada = randomUUID();
    await reservar(personal, abandonada, new Date(Date.now() - VALIDADE_RESERVA_COTA_IA_MS + 60_000));
    expect(await saldo(personal)).toBe(0);
    expect(await reservar(personal)).toEqual({ resultado: 'recusada', motivo: 'sem-credito' });

    await prisma.usoCotaProfissionalIa.update({
      where: { userId_chaveIdempotencia: { userId: personal.id, chaveIdempotencia: abandonada } },
      data: { expiraEm: new Date(Date.now() - 1_000) },
    });
    expect(await saldo(personal)).toBe(1);
    expect(await reservar(personal)).toMatchObject({ resultado: 'reservada' });
    expect(await saldo(personal)).toBe(0);
  });

  it('a cota é do personal: o uso dele não cria cota nem consumo na conta do aluno, e vice-versa', async () => {
    const personal = await assinante();
    const aluno = await criarConta();
    const chave = randomUUID();
    await reservar(personal, chave);
    await cota.confirmar(personal.id, chave);

    expect(await consultar(aluno)).toMatchObject({ recusa: 'sem-assinatura-vigente', saldo: 0 });
    expect(await reservar(aluno, chave)).toEqual({ resultado: 'recusada', motivo: 'sem-assinatura-vigente' });
    expect(await cota.confirmar(aluno.id, chave)).toEqual({ resultado: 'reserva-inexistente' });
    expect(await usos(aluno)).toHaveLength(0);
    expect(await saldo(personal)).toBe(creditos - 1);
  });
});
