import { randomUUID } from 'node:crypto';

import type { ConsultaAssinaturaProfissional } from '@academia/contracts';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';

import { AppModule } from '../src/app.module';
import { AssinaturaProfissionalService } from '../src/assinatura-profissional/assinatura-profissional.service';
import { BlocosAdicionaisWorker } from '../src/assinatura-profissional/blocos-adicionais.worker';
import { OFERTA_ASSINATURA_PROFISSIONAL } from '../src/assinatura-profissional/oferta-assinatura-profissional';
import type { EventoCobranca } from '../src/assinatura-profissional/projecao-assinatura';
import type { EventoBlocoAdicional, TipoEventoBlocoAdicional } from '../src/assinatura-profissional/projecao-blocos-adicionais';
import { ProvedorCobrancaEmMemoria } from '../src/assinatura-profissional/provedor-cobranca-em-memoria';
import { ConviteAcompanhamentoMailer } from '../src/convites-acompanhamento/convite-acompanhamento.mailer';
import { FilaConviteAcompanhamentoWorker } from '../src/convites-acompanhamento/fila-convite-acompanhamento.worker';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildValidationPipe } from '../src/validation';

process.env.JWT_ACCESS_SECRET = randomUUID().repeat(2);
process.env.DATABASE_URL ||= 'postgresql://academia:academia@localhost:5433/academia_db';

const api = '/api/v1';
// Curto: a parte local do e-mail (prefixo + UUID) precisa caber em 64 caracteres.
const prefixo = `blc-${randomUUID().slice(0, 8)}`;
const DIA = 24 * 60 * 60 * 1_000;
const em = (dias: number) => new Date(Date.now() + dias * DIA);
const { assinatura: { vagas }, blocoAdicional: { vagas: vagasDoBloco } } = OFERTA_ASSINATURA_PROFISSIONAL;
interface Conta { id: string; email: string; token: string }

describe('Blocos adicionais de vagas (PostgreSQL)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let assinatura: AssinaturaProfissionalService;
  let provedor: ProvedorCobrancaEmMemoria;
  const enviarConvite = jest.fn<Promise<boolean>, [string, string]>();

  const http = () => request(app.getHttpServer());
  const post = (conta: Conta, path: string, body: object = {}) => http().post(`${api}${path}`).auth(conta.token, { type: 'bearer' }).send(body);

  async function criarConta(profissional = false, limiteAlunosAtivos?: number): Promise<Conta> {
    const conta = await prisma.user.create({ data: {
      email: `${prefixo}-${randomUUID()}@example.test`, password: randomUUID(), name: 'Conta de teste', emailVerifiedAt: new Date(),
      cadastroProfissional: profissional ? { create: {
        nome: 'Profissional CREF', estado: 'APROVADO', numeroRegistro: '123G', conselhoRegional: 'CREF', limiteAlunosAtivos,
        aprovadoEm: new Date(), revisadoEm: new Date(), revisorId: 'revisor-e2e', validadeCip: new Date('2099-12-31'),
      } } : undefined,
      liberacoesPilotoProfissional: profissional ? { create: { concedidoEm: new Date(), concedidoPor: 'operador-e2e' } } : undefined,
    } });
    const token = app.get(JwtService).sign({ sub: conta.id, email: conta.email }, { secret: process.env.JWT_ACCESS_SECRET });
    return { id: conta.id, email: conta.email, token };
  }

  const ativacao = (conta: Conta, fim = em(29)): EventoCobranca => ({
    provedor: 'teste', eventoId: randomUUID(), userId: conta.id, tipo: 'ATIVACAO', ocorridoEm: em(-1), vigenciaInicio: em(-1), vigenciaFim: fim,
  });

  function bloco(conta: Conta, blocoId: string, tipo: TipoEventoBlocoAdicional, ocorridoEm: Date, vigencia: (Date | null)[] = []): EventoBlocoAdicional {
    return {
      provedor: 'teste', eventoId: randomUUID(), userId: conta.id, blocoId, tipo, ocorridoEm,
      vigenciaInicio: vigencia[0] ?? null, vigenciaFim: vigencia[1] ?? null,
    };
  }
  const contratacao = (conta: Conta, blocoId: string = randomUUID(), fim = em(29)) => bloco(conta, blocoId, 'CONTRATACAO', em(-1), [em(-1), fim]);

  /** Personal com a Assinatura profissional vigente. */
  async function assinante(limiteAlunosAtivos = 1): Promise<Conta> {
    const personal = await criarConta(true, limiteAlunosAtivos);
    await assinatura.processarEventos([ativacao(personal)]);
    return personal;
  }

  async function consultar(conta: Conta): Promise<ConsultaAssinaturaProfissional> {
    return (await http().get(`${api}/assinatura-profissional`).auth(conta.token, { type: 'bearer' }).expect(200)).body;
  }
  const limite = async (conta: Conta) =>
    (await prisma.cadastroProfissional.findUniqueOrThrow({ where: { userId: conta.id } })).limiteAlunosAtivos;
  const gravada = (conta: Conta) => prisma.assinaturaProfissional.findUniqueOrThrow({ where: { userId: conta.id } });
  const vinculosAtivos = (personal: Conta) => prisma.vinculoAcompanhamento.count({ where: { personalId: personal.id, encerradoEm: null } });

  async function ocuparVagas(personal: Conta, quantidade: number): Promise<void> {
    const alunos = await Promise.all(Array.from({ length: quantidade }, () => criarConta()));
    await prisma.vinculoAcompanhamento.createMany({
      data: alunos.map((aluno) => ({ personalId: personal.id, alunoId: aluno.id, iniciadoEm: new Date() })),
    });
  }

  /** O aluno aceita um convite novo do personal pelas rotas e devolve o corpo que ELE recebeu. */
  async function aceitarConvite(personal: Conta, aluno: Conta): Promise<{ estado: string }> {
    await post(personal, '/convites-acompanhamento', { email: aluno.email }).expect(200, { estado: 'enviado' });
    const credencial = [...enviarConvite.mock.calls].reverse().find(([para]) => para === aluno.email)![1];
    return (await post(aluno, '/convites-acompanhamento/aceitar', { token: credencial }).expect(200)).body;
  }

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ConviteAcompanhamentoMailer).useValue({ send: enviarConvite })
      // As varreduras periódicas ficam fora: cada teste as dispara quando quer.
      .overrideProvider(FilaConviteAcompanhamentoWorker).useValue({})
      .overrideProvider(BlocosAdicionaisWorker).useValue({})
      .compile();
    app = modulo.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(buildValidationPipe());
    await app.init();
    prisma = app.get(PrismaService);
    assinatura = app.get(AssinaturaProfissionalService);
    provedor = app.get(ProvedorCobrancaEmMemoria);
  });

  beforeEach(() => { enviarConvite.mockReset().mockResolvedValue(true); });
  afterEach(() => provedor?.limpar());

  afterAll(async () => {
    await prisma?.user.deleteMany({ where: { email: { startsWith: prefixo } } });
    await app?.close();
  });

  it('o bloco confirmado soma as vagas do bloco, e a consulta mostra capacidade, blocos contratados e o preço da configuração', async () => {
    const personal = await assinante();
    expect(await consultar(personal)).toMatchObject({ limiteAlunosAtivos: vagas, capacidadeTotal: vagas, blocosAdicionais: 0 });

    await assinatura.processarEventosDeBlocos([contratacao(personal)]);

    expect(await limite(personal)).toBe(vagas + vagasDoBloco);
    expect(await consultar(personal)).toMatchObject({
      estado: 'ativa', limiteAlunosAtivos: vagas + vagasDoBloco, capacidadeTotal: vagas + vagasDoBloco, blocosAdicionais: 1,
      oferta: { moeda: 'BRL', periodicidade: 'mensal', blocoAdicional: OFERTA_ASSINATURA_PROFISSIONAL.blocoAdicional },
    });
    expect(await gravada(personal)).toMatchObject({
      capacidade: vagas + vagasDoBloco, blocosAdicionais: 1, capacidadeAplicada: vagas + vagasDoBloco, limiteAlunosAtivosAnterior: 1,
    });
  });

  it('quem nunca assinou não recebe capacidade nem blocos na consulta, mesmo com bloco registrado', async () => {
    const personal = await criarConta(true, 4);
    await assinatura.processarEventosDeBlocos([contratacao(personal)]);
    const consulta = await consultar(personal);
    expect(consulta).toMatchObject({ estado: 'sem-assinatura', limiteAlunosAtivos: 4 });
    expect(consulta).not.toHaveProperty('capacidadeTotal');
    expect(consulta).not.toHaveProperty('blocosAdicionais');
  });

  it('chega à mesma capacidade em qualquer ordem, com repetidos, gravando cada evento uma vez e contando cada bloco uma vez', async () => {
    const historia = (conta: Conta) => {
      const a = randomUUID();
      const b = randomUUID();
      return [
        bloco(conta, a, 'CONTRATACAO', em(-70), [em(-70), em(-40)]),
        bloco(conta, a, 'CONTRATACAO', em(-70), [em(-70), em(-40)]),
        bloco(conta, a, 'RENOVACAO', em(-40), [em(-40), em(-10)]),
        bloco(conta, a, 'EXPIRACAO', em(-10)),
        bloco(conta, a, 'RENOVACAO', em(-5), [em(-5), em(25)]),
        bloco(conta, a, 'CANCELAMENTO', em(-1)),
        bloco(conta, b, 'CONTRATACAO', em(-3), [em(-3), em(27)]),
        bloco(conta, b, 'EXPIRACAO', em(-4)),
      ];
    };
    const ordens = [[0, 1, 2, 3, 4, 5, 6, 7], [7, 6, 5, 4, 3, 2, 1, 0], [5, 3, 7, 0, 6, 2, 4, 1], [4, 6, 1, 5, 0, 7, 3, 2]];
    for (const ordem of ordens) {
      const personal = await assinante();
      const eventos = historia(personal);
      for (const i of ordem) await assinatura.processarEventosDeBlocos([eventos[i], eventos[ordem[0]]]);
      await assinatura.processarEventosDeBlocos(eventos);

      expect(await prisma.eventoBlocoAdicional.count({ where: { userId: personal.id } })).toBe(eventos.length);
      expect(await limite(personal)).toBe(vagas + 2 * vagasDoBloco);
      expect(await consultar(personal)).toMatchObject({ capacidadeTotal: vagas + 2 * vagasDoBloco, blocosAdicionais: 2 });
      const blocos = await prisma.blocoAdicional.findMany({ where: { userId: personal.id }, orderBy: { vigenciaFim: 'asc' } });
      // Mesma projeção em toda ordem: o bloco renovado e depois cancelado, e o contratado após a expiração atrasada.
      expect(blocos.map(({ vigenciaInicio, vigenciaFim, canceladoEm, ultimoEventoEm }) => [vigenciaInicio, vigenciaFim, canceladoEm, ultimoEventoEm]))
        .toEqual([[eventos[4].vigenciaInicio, eventos[4].vigenciaFim, eventos[5].ocorridoEm, eventos[5].ocorridoEm],
          [eventos[6].vigenciaInicio, eventos[6].vigenciaFim, null, eventos[6].ocorridoEm]]);
    }
  });

  it('a UNIQUE do banco impede o mesmo evento duas vezes, e entregas concorrentes do mesmo bloco não dobram a capacidade', async () => {
    const personal = await assinante();
    const blocoId = randomUUID();
    const evento = contratacao(personal, blocoId);
    const reconfirmacoes = Array.from({ length: 4 }, () => contratacao(personal, blocoId));
    await Promise.all([...Array.from({ length: 4 }, () => evento), ...reconfirmacoes].map((e) => assinatura.processarEventosDeBlocos([e, e])));

    expect(await prisma.eventoBlocoAdicional.count({ where: { provedor: 'teste', eventoId: evento.eventoId } })).toBe(1);
    expect(await prisma.blocoAdicional.count({ where: { userId: personal.id } })).toBe(1);
    expect(await limite(personal)).toBe(vagas + vagasDoBloco);
    expect((await consultar(personal)).blocosAdicionais).toBe(1);
    const { userId, provedor: nome, eventoId, tipo, ocorridoEm } = evento;
    await expect(prisma.eventoBlocoAdicional.create({ data: { userId, provedor: nome, eventoId, blocoId, tipo, ocorridoEm } }))
      .rejects.toMatchObject({ code: 'P2002' });
    await expect(prisma.blocoAdicional.create({ data: { userId, provedor: nome, blocoId, ultimoEventoEm: ocorridoEm } }))
      .rejects.toMatchObject({ code: 'P2002' });
  });

  it('o bloco que chega antes da assinatura só vale quando ela é confirmada, e não vale com ela vencida', async () => {
    const personal = await criarConta(true, 2);
    await assinatura.processarEventosDeBlocos([contratacao(personal)]);
    expect(await limite(personal)).toBe(2);

    const vencida = ativacao(personal, em(-0.5));
    await assinatura.processarEventos([{ ...vencida, ocorridoEm: em(-31), vigenciaInicio: em(-31) }]);
    expect(await limite(personal)).toBe(2);
    expect((await gravada(personal)).capacidadeAplicada).toBeNull();

    await assinatura.processarEventos([{ ...ativacao(personal), tipo: 'RENOVACAO' }]);
    expect(await limite(personal)).toBe(vagas + vagasDoBloco);
    expect(await gravada(personal)).toMatchObject({ capacidadeAplicada: vagas + vagasDoBloco, limiteAlunosAtivosAnterior: 2 });
  });

  it('a vaga que o bloco abre é preenchida pela fila, e o aluno em espera recebe só o estado neutro', async () => {
    const personal = await assinante();
    await ocuparVagas(personal, vagas);
    const [primeiro, segundo] = await Promise.all([criarConta(), criarConta()]);

    const espera = await aceitarConvite(personal, primeiro);
    expect(espera).toEqual({ estado: 'aguardando-vaga', expiraEm: expect.any(String) });
    expect(JSON.stringify(espera)).not.toMatch(/assinatura|bloco|adicional|renov|venc/i);
    expect(await vinculosAtivos(personal)).toBe(vagas);

    await assinatura.processarEventosDeBlocos([contratacao(personal)]);

    expect(await vinculosAtivos(personal)).toBe(vagas + 1);
    expect(await prisma.vinculoAcompanhamento.count({ where: { personalId: personal.id, alunoId: primeiro.id, encerradoEm: null } })).toBe(1);
    expect((await aceitarConvite(personal, segundo)).estado).toBe('aceito');
    expect(await vinculosAtivos(personal)).toBe(vagas + 2);
  });

  it('o fim do bloco baixa o limite sem encerrar vínculos: o excedente só impede novos vínculos', async () => {
    const personal = await assinante();
    const blocoId = randomUUID();
    await assinatura.processarEventosDeBlocos([contratacao(personal, blocoId)]);
    await ocuparVagas(personal, vagas + 2);

    await assinatura.processarEventosDeBlocos([bloco(personal, blocoId, 'EXPIRACAO', em(-0.1))]);

    expect(await limite(personal)).toBe(vagas);
    expect(await vinculosAtivos(personal)).toBe(vagas + 2);
    expect(await consultar(personal)).toMatchObject({ limiteAlunosAtivos: vagas, capacidadeTotal: vagas, blocosAdicionais: 0, vinculosAtivos: vagas + 2 });
    const novo = await criarConta();
    expect((await aceitarConvite(personal, novo)).estado).toBe('aguardando-vaga');
    expect(await vinculosAtivos(personal)).toBe(vagas + 2);

    // A renovação atrasada do mesmo bloco, posterior à expiração, devolve as vagas e a fila anda.
    await assinatura.processarEventosDeBlocos([bloco(personal, blocoId, 'RENOVACAO', em(-0.05), [em(-0.05), em(29)])]);
    expect(await limite(personal)).toBe(vagas + vagasDoBloco);
    expect(await vinculosAtivos(personal)).toBe(vagas + 3);
  });

  it('o fim do bloco não baixa o limite abaixo do que o cadastro tinha antes nem um limite que não veio da assinatura', async () => {
    const comLimiteMaior = await assinante(vagas + 2);
    const blocoA = randomUUID();
    await assinatura.processarEventosDeBlocos([contratacao(comLimiteMaior, blocoA)]);
    expect(await limite(comLimiteMaior)).toBe(vagas + vagasDoBloco);
    await assinatura.processarEventosDeBlocos([bloco(comLimiteMaior, blocoA, 'EXPIRACAO', em(-0.1))]);
    expect(await limite(comLimiteMaior)).toBe(vagas + 2);

    const ajustado = await assinante();
    const blocoB = randomUUID();
    await assinatura.processarEventosDeBlocos([contratacao(ajustado, blocoB)]);
    await prisma.cadastroProfissional.update({ where: { userId: ajustado.id }, data: { limiteAlunosAtivos: 40 } });
    await assinatura.processarEventosDeBlocos([bloco(ajustado, blocoB, 'EXPIRACAO', em(-0.1))]);
    expect(await limite(ajustado)).toBe(40);
  });

  it('o bloco que vence sem evento do provedor deixa de somar vagas na varredura, pelo relógio informado', async () => {
    const personal = await assinante();
    const outro = await assinante();
    await assinatura.processarEventos([{ ...ativacao(personal, em(90)), tipo: 'RENOVACAO' }, { ...ativacao(outro, em(90)), tipo: 'RENOVACAO' }]);
    await assinatura.processarEventosDeBlocos([contratacao(personal, randomUUID(), em(10)), contratacao(outro, randomUUID(), em(40))]);

    await assinatura.reaplicarCapacidadesVencidas(em(9));
    expect(await limite(personal)).toBe(vagas + vagasDoBloco);

    await assinatura.reaplicarCapacidadesVencidas(em(11));
    expect(await limite(personal)).toBe(vagas);
    expect(await gravada(personal)).toMatchObject({ capacidade: vagas, blocosAdicionais: 0, capacidadeAplicada: vagas });
    expect(await limite(outro)).toBe(vagas + vagasDoBloco);
  });

  it('o bloco que vence com a assinatura já vencida devolve o limite: a varredura segue selecionando a conta até lá', async () => {
    const personal = await criarConta(true, 1);
    // Assinatura que vence em 5 dias e bloco que vence em 8: o bloco termina dentro da tolerância.
    await assinatura.processarEventos([ativacao(personal, em(5))]);
    await assinatura.processarEventosDeBlocos([contratacao(personal, randomUUID(), em(8))]);
    await ocuparVagas(personal, vagas + 1);
    expect(await limite(personal)).toBe(vagas + vagasDoBloco);

    // Dia 6: assinatura na tolerância, bloco ainda vigente — nada muda.
    await assinatura.reaplicarCapacidadesVencidas(em(6));
    expect(await limite(personal)).toBe(vagas + vagasDoBloco);

    // Dia 9: o bloco venceu sem evento, com a assinatura ainda vencida.
    await assinatura.reaplicarCapacidadesVencidas(em(9));
    expect(await limite(personal)).toBe(vagas);
    expect(await gravada(personal)).toMatchObject({ capacidade: vagas, blocosAdicionais: 0, capacidadeAplicada: vagas });
    expect(await vinculosAtivos(personal)).toBe(vagas + 1);

    // O mesmo pelo evento de expiração, em outra conta, e sem baixar do limite anterior do cadastro.
    const comLimiteMaior = await criarConta(true, vagas + 2);
    const blocoId = randomUUID();
    await assinatura.processarEventos([ativacao(comLimiteMaior, em(5))]);
    await assinatura.processarEventosDeBlocos([contratacao(comLimiteMaior, blocoId, em(8))]);
    expect(await limite(comLimiteMaior)).toBe(vagas + vagasDoBloco);
    await assinatura.processarEventosDeBlocos([bloco(comLimiteMaior, blocoId, 'EXPIRACAO', em(-0.1))], em(6));
    expect(await limite(comLimiteMaior)).toBe(vagas + 2);

    // A renovação reencontra a capacidade da oferta, sem resíduo do bloco vencido.
    await assinatura.processarEventos([{ ...ativacao(personal, em(40)), tipo: 'RENOVACAO', ocorridoEm: em(9), vigenciaInicio: em(9) }], em(10));
    expect(await limite(personal)).toBe(vagas);
    expect(await gravada(personal)).toMatchObject({ capacidade: vagas, blocosAdicionais: 0, capacidadeAplicada: vagas });
  });

  it('sem instante informado, a entrada dos eventos e a varredura usam o relógio do banco', async () => {
    const personal = await assinante();
    // Vigência do bloco já encerrada pelo relógio real: confirmada agora, não soma vagas.
    await assinatura.processarEventosDeBlocos([bloco(personal, randomUUID(), 'CONTRATACAO', em(-40), [em(-40), em(-10)])]);
    expect(await limite(personal)).toBe(vagas);

    // Processamento com hora antiga, em que os dois blocos ainda valiam: a varredura, pelo relógio do banco, os retira.
    await assinatura.processarEventosDeBlocos([bloco(personal, randomUUID(), 'CONTRATACAO', em(-35), [em(-35), em(-5)])], em(-20));
    expect(await limite(personal)).toBe(vagas + 2 * vagasDoBloco);
    for (let passagem = 0; passagem < 50 && (await gravada(personal)).blocosAdicionais > 0; passagem++) {
      await assinatura.reaplicarCapacidadesVencidas();
    }
    expect(await limite(personal)).toBe(vagas);
    expect(await gravada(personal)).toMatchObject({ blocosAdicionais: 0, capacidadeAplicada: vagas });
  });

  it('o bloco que já pertence a outra conta é avisado no log e não soma vagas a mais ninguém', async () => {
    const dona = await assinante();
    const alheia = await assinante();
    const evento = contratacao(dona);
    await assinatura.processarEventosDeBlocos([evento]);
    const avisos = jest.spyOn(assinatura['logger'], 'warn').mockImplementation(() => undefined);
    try {
      const alheio = { ...contratacao(alheia, evento.blocoId) };
      await assinatura.processarEventosDeBlocos([alheio]);
      expect(avisos).toHaveBeenCalledWith(
        `Evento teste/${alheio.eventoId} ignorado para a conta ${alheia.id}: o bloco ${evento.blocoId} já pertence à conta ${dona.id}.`,
      );
    } finally {
      avisos.mockRestore();
    }
    expect(await limite(alheia)).toBe(vagas);
    expect(await limite(dona)).toBe(vagas + vagasDoBloco);
    expect(await prisma.eventoBlocoAdicional.count({ where: { userId: alheia.id } })).toBe(0);
  });

  it('restaurar reaplica os blocos que o provedor conhece da conta e é idempotente', async () => {
    const personal = await criarConta(true, 2);
    provedor.publicar(ativacao(personal));
    provedor.publicarDeBlocos(contratacao(personal), contratacao(await assinante()));

    const primeira = (await post(personal, '/assinatura-profissional/restauracao').expect(200)).body;
    expect(primeira).toMatchObject({ estado: 'ativa', limiteAlunosAtivos: vagas + vagasDoBloco, capacidadeTotal: vagas + vagasDoBloco, blocosAdicionais: 1 });
    expect((await post(personal, '/assinatura-profissional/restauracao').expect(200)).body).toEqual(primeira);
    expect(await prisma.eventoBlocoAdicional.count({ where: { userId: personal.id } })).toBe(1);
  });

  it('apaga blocos e eventos de bloco junto com a conta', async () => {
    const personal = await assinante();
    await assinatura.processarEventosDeBlocos([contratacao(personal)]);
    await prisma.user.delete({ where: { id: personal.id } });
    expect(await prisma.blocoAdicional.count({ where: { userId: personal.id } })).toBe(0);
    expect(await prisma.eventoBlocoAdicional.count({ where: { userId: personal.id } })).toBe(0);
  });
});
