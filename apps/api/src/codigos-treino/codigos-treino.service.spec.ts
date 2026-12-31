import { BadRequestException, ConflictException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';

import type { PrismaService } from '../prisma/prisma.service';

import {
  ALFABETO_CODIGO_TREINO, CodigosTreinoService, LIMITE_CODIGOS_TREINO_ATIVOS, MENSAGEM_CODIGO_TREINO_INVALIDO,
  normalizarCodigoTreino, novoCodigoTreino,
} from './codigos-treino.service';

const agora = new Date('2026-12-31T12:00:00.000Z');
const treino = {
  schema: 'projeto-academia/treino@1' as const, nome: 'Treino A', objetivo: 'Hipertrofia',
  exercicios: [{ nome: 'Supino reto', seriesAlvo: 3, repsAlvo: 8, repsMax: 12, metodo: 'normal' as const, descansoSegundos: 90 }],
};

function montar() {
  const tx = {
    $queryRaw: jest.fn().mockResolvedValue([]),
    codigoTreino: {
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }), count: jest.fn().mockResolvedValue(0),
      createMany: jest.fn().mockResolvedValue({ count: 1 }), findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn(),
    },
  };
  const prisma = { ...tx, $transaction: jest.fn((fn: (cliente: unknown) => unknown) => fn(tx)) };
  return { tx, service: new CodigosTreinoService(prisma as unknown as PrismaService) };
}

describe('código de treino: formato', () => {
  it('sorteia oito caracteres do alfabeto sem 0, 1, I, L e O', () => {
    expect(ALFABETO_CODIGO_TREINO).not.toMatch(/[01ILO]/);
    expect(new Set(ALFABETO_CODIGO_TREINO).size).toBe(ALFABETO_CODIGO_TREINO.length);
    for (let i = 0; i < 200; i += 1) expect(novoCodigoTreino()).toMatch(/^[2-9A-HJKMNP-Z]{8}$/);
  });

  it('usa o sorteio recebido, um caractere por chamada, com o tamanho do alfabeto como teto', () => {
    const sortear = jest.fn().mockReturnValueOnce(0).mockReturnValue(30);
    expect(novoCodigoTreino(sortear)).toBe('2ZZZZZZZ');
    expect(sortear).toHaveBeenCalledTimes(8);
    expect(sortear).toHaveBeenCalledWith(31);
  });

  it('aceita minúsculas, espaços e hífen; recusa tamanho errado e caractere fora do alfabeto', () => {
    expect(normalizarCodigoTreino(' k7m2-pq9x ')).toBe('K7M2PQ9X');
    for (const ruim of ['', 'K7M2PQ9', 'K7M2PQ9XX', 'K7M2PQ90', 'K7M2PQ9O', 'K7M2PQ9!', "K7M2PQ9'"]) expect(normalizarCodigoTreino(ruim)).toBeNull();
  });
});

describe('CodigosTreinoService', () => {
  it('gera: guarda só o conteúdo do arquivo, por 30 dias, e devolve o código', async () => {
    const { tx, service } = montar();
    const comExtra = { ...treino, dono: 'x', exercicios: [{ ...treino.exercicios[0], cargaKg: 80 }] };
    const gerado = await service.gerar('u-1', comExtra, agora);

    expect(gerado).toMatchObject({ nome: 'Treino A', criadoEm: agora.toISOString(), expiraEm: '2027-01-30T12:00:00.000Z' });
    expect(gerado.codigo).toMatch(/^[2-9A-HJKMNP-Z]{8}$/);
    const { data, skipDuplicates } = tx.codigoTreino.createMany.mock.calls[0][0];
    expect(skipDuplicates).toBe(true);
    expect(data).toEqual([{ codigo: gerado.codigo, donoId: 'u-1', conteudo: treino, criadoEm: agora, expiraEm: new Date('2027-01-30T12:00:00.000Z') }]);
  });

  it('gera sob trava da conta e limpa os vencidos dela antes de contar', async () => {
    const { tx, service } = montar();
    await service.gerar('u-1', treino, agora);
    expect(tx.$queryRaw.mock.calls[0][0].join('?')).toContain('FOR NO KEY UPDATE');
    expect(tx.$queryRaw.mock.calls[0][1]).toBe('u-1');
    expect(tx.codigoTreino.deleteMany).toHaveBeenCalledWith({ where: { donoId: 'u-1', expiraEm: { lte: agora } } });
    expect(tx.codigoTreino.count).toHaveBeenCalledWith({ where: { donoId: 'u-1' } });
    expect(tx.codigoTreino.deleteMany.mock.invocationCallOrder[0]).toBeLessThan(tx.codigoTreino.count.mock.invocationCallOrder[0]);
  });

  it('recusa com 409 quando a conta já tem o limite de códigos ativos', async () => {
    const { tx, service } = montar();
    tx.codigoTreino.count.mockResolvedValue(LIMITE_CODIGOS_TREINO_ATIVOS);
    await expect(service.gerar('u-1', treino, agora)).rejects.toBeInstanceOf(ConflictException);
    expect(tx.codigoTreino.createMany).not.toHaveBeenCalled();
  });

  it('código repetido sorteia outro; se repetir sempre, 503 em vez de laço sem fim', async () => {
    const { tx, service } = montar();
    tx.codigoTreino.createMany.mockResolvedValueOnce({ count: 0 }).mockResolvedValueOnce({ count: 1 });
    const gerado = await service.gerar('u-1', treino, agora);
    expect(tx.codigoTreino.createMany).toHaveBeenCalledTimes(2);
    expect(gerado.codigo).toBe(tx.codigoTreino.createMany.mock.calls[1][0].data[0].codigo);

    tx.codigoTreino.createMany.mockReset().mockResolvedValue({ count: 0 });
    await expect(service.gerar('u-1', treino, agora)).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(tx.codigoTreino.createMany).toHaveBeenCalledTimes(5);
  });

  it('recusa faixa de repetições invertida sem tocar no banco', async () => {
    const { tx, service } = montar();
    const invertido = { ...treino, exercicios: [treino.exercicios[0], { nome: 'Remada', repsAlvo: 12, repsMax: 8 }] };
    await expect(service.gerar('u-1', invertido, agora)).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });

  it('lista só os códigos válidos da conta, do mais novo para o mais antigo', async () => {
    const { tx, service } = montar();
    tx.codigoTreino.findMany.mockResolvedValue([{ codigo: 'K7M2PQ9X', donoId: 'u-1', conteudo: treino, criadoEm: agora, expiraEm: new Date('2027-01-30T12:00:00.000Z') }]);
    await expect(service.listar('u-1', agora)).resolves.toEqual([
      { codigo: 'K7M2PQ9X', nome: 'Treino A', criadoEm: agora.toISOString(), expiraEm: '2027-01-30T12:00:00.000Z' },
    ]);
    expect(tx.codigoTreino.findMany).toHaveBeenCalledWith({
      where: { donoId: 'u-1', expiraEm: { gt: agora } }, orderBy: [{ criadoEm: 'desc' }, { codigo: 'asc' }],
    });
  });

  it('abre o treino de qualquer conta pelo código normalizado, sem dizer de quem é', async () => {
    const { tx, service } = montar();
    tx.codigoTreino.findFirst.mockResolvedValue({ codigo: 'K7M2PQ9X', donoId: 'u-1', conteudo: treino, criadoEm: agora, expiraEm: agora });
    const aberto = await service.abrir('k7m2-pq9x', agora);
    expect(aberto).toEqual(treino);
    expect(JSON.stringify(aberto)).not.toContain('u-1');
    expect(tx.codigoTreino.findFirst).toHaveBeenCalledWith({ where: { codigo: 'K7M2PQ9X', expiraEm: { gt: agora } } });
  });

  it('código vencido, inexistente ou mal formado: o mesmo 404, e o mal formado nem consulta o banco', async () => {
    const { tx, service } = montar();
    tx.codigoTreino.findFirst.mockResolvedValue(null);
    for (const texto of ['K7M2PQ9X', 'curto', "' OR 1=1 --"]) {
      const erro = await service.abrir(texto, agora).catch((e: unknown) => e);
      expect(erro).toBeInstanceOf(NotFoundException);
      expect((erro as NotFoundException).message).toBe(MENSAGEM_CODIGO_TREINO_INVALIDO);
    }
    expect(tx.codigoTreino.findFirst).toHaveBeenCalledTimes(1);
  });

  it('cancelar apaga só o código da própria conta; o de outra conta responde o mesmo 404', async () => {
    const { tx, service } = montar();
    tx.codigoTreino.deleteMany.mockResolvedValue({ count: 1 });
    await expect(service.cancelar('u-1', 'k7m2pq9x')).resolves.toBeUndefined();
    expect(tx.codigoTreino.deleteMany).toHaveBeenCalledWith({ where: { codigo: 'K7M2PQ9X', donoId: 'u-1' } });

    tx.codigoTreino.deleteMany.mockResolvedValue({ count: 0 });
    await expect(service.cancelar('u-2', 'K7M2PQ9X')).rejects.toThrow(MENSAGEM_CODIGO_TREINO_INVALIDO);
    await expect(service.cancelar('u-2', 'ruim')).rejects.toBeInstanceOf(NotFoundException);
  });
});
