import type { Prisma } from '@prisma/client';

import type { PrismaService } from '../prisma/prisma.service';

import { VALIDADE_RESERVA_COTA_IA_MS } from './cota-profissional-ia';
import { CotaProfissionalIaService } from './cota-profissional-ia.service';

const agora = new Date('2027-03-10T12:00:00.000Z');
const depois = (ms: number) => new Date(agora.getTime() + ms);
const DIA = 24 * 60 * 60 * 1_000;
const personal = 'personal-1';

interface Uso {
  userId: string; chaveIdempotencia: string; operacao: string; estado: string; periodoInicio: Date;
  reservadoEm: Date; expiraEm: Date; confirmadoEm: Date | null; liberadoEm: Date | null; motivoLiberacao: string | null;
}
interface ChaveUnica { userId_chaveIdempotencia: { userId: string; chaveIdempotencia: string } }

/** Banco falso mínimo: uma assinatura vigente e os usos da cota, com a mesma transação para todas as chamadas. */
function criar() {
  const usos: Uso[] = [];
  const sql: string[] = [];
  const assinatura = { vigenciaInicio: depois(-DIA), vigenciaFim: depois(29 * DIA), canceladaEm: null };
  const achar = ({ userId_chaveIdempotencia: c }: ChaveUnica) => usos.find((u) => u.userId === c.userId && u.chaveIdempotencia === c.chaveIdempotencia);
  const tx = {
    $queryRaw: jest.fn(async (partes: TemplateStringsArray) => {
      sql.push(partes.join('?'));
      return [assinatura];
    }),
    eventoAssinaturaProfissional: { findMany: jest.fn(async () => []) },
    usoCotaProfissionalIa: {
      findUnique: jest.fn(async ({ where }: { where: ChaveUnica }) => achar(where) ?? null),
      create: jest.fn(async ({ data }: { data: Uso }) => { usos.push({ ...data }); return data; }),
      update: jest.fn(async ({ where, data }: { where: ChaveUnica; data: Partial<Uso> }) => Object.assign(achar(where)!, data)),
      count: jest.fn(async () => usos.filter((u) => u.estado === 'CONFIRMADO' || (u.estado === 'RESERVADO' && u.expiraEm > agora)).length),
    },
  };
  const transacoes = jest.fn((operar: (cliente: typeof tx) => Promise<unknown>) => operar(tx));
  const service = new CotaProfissionalIaService({ ...tx, $transaction: transacoes } as unknown as PrismaService);
  const reservar = (chave: string, operacao: 'GERACAO_TREINO' | 'AVALIACAO_TREINO' = 'GERACAO_TREINO') =>
    service.reservar({ userId: personal, chave, operacao }, agora);
  return { service, usos, sql, transacoes, reservar, tx: tx as unknown as Prisma.TransactionClient };
}

describe('CotaProfissionalIaService.confirmarVigente', () => {
  it('consome o crédito reservado dentro da transação de quem chama, sem abrir outra, e trava a conta', async () => {
    const { service, usos, sql, transacoes, reservar, tx } = criar();
    await reservar('op-1');
    transacoes.mockClear();
    sql.length = 0;

    expect(await service.confirmarVigente(tx, personal, 'op-1', depois(1_000))).toEqual({ resultado: 'confirmada' });

    expect(usos[0]).toMatchObject({ estado: 'CONFIRMADO', confirmadoEm: depois(1_000) });
    expect(transacoes).not.toHaveBeenCalled();
    expect(sql).toHaveLength(1);
    expect(sql[0]).toContain('FOR UPDATE');
  });

  it('confirma até o último instante da validade e recusa a partir dela, sem mudar a reserva', async () => {
    const { service, usos, reservar, tx } = criar();
    await reservar('no-limite');
    await reservar('vencida');

    expect(await service.confirmarVigente(tx, personal, 'no-limite', depois(VALIDADE_RESERVA_COTA_IA_MS - 1))).toEqual({ resultado: 'confirmada' });
    expect(await service.confirmarVigente(tx, personal, 'vencida', depois(VALIDADE_RESERVA_COTA_IA_MS))).toEqual({ resultado: 'reserva-vencida' });

    expect(usos.find((u) => u.chaveIdempotencia === 'vencida')).toMatchObject({ estado: 'RESERVADO', confirmadoEm: null });
  });

  it('é idempotente: confirmar de novo não muda a data do consumo, mesmo depois da validade', async () => {
    const { service, usos, reservar, tx } = criar();
    await reservar('op-1');
    await service.confirmarVigente(tx, personal, 'op-1', depois(1_000));

    expect(await service.confirmarVigente(tx, personal, 'op-1', depois(VALIDADE_RESERVA_COTA_IA_MS * 2))).toEqual({ resultado: 'confirmada' });
    expect(usos[0].confirmadoEm).toEqual(depois(1_000));
  });

  it('reserva liberada ou inexistente não é consumida', async () => {
    const { service, usos, reservar, tx } = criar();
    await reservar('op-1');
    await service.liberar(personal, 'op-1', 'FALHA', agora);

    expect(await service.confirmarVigente(tx, personal, 'op-1', agora)).toEqual({ resultado: 'reserva-liberada' });
    expect(await service.confirmarVigente(tx, personal, 'nunca-reservada', agora)).toEqual({ resultado: 'reserva-inexistente' });
    expect(usos[0].estado).toBe('LIBERADO');
  });

  it('recusa chave inválida antes de tocar o banco', async () => {
    const { service, sql, tx } = criar();
    await expect(service.confirmarVigente(tx, personal, '', agora)).rejects.toBeInstanceOf(RangeError);
    expect(sql).toHaveLength(0);
  });

  it('a confirmação tardia de `confirmar` segue como era: consome a reserva vencida', async () => {
    const { service, usos, reservar } = criar();
    await reservar('op-1');
    expect(await service.confirmar(personal, 'op-1', depois(VALIDADE_RESERVA_COTA_IA_MS * 2))).toEqual({ resultado: 'confirmada' });
    expect(usos[0].estado).toBe('CONFIRMADO');
  });
});

describe('CotaProfissionalIaService.consumido', () => {
  it('só é verdadeiro com o crédito CONFIRMADO para a mesma operação', async () => {
    const { service, reservar, tx } = criar();
    await reservar('reservada');
    await reservar('liberada');
    await service.liberar(personal, 'liberada', 'FALHA', agora);
    await reservar('confirmada');
    await service.confirmarVigente(tx, personal, 'confirmada', agora);

    expect(await service.consumido(personal, 'confirmada', 'GERACAO_TREINO')).toBe(true);
    expect(await service.consumido(personal, 'confirmada', 'AVALIACAO_TREINO')).toBe(false);
    expect(await service.consumido(personal, 'reservada', 'GERACAO_TREINO')).toBe(false);
    expect(await service.consumido(personal, 'liberada', 'GERACAO_TREINO')).toBe(false);
    expect(await service.consumido(personal, 'inexistente', 'GERACAO_TREINO')).toBe(false);
  });
});
