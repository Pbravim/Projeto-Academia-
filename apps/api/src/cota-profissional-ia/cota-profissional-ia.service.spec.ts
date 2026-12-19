import { COTA_PROFISSIONAL_IA } from '../assinatura-profissional/oferta-assinatura-profissional';
import type { PrismaService } from '../prisma/prisma.service';

import { VALIDADE_RESERVA_COTA_IA_MS } from './cota-profissional-ia';
import { CotaProfissionalIaService } from './cota-profissional-ia.service';

const MINUTO = 60_000;
const DIA = 24 * 60 * MINUTO;
const agora = new Date('2027-03-10T12:00:00.000Z');
const em = (dias: number) => new Date(agora.getTime() + dias * DIA);
const depois = (ms: number) => new Date(agora.getTime() + ms);
const creditos = COTA_PROFISSIONAL_IA.creditosPorPeriodo;
const personal = 'personal-1';

interface Assinatura { vigenciaInicio: Date | null; vigenciaFim: Date | null; canceladaEm: Date | null }
interface Uso {
  userId: string; chaveIdempotencia: string; operacao: string; estado: string; periodoInicio: Date;
  reservadoEm: Date; expiraEm: Date; confirmadoEm: Date | null; liberadoEm: Date | null; motivoLiberacao: string | null;
}
interface FiltroDeUsados {
  userId: string; periodoInicio: Date;
  OR: [{ estado: 'CONFIRMADO' }, { estado: 'RESERVADO'; expiraEm: { gt: Date } }];
}
interface ChaveUnica { userId_chaveIdempotencia: { userId: string; chaveIdempotencia: string } }

/** Banco falso mínimo que IMPÕE a UNIQUE (user_id, chave_idempotencia), como o schema. */
function bancoFalso(assinaturas: Record<string, Assinatura> = {}) {
  const usos: Uso[] = [];
  const sql: string[] = [];
  const achar = ({ userId_chaveIdempotencia: c }: ChaveUnica) =>
    usos.find((u) => u.userId === c.userId && u.chaveIdempotencia === c.chaveIdempotencia);
  const tx = {
    $queryRaw: jest.fn((partes: TemplateStringsArray, userId: string) => {
      sql.push(partes.join('?'));
      return Promise.resolve(userId in assinaturas ? [assinaturas[userId]] : []);
    }),
    assinaturaProfissional: {
      findUnique: jest.fn(({ where }: { where: { userId: string } }) => Promise.resolve(assinaturas[where.userId] ?? null)),
    },
    usoCotaProfissionalIa: {
      findUnique: jest.fn(({ where }: { where: ChaveUnica }) => Promise.resolve(achar(where) ?? null)),
      create: jest.fn(({ data }: { data: Uso }) => {
        if (achar({ userId_chaveIdempotencia: data })) throw new Error('Unique constraint failed');
        usos.push({ ...data });
        return Promise.resolve(data);
      }),
      update: jest.fn(({ where, data }: { where: ChaveUnica; data: Partial<Uso> }) => Promise.resolve(Object.assign(achar(where)!, data))),
      count: jest.fn(({ where }: { where: FiltroDeUsados }) => Promise.resolve(usos.filter((u) => u.userId === where.userId
        && u.periodoInicio.getTime() === where.periodoInicio.getTime()
        && (u.estado === 'CONFIRMADO' || (u.estado === 'RESERVADO' && u.expiraEm > where.OR[1].expiraEm.gt))).length)),
    },
  };
  const prisma = { ...tx, $transaction: jest.fn((fn: (cliente: typeof tx) => Promise<unknown>) => fn(tx)) };
  return { prisma: prisma as unknown as PrismaService, usos, sql, assinaturas };
}

const vigente = (inicio = em(-10), fim = em(20)): Assinatura => ({ vigenciaInicio: inicio, vigenciaFim: fim, canceladaEm: null });

function montar(assinaturas: Record<string, Assinatura> = { [personal]: vigente() }) {
  const banco = bancoFalso(assinaturas);
  const cota = new CotaProfissionalIaService(banco.prisma);
  const reservar = (chave: string, quando = agora, userId = personal) =>
    cota.reservar({ userId, chave, operacao: 'GERACAO_TREINO' }, quando);
  const saldo = async (quando = agora, userId = personal) => (await cota.consultar(userId, quando)).saldo;
  return { ...banco, cota, reservar, saldo };
}

/** Preenche o período com usos confirmados, sem passar pelo serviço. */
function consumir(usos: Uso[], quantos: number, periodoInicio: Date, userId = personal) {
  for (let i = 0; i < quantos; i += 1) {
    usos.push({
      userId, chaveIdempotencia: `anterior-${periodoInicio.toISOString()}-${i}`, operacao: 'AVALIACAO_TREINO', estado: 'CONFIRMADO',
      periodoInicio, reservadoEm: agora, expiraEm: agora, confirmadoEm: agora, liberadoEm: null, motivoLiberacao: null,
    });
  }
}

describe('CotaProfissionalIaService', () => {
  describe('consulta do saldo', () => {
    it('com assinatura vigente, concede os créditos da configuração e renova no fim da vigência', async () => {
      const { cota } = montar();
      expect(await cota.consultar(personal, agora)).toEqual({
        recusa: null, creditosPorPeriodo: creditos, saldo: creditos,
        periodoFim: em(20).toISOString(), proximaRenovacao: em(20).toISOString(),
      });
    });

    it('sem assinatura, não há saldo nem renovação, e a recusa é tipada', async () => {
      const { cota } = montar({});
      expect(await cota.consultar(personal, agora)).toEqual({
        recusa: 'sem-assinatura-vigente', creditosPorPeriodo: creditos, saldo: 0, periodoFim: null, proximaRenovacao: null,
      });
    });

    it('vigência encerrada não é vigente, nem no instante exato do fim', async () => {
      const { cota } = montar({ [personal]: vigente(em(-30), agora) });
      expect((await cota.consultar(personal, agora)).recusa).toBe('sem-assinatura-vigente');
      expect((await cota.consultar(personal, depois(-1))).recusa).toBeNull();
    });

    it('renovação cancelada mantém o saldo até o fim do período, sem próxima renovação', async () => {
      const { cota } = montar({ [personal]: { ...vigente(), canceladaEm: em(-1) } });
      expect(await cota.consultar(personal, agora)).toMatchObject({
        recusa: null, saldo: creditos, periodoFim: em(20).toISOString(), proximaRenovacao: null,
      });
    });

    it('sem saldo, informa a recusa por falta de crédito e nunca saldo negativo', async () => {
      const { cota, usos } = montar();
      consumir(usos, creditos + 2, em(-10));
      expect(await cota.consultar(personal, agora)).toMatchObject({ recusa: 'sem-credito', saldo: 0 });
    });
  });

  describe('reserva, confirmação e liberação', () => {
    it('a reserva segura um crédito e a confirmação o consome uma única vez', async () => {
      const { cota, reservar, saldo, usos } = montar();
      expect(await reservar('op-1')).toEqual({ resultado: 'reservada', expiraEm: depois(VALIDADE_RESERVA_COTA_IA_MS) });
      expect(await saldo()).toBe(creditos - 1);
      expect(await cota.confirmar(personal, 'op-1', depois(MINUTO))).toEqual({ resultado: 'confirmada' });
      expect(await cota.confirmar(personal, 'op-1', depois(2 * MINUTO))).toEqual({ resultado: 'confirmada' });
      expect(await saldo(em(1))).toBe(creditos - 1);
      expect(usos).toHaveLength(1);
      expect(usos[0]).toMatchObject({ estado: 'CONFIRMADO', confirmadoEm: depois(MINUTO), operacao: 'GERACAO_TREINO', periodoInicio: em(-10) });
    });

    it('pedido repetido com a mesma chave não reserva nem consome em dobro', async () => {
      const { cota, reservar, saldo, usos } = montar();
      await reservar('op-1');
      expect(await reservar('op-1', depois(MINUTO))).toEqual({ resultado: 'em-andamento', expiraEm: depois(VALIDADE_RESERVA_COTA_IA_MS) });
      await cota.confirmar(personal, 'op-1', depois(2 * MINUTO));
      expect(await reservar('op-1', depois(3 * MINUTO))).toEqual({ resultado: 'ja-concluida' });
      expect(await saldo()).toBe(creditos - 1);
      expect(usos).toHaveLength(1);
    });

    it.each(['FALHA', 'INFORMACAO_INSUFICIENTE'] as const)('operação encerrada por %s devolve o crédito', async (motivo) => {
      const { cota, reservar, saldo, usos } = montar();
      await reservar('op-1');
      expect(await cota.liberar(personal, 'op-1', motivo, depois(MINUTO))).toEqual({ resultado: 'liberada' });
      expect(await cota.liberar(personal, 'op-1', motivo, depois(2 * MINUTO))).toEqual({ resultado: 'liberada' });
      expect(await saldo()).toBe(creditos);
      expect(usos[0]).toMatchObject({ estado: 'LIBERADO', liberadoEm: depois(MINUTO), motivoLiberacao: motivo, confirmadoEm: null });
    });

    it('a mesma chave pode tentar de novo depois de liberada, e só então consome', async () => {
      const { cota, reservar, saldo, usos } = montar();
      await reservar('op-1');
      await cota.liberar(personal, 'op-1', 'FALHA', depois(MINUTO));
      expect(await reservar('op-1', depois(2 * MINUTO))).toEqual({ resultado: 'reservada', expiraEm: depois(2 * MINUTO + VALIDADE_RESERVA_COTA_IA_MS) });
      await cota.confirmar(personal, 'op-1', depois(3 * MINUTO));
      expect(await saldo()).toBe(creditos - 1);
      expect(usos).toHaveLength(1);
      expect(usos[0]).toMatchObject({ estado: 'CONFIRMADO', liberadoEm: null, motivoLiberacao: null });
    });

    it('crédito já consumido não é devolvido por uma liberação tardia', async () => {
      const { cota, reservar, saldo } = montar();
      await reservar('op-1');
      await cota.confirmar(personal, 'op-1', agora);
      expect(await cota.liberar(personal, 'op-1', 'FALHA', agora)).toEqual({ resultado: 'ja-confirmada' });
      expect(await saldo()).toBe(creditos - 1);
    });

    it('reserva liberada não pode ser confirmada', async () => {
      const { cota, reservar, saldo } = montar();
      await reservar('op-1');
      await cota.liberar(personal, 'op-1', 'INFORMACAO_INSUFICIENTE', agora);
      expect(await cota.confirmar(personal, 'op-1', agora)).toEqual({ resultado: 'reserva-liberada' });
      expect(await saldo()).toBe(creditos);
    });

    it('confirmar ou liberar uma chave desconhecida não cria uso', async () => {
      const { cota, usos } = montar();
      expect(await cota.confirmar(personal, 'nunca-reservada', agora)).toEqual({ resultado: 'reserva-inexistente' });
      expect(await cota.liberar(personal, 'nunca-reservada', 'FALHA', agora)).toEqual({ resultado: 'reserva-inexistente' });
      expect(usos).toHaveLength(0);
    });

    it('a chave de idempotência vale por conta: outra conta com a mesma chave tem o seu próprio uso', async () => {
      const { cota, reservar, saldo } = montar({ [personal]: vigente(), outro: vigente() });
      await reservar('op-1');
      expect(await reservar('op-1', agora, 'outro')).toMatchObject({ resultado: 'reservada' });
      expect(await cota.confirmar('outro', 'op-1', agora)).toEqual({ resultado: 'confirmada' });
      expect(await cota.liberar(personal, 'op-1', 'FALHA', agora)).toEqual({ resultado: 'liberada' });
      expect([await saldo(), await saldo(agora, 'outro')]).toEqual([creditos, creditos - 1]);
    });

    it.each(['', '   ', 'x'.repeat(201)])('rejeita chave de idempotência inválida (%#)', async (chave) => {
      const { cota, reservar, usos } = montar();
      await expect(reservar(chave)).rejects.toThrow(RangeError);
      await expect(cota.confirmar(personal, chave, agora)).rejects.toThrow(RangeError);
      await expect(cota.liberar(personal, chave, 'FALHA', agora)).rejects.toThrow(RangeError);
      expect(usos).toHaveLength(0);
    });

    it('serializa as operações da conta travando a linha da assinatura', async () => {
      const { cota, reservar, sql } = montar();
      await reservar('op-1');
      await cota.confirmar(personal, 'op-1', agora);
      await cota.liberar(personal, 'op-1', 'FALHA', agora);
      expect(sql).toHaveLength(3);
      for (const consulta of sql) expect(consulta).toMatch(/FROM assinaturas_profissionais[\s\S]*FOR UPDATE/);
    });
  });

  describe('recusas', () => {
    it('sem assinatura vigente, recusa com motivo tipado e não grava uso', async () => {
      const semAssinatura = montar({});
      expect(await semAssinatura.reservar('op-1')).toEqual({ resultado: 'recusada', motivo: 'sem-assinatura-vigente' });
      const expirada = montar({ [personal]: vigente(em(-40), em(-10)) });
      expect(await expirada.reservar('op-1')).toEqual({ resultado: 'recusada', motivo: 'sem-assinatura-vigente' });
      expect([...semAssinatura.usos, ...expirada.usos]).toHaveLength(0);
    });

    it('com a cota esgotada, recusa por falta de crédito; o último crédito ainda é concedido', async () => {
      const { reservar, usos } = montar();
      consumir(usos, creditos - 1, em(-10));
      expect(await reservar('ultimo')).toMatchObject({ resultado: 'reservada' });
      expect(await reservar('alem-da-cota')).toEqual({ resultado: 'recusada', motivo: 'sem-credito' });
      expect(usos).toHaveLength(creditos);
    });

    it('reserva em andamento de outra operação também ocupa crédito', async () => {
      const { reservar, usos } = montar();
      consumir(usos, creditos - 1, em(-10));
      await reservar('em-curso');
      expect(await reservar('outra', depois(MINUTO))).toEqual({ resultado: 'recusada', motivo: 'sem-credito' });
    });

    it('operação já concluída continua concluída depois que a assinatura vence', async () => {
      const { cota, reservar } = montar();
      await reservar('op-1');
      await cota.confirmar(personal, 'op-1', agora);
      expect(await reservar('op-1', em(60))).toEqual({ resultado: 'ja-concluida' });
    });
  });

  describe('reserva abandonada', () => {
    it('deixa de ocupar crédito quando a validade passa, sem nenhuma limpeza', async () => {
      const { reservar, saldo, usos } = montar();
      consumir(usos, creditos - 1, em(-10));
      await reservar('abandonada');
      expect(await saldo(depois(VALIDADE_RESERVA_COTA_IA_MS - 1))).toBe(0);
      expect(await saldo(depois(VALIDADE_RESERVA_COTA_IA_MS))).toBe(1);
      expect(await reservar('nova', depois(VALIDADE_RESERVA_COTA_IA_MS))).toMatchObject({ resultado: 'reservada' });
    });

    it('a mesma chave reserva de novo depois de vencida, e precisa de crédito como qualquer pedido', async () => {
      const { reservar, usos } = montar();
      await reservar('op-1');
      const vencida = depois(VALIDADE_RESERVA_COTA_IA_MS);
      expect(await reservar('op-1', vencida)).toEqual({ resultado: 'reservada', expiraEm: new Date(vencida.getTime() + VALIDADE_RESERVA_COTA_IA_MS) });
      expect(usos).toHaveLength(1);

      const esgotada = montar();
      await esgotada.reservar('op-1');
      consumir(esgotada.usos, creditos, em(-10));
      expect(await esgotada.reservar('op-1', vencida)).toEqual({ resultado: 'recusada', motivo: 'sem-credito' });
    });

    it('operação que termina depois da validade ainda consome o seu crédito', async () => {
      const { cota, reservar, saldo } = montar();
      await reservar('lenta');
      const tarde = depois(VALIDADE_RESERVA_COTA_IA_MS + MINUTO);
      expect(await saldo(tarde)).toBe(creditos);
      expect(await cota.confirmar(personal, 'lenta', tarde)).toEqual({ resultado: 'confirmada' });
      expect(await saldo(tarde)).toBe(creditos - 1);
    });
  });

  describe('virada de período', () => {
    it('a renovação concede a cota cheia: o que sobrou não acumula e o que foi usado não é cobrado de novo', async () => {
      const { reservar, saldo, usos, assinaturas, cota } = montar();
      consumir(usos, 7, em(-10));
      expect(await saldo()).toBe(creditos - 7);

      assinaturas[personal] = vigente(em(20), em(50));
      expect(await cota.consultar(personal, em(21))).toMatchObject({ saldo: creditos, proximaRenovacao: em(50).toISOString() });
      await reservar('do-novo-periodo', em(21));
      expect(await saldo(em(21))).toBe(creditos - 1);
      expect(usos.at(-1)).toMatchObject({ periodoInicio: em(20) });
    });

    it('cota esgotada volta inteira na renovação', async () => {
      const { reservar, usos, assinaturas } = montar();
      consumir(usos, creditos, em(-10));
      expect(await reservar('antes')).toEqual({ resultado: 'recusada', motivo: 'sem-credito' });
      assinaturas[personal] = vigente(em(20), em(50));
      expect(await reservar('depois', em(21))).toMatchObject({ resultado: 'reservada' });
    });

    it('reserva feita no período anterior e confirmada depois da renovação conta no período em que foi reservada', async () => {
      const { cota, reservar, saldo, assinaturas } = montar();
      await reservar('na-virada', depois(-MINUTO));
      assinaturas[personal] = vigente(agora, em(30));
      await cota.confirmar(personal, 'na-virada', depois(MINUTO));
      expect(await saldo(depois(MINUTO))).toBe(creditos);
    });

    it('renovação antecipada não concede duas cotas: o uso até o início do novo período já conta nele', async () => {
      const { cota, reservar, saldo, usos } = montar({ [personal]: vigente(em(5), em(35)) });
      await reservar('antes-do-inicio');
      await cota.confirmar(personal, 'antes-do-inicio', agora);
      expect(usos[0]).toMatchObject({ periodoInicio: em(5) });
      expect(await saldo(em(6))).toBe(creditos - 1);
    });
  });
});
