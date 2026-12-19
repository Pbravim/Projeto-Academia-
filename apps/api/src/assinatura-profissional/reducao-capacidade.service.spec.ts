import type { PrismaService } from '../prisma/prisma.service';

import { OFERTA_ASSINATURA_PROFISSIONAL } from './oferta-assinatura-profissional';
import type { CapacidadeDaConta } from './reducao-capacidade';
import { EscolhaVinculosAtivosException, ReducaoCapacidadeService } from './reducao-capacidade.service';

const { assinatura: { vagas }, blocoAdicional: { vagas: vagasDoBloco } } = OFERTA_ASSINATURA_PROFISSIONAL;
const personal = 'personal-1';
const fimDoBloco = new Date('2027-04-01T12:00:00.000Z');
const iniciadoEm = (dia: number) => new Date(Date.UTC(2027, 0, dia));

interface VinculoFalso { id: string; nome: string; iniciadoEm: Date; emConsulta: boolean; escolhido: boolean; encerrado?: boolean }

const vinculo = (id: string, dia: number, parcial: Partial<VinculoFalso> = {}): VinculoFalso =>
  ({ id, nome: `Aluno ${id}`, iniciadoEm: iniciadoEm(dia), emConsulta: false, escolhido: false, ...parcial });

/** Banco falso que responde pelo texto do SQL e IMPÕE a chave primária da escolha (um vínculo, uma escolha). */
function banco({ conta, vinculos = [], pendentes = [] as string[][] }: { conta?: CapacidadeDaConta; vinculos?: VinculoFalso[]; pendentes?: string[][] } = {}) {
  const escolhas = new Set(vinculos.filter(({ escolhido }) => escolhido).map(({ id }) => id));
  const sql: string[] = [];
  const paginas = [...pendentes];
  const abertos = () => vinculos.filter(({ encerrado }) => !encerrado);
  const tx = {
    $queryRaw: jest.fn((partes: TemplateStringsArray, ...valores: unknown[]) => {
      const texto = partes.join('?');
      sql.push(texto);
      if (texto.includes('pg_advisory_xact_lock')) return Promise.resolve([{ locked: 1 }]);
      if (texto.includes('FROM cadastros_profissionais c') && texto.includes('blocosMantidos')) return Promise.resolve(conta ? [conta] : []);
      if (texto.includes('id = ANY(')) {
        const pedidos = valores[1] as string[];
        return Promise.resolve(abertos().filter(({ id, emConsulta }) => !emConsulta && pedidos.includes(id)).map(({ id }) => ({ id })));
      }
      if (texto.includes('ativoNoLimiteFuturo')) {
        const limiteFuturo = valores[1] as number;
        const ordem = [...abertos()].sort((a, b) => Number(a.emConsulta) - Number(b.emConsulta)
          || Number(escolhas.has(b.id)) - Number(escolhas.has(a.id)) || a.iniciadoEm.getTime() - b.iniciadoEm.getTime());
        return Promise.resolve([...abertos()].sort((a, b) => a.iniciadoEm.getTime() - b.iniciadoEm.getTime()).map((v) => ({
          id: v.id, nome: v.nome, iniciadoEm: v.iniciadoEm, emConsulta: v.emConsulta, escolhido: escolhas.has(v.id),
          ativoNoLimiteFuturo: ordem.indexOf(v) < limiteFuturo,
        })));
      }
      if (texto.includes('SELECT c.user_id AS "userId"')) return Promise.resolve((paginas.shift() ?? []).map((userId) => ({ userId })));
      if (texto.includes('AS pendente')) return Promise.resolve([{ pendente: true }]);
      // Ajuste dos vínculos ao limite: um vínculo reativado.
      return Promise.resolve([{ emConsulta: false }]);
    }),
    $executeRaw: jest.fn(() => Promise.resolve(1)),
    escolhaVinculoAtivo: {
      deleteMany: jest.fn(() => { escolhas.clear(); return Promise.resolve({ count: 0 }); }),
      createMany: jest.fn(({ data }: { data: { vinculoId: string; personalId: string }[] }) => {
        for (const { vinculoId } of data) {
          if (escolhas.has(vinculoId)) throw new Error('Unique constraint failed');
          escolhas.add(vinculoId);
        }
        return Promise.resolve({ count: data.length });
      }),
    },
  };
  const prisma = { ...tx, $transaction: jest.fn((fn: (t: typeof tx) => Promise<unknown>) => fn(tx)) };
  const service = new ReducaoCapacidadeService(prisma as unknown as PrismaService);
  const erros = jest.spyOn(service['logger'], 'error').mockImplementation(() => undefined);
  return { service, prisma, tx, escolhas, sql, erros };
}

const comBlocoCancelado: CapacidadeDaConta = {
  limite: vagas + vagasDoBloco, capacidadeAplicada: vagas + vagasDoBloco, limiteAnterior: 1, blocosMantidos: 0, proximoFimDeBloco: fimDoBloco,
};
const semReducao: CapacidadeDaConta = { ...comBlocoCancelado, limite: vagas, capacidadeAplicada: vagas, proximoFimDeBloco: null };
/** `quantidade` vínculos, do mais antigo (`v1`) ao mais novo. */
const carteira = (quantidade: number) => Array.from({ length: quantidade }, (_, indice) => vinculo(`v${indice + 1}`, indice + 1));

describe('ReducaoCapacidadeService', () => {
  it('sem cadastro profissional, devolve a consulta vazia', async () => {
    const { service } = banco();
    await expect(service.consultar(personal)).resolves.toEqual({
      limiteAlunosAtivos: null, limiteFuturo: null, reducaoEm: null, vinculosAtivos: 0, vinculosEmConsulta: 0, vinculos: [],
    });
  });

  it('mostra o resultado da redução: ativos, em consulta e o limite em vigor', async () => {
    const vinculos = [...carteira(vagas), vinculo('novo-1', 40, { emConsulta: true }), vinculo('novo-2', 41, { emConsulta: true })];
    const { service } = banco({ conta: semReducao, vinculos });

    const consulta = await service.consultar(personal);

    expect(consulta).toMatchObject({ limiteAlunosAtivos: vagas, limiteFuturo: vagas, reducaoEm: null, vinculosAtivos: vagas, vinculosEmConsulta: 2 });
    expect(consulta.vinculos.at(-1)).toEqual({
      id: 'novo-2', nome: 'Aluno novo-2', iniciadoEm: iniciadoEm(41).toISOString(), emConsulta: true, escolhido: false, ativoNoLimiteFuturo: false,
    });
  });

  it('mostra a capacidade futura e a data da redução programada, com a previsão de quem segue ativo', async () => {
    const { service } = banco({ conta: comBlocoCancelado, vinculos: carteira(vagas + 2) });

    const consulta = await service.consultar(personal);

    expect(consulta).toMatchObject({
      limiteAlunosAtivos: vagas + vagasDoBloco, limiteFuturo: vagas, reducaoEm: fimDoBloco.toISOString(), vinculosAtivos: vagas + 2, vinculosEmConsulta: 0,
    });
    expect(consulta.vinculos.filter(({ ativoNoLimiteFuturo }) => !ativoNoLimiteFuturo).map(({ id }) => id)).toEqual([`v${vagas + 1}`, `v${vagas + 2}`]);
  });

  it('grava a escolha prévia sob o lock de capacidade, substituindo a anterior e ignorando repetidos', async () => {
    const vinculos = carteira(vagas + 2);
    vinculos[0].escolhido = true;
    const { service, escolhas, sql, tx } = banco({ conta: comBlocoCancelado, vinculos });
    const maisNovo = `v${vagas + 2}`;

    const consulta = await service.escolher(personal, [maisNovo, maisNovo]);

    expect(sql[0]).toContain('pg_advisory_xact_lock');
    expect([...escolhas]).toEqual([maisNovo]);
    expect(tx.escolhaVinculoAtivo.createMany).toHaveBeenCalledWith({ data: [{ vinculoId: maisNovo, personalId: personal }] });
    expect(consulta.vinculos.filter(({ escolhido }) => escolhido).map(({ id }) => id)).toEqual([maisNovo]);
    // O escolhido passa à frente do mais antigo entre os que ficam: sai o último dos demais.
    expect(consulta.vinculos.filter(({ ativoNoLimiteFuturo }) => !ativoNoLimiteFuturo).map(({ id }) => id)).toEqual([`v${vagas}`, `v${vagas + 1}`]);
  });

  it('lista vazia desfaz a escolha', async () => {
    const vinculos = carteira(3);
    vinculos[2].escolhido = true;
    const { service, escolhas } = banco({ conta: comBlocoCancelado, vinculos });
    await service.escolher(personal, []);
    expect([...escolhas]).toEqual([]);
  });

  it.each([
    ['de outra conta ou inexistente', ['alheio']],
    ['encerrado', ['encerrado']],
    ['já em consulta', ['consultado']],
  ])('recusa vínculo %s sem tocar na escolha gravada', async (_caso, pedidos) => {
    const vinculos = [vinculo('v1', 1, { escolhido: true }), vinculo('encerrado', 2, { encerrado: true }), vinculo('consultado', 3, { emConsulta: true })];
    const { service, escolhas, tx } = banco({ conta: comBlocoCancelado, vinculos });

    const erro = await service.escolher(personal, ['v1', ...pedidos]).catch((e: unknown) => e);

    expect(erro).toBeInstanceOf(EscolhaVinculosAtivosException);
    expect((erro as EscolhaVinculosAtivosException).getResponse()).toEqual({ statusCode: 400, code: 'ESCOLHA_COM_VINCULO_INVALIDO', message: expect.any(String) });
    expect(tx.escolhaVinculoAtivo.deleteMany).not.toHaveBeenCalled();
    expect([...escolhas]).toEqual(['v1']);
  });

  it('recusa escolha maior que o limite futuro, e qualquer escolha de quem não tem cadastro', async () => {
    const vinculos = carteira(vagas + 1);
    const { service, tx } = banco({ conta: comBlocoCancelado, vinculos });

    const erro = await service.escolher(personal, vinculos.map(({ id }) => id)).catch((e: unknown) => e);
    expect((erro as EscolhaVinculosAtivosException).getResponse()).toMatchObject({ statusCode: 400, code: 'ESCOLHA_ACIMA_DO_LIMITE' });
    expect(tx.escolhaVinculoAtivo.createMany).not.toHaveBeenCalled();
    // No limite exato, passa.
    await expect(service.escolher(personal, vinculos.slice(0, vagas).map(({ id }) => id))).resolves.toMatchObject({ limiteFuturo: vagas });

    const semCadastro = banco({ vinculos: carteira(1) });
    await expect(semCadastro.service.escolher(personal, ['v1'])).rejects.toMatchObject({ code: 'ESCOLHA_ACIMA_DO_LIMITE' });
  });

  it('a varredura reativa conta a conta, avança o cursor e recomeça ao chegar ao fim', async () => {
    const { service, tx, sql } = banco({ pendentes: [['a', 'b'], [], ['a']] });

    await service.reativarPendentes();
    const cursores = () => tx.$queryRaw.mock.calls.filter(([partes]) => partes.join('?').includes('SELECT c.user_id AS "userId"')).map(([, apos]) => apos);
    expect(cursores()).toEqual(['']);
    expect(sql.filter((texto) => texto.includes('DELETE FROM vinculos_em_consulta'))).toHaveLength(2);

    await service.reativarPendentes();
    await service.reativarPendentes();
    expect(cursores()).toEqual(['', 'b', '']);
  });

  it('a conta que falha na varredura fica registrada e não segura as demais', async () => {
    const { service, prisma, erros, sql } = banco({ pendentes: [['a', 'b']] });
    prisma.$transaction.mockRejectedValueOnce(new Error('banco fora do ar'));

    await expect(service.reativarPendentes()).resolves.toBeUndefined();

    expect(erros).toHaveBeenCalledTimes(1);
    expect(erros.mock.calls[0][0]).toContain('conta a');
    expect(sql.filter((texto) => texto.includes('DELETE FROM vinculos_em_consulta'))).toHaveLength(1);
  });
});
