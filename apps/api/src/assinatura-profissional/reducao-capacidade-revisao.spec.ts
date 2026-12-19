import type { FilaConviteAcompanhamentoService } from '../convites-acompanhamento/fila-convite-acompanhamento.service';
import type { PilotoProfissionalService } from '../piloto-profissional/piloto-profissional.service';
import { PrescricoesService } from '../prescricoes/prescricoes.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { VinculoAcompanhamentoPolicy } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';
import { VinculoAcompanhamentoService } from '../vinculos-acompanhamento/vinculo-acompanhamento.service';

import { AssinaturaProfissionalService } from './assinatura-profissional.service';
import { OFERTA_ASSINATURA_PROFISSIONAL } from './oferta-assinatura-profissional';
import { ProvedorCobrancaEmMemoria } from './provedor-cobranca-em-memoria';
import type { CapacidadeDaConta } from './reducao-capacidade';
import { ReducaoCapacidadeService } from './reducao-capacidade.service';

const { assinatura: { vagas }, blocoAdicional: { vagas: vagasDoBloco } } = OFERTA_ASSINATURA_PROFISSIONAL;
const personal = 'personal-1';

/** Achados da revisão do PR da redução de capacidade (#111). */
describe('consulta da assinatura com vínculos em modo de consulta', () => {
  function montar(cadastro: Record<string, unknown> | null) {
    const prisma = {
      assinaturaProfissional: { findUnique: jest.fn(() => Promise.resolve({
        vigenciaInicio: new Date('2027-02-01T12:00:00.000Z'), vigenciaFim: new Date('2027-03-01T12:00:00.000Z'), canceladaEm: null,
      })) },
      cadastroProfissional: { findUnique: jest.fn(() => Promise.resolve(cadastro)) },
      vinculoAcompanhamento: { count: jest.fn(() => Promise.resolve(17)) },
    };
    const service = new AssinaturaProfissionalService(
      prisma as unknown as PrismaService, {} as FilaConviteAcompanhamentoService, new ProvedorCobrancaEmMemoria(),
    );
    return { service, prisma };
  }
  const agora = new Date('2027-02-10T12:00:00.000Z');
  const emConsulta = (quantos: number) => ({ limiteAlunosAtivos: 15, user: { _count: { vinculosComoPersonal: quantos } } });

  it('mantém `vinculosAtivos` como contagem dos não encerrados e acrescenta quantos estão em consulta', async () => {
    const { service, prisma } = montar(emConsulta(2));

    await expect(service.consultar(personal, agora)).resolves.toMatchObject({ limiteAlunosAtivos: 15, vinculosAtivos: 17, vinculosEmConsulta: 2 });
    // A contagem sai da mesma leitura do cadastro: só vínculo não encerrado e marcado em consulta.
    expect(prisma.cadastroProfissional.findUnique).toHaveBeenCalledWith({
      where: { userId: personal },
      select: {
        limiteAlunosAtivos: true,
        user: { select: { _count: { select: { vinculosComoPersonal: { where: { encerradoEm: null, emConsulta: { some: {} } } } } } } },
      },
    });
  });

  it.each([
    ['ninguém em consulta', emConsulta(0)],
    ['sem cadastro profissional', null],
  ])('com %s o campo novo nem aparece', async (_caso, cadastro) => {
    const consulta = await montar(cadastro).service.consultar(personal, agora);

    expect(consulta.vinculosAtivos).toBe(17);
    expect(consulta).not.toHaveProperty('vinculosEmConsulta');
  });
});

describe('lista de vínculos com vínculo em modo de consulta', () => {
  const linha = (id: string, parcial: Record<string, unknown> = {}) => ({
    id, personalId: personal, alunoId: `aluno-${id}`, iniciadoEm: new Date('2027-01-05T12:00:00.000Z'), encerradoEm: null, encerradoPorId: null,
    nomeAlunoAoEncerrar: null, nomePersonalAoEncerrar: null,
    aluno: { name: `Aluno ${id}` }, personal: { name: 'Personal', cadastroProfissional: { nome: 'Personal CREF' } }, emConsulta: [], ...parcial,
  });
  const marca = [{ vinculoId: 'x' }];
  function listar(linhas: unknown[], papel: 'personal' | 'aluno') {
    const prisma = { vinculoAcompanhamento: { findMany: jest.fn(() => Promise.resolve(linhas)) } };
    return new VinculoAcompanhamentoService(prisma as unknown as PrismaService).consultar(personal, papel);
  }

  it('marca para o personal só o vínculo ativo que está em consulta', async () => {
    const registros = await listar([
      linha('a'), linha('b', { emConsulta: marca }),
      // Encerrado depois de ir para consulta: a marca não acompanha o histórico.
      linha('c', { emConsulta: marca, encerradoEm: new Date('2027-02-01T12:00:00.000Z'), encerradoPorId: personal }),
    ], 'personal');

    expect(registros.map(({ id, emConsulta }) => [id, emConsulta])).toEqual([['a', undefined], ['b', true], ['c', undefined]]);
    expect(registros[0]).not.toHaveProperty('emConsulta');
  });

  it('o aluno nunca recebe a marca: o motivo é da conta do personal', async () => {
    const [registro] = await listar([linha('b', { emConsulta: marca })], 'aluno');

    expect(registro).toMatchObject({ id: 'b', papel: 'aluno', estado: 'ativo' });
    expect(registro).not.toHaveProperty('emConsulta');
  });
});

describe('vínculos publicáveis com vínculo em modo de consulta', () => {
  it('o vínculo em consulta segue na lista, marcado; os demais não ganham campo novo', async () => {
    const aluno = (id: string) => ({ id, name: `Aluno ${id}`, email: `${id}@example.test` });
    const tx = { vinculoAcompanhamento: { findMany: jest.fn(() => Promise.resolve([
      { id: 'v-1', aluno: aluno('a'), emConsulta: [] }, { id: 'v-2', aluno: aluno('b'), emConsulta: [{ vinculoId: 'v-2' }] },
    ])) } };
    const prisma = { $transaction: jest.fn((fn: (t: typeof tx) => Promise<unknown>) => fn(tx)) };
    const piloto = { podeAtender: jest.fn(() => Promise.resolve(true)) };
    const service = new PrescricoesService(
      prisma as unknown as PrismaService, piloto as unknown as PilotoProfissionalService, {} as VinculoAcompanhamentoPolicy,
    );

    await expect(service.vinculosPublicaveis(personal)).resolves.toEqual([
      { id: 'v-1', aluno: { id: 'a', nome: 'Aluno a' }, emailAluno: 'a@example.test' },
      { id: 'v-2', aluno: { id: 'b', nome: 'Aluno b' }, emailAluno: 'b@example.test', emConsulta: true },
    ]);
    expect(tx.vinculoAcompanhamento.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { personalId: personal, encerradoEm: null } }));
  });
});

describe('escolha prévia sem redução programada', () => {
  function montar(conta: CapacidadeDaConta | undefined) {
    const escolhas = { deleteMany: jest.fn(() => Promise.resolve({ count: 0 })), createMany: jest.fn(() => Promise.resolve({ count: 0 })) };
    const tx = {
      $queryRaw: jest.fn((partes: TemplateStringsArray, ...valores: unknown[]) => {
        const texto = partes.join('?');
        if (texto.includes('blocosMantidos')) return Promise.resolve(conta ? [conta] : []);
        if (texto.includes('id = ANY(')) return Promise.resolve((valores[1] as string[]).map((id) => ({ id })));
        return Promise.resolve([]);
      }),
      escolhaVinculoAtivo: escolhas,
    };
    const prisma = { ...tx, $transaction: jest.fn((fn: (t: typeof tx) => Promise<unknown>) => fn(tx)) };
    return { service: new ReducaoCapacidadeService(prisma as unknown as PrismaService), escolhas };
  }
  const semReducao: CapacidadeDaConta = {
    limite: vagas + vagasDoBloco, capacidadeAplicada: vagas + vagasDoBloco, limiteAnterior: 1, blocosMantidos: 1, proximoFimDeBloco: null,
  };

  it('recusa com código próprio e não grava nada', async () => {
    const { service, escolhas } = montar(semReducao);

    await expect(service.escolher(personal, ['v1', 'v2'])).rejects.toMatchObject({
      code: 'ESCOLHA_SEM_REDUCAO_PROGRAMADA', response: { statusCode: 400, code: 'ESCOLHA_SEM_REDUCAO_PROGRAMADA' },
    });
    expect(escolhas.deleteMany).not.toHaveBeenCalled();
    expect(escolhas.createMany).not.toHaveBeenCalled();
  });

  it('a lista vazia segue aceita: só limpa a escolha anterior', async () => {
    const { service, escolhas } = montar(semReducao);

    await expect(service.escolher(personal, [])).resolves.toMatchObject({ limiteFuturo: vagas + vagasDoBloco, reducaoEm: null });
    expect(escolhas.deleteMany).toHaveBeenCalledWith({ where: { personalId: personal } });
  });

  it('com a redução programada a mesma escolha é gravada', async () => {
    const { service, escolhas } = montar({ ...semReducao, blocosMantidos: 0, proximoFimDeBloco: new Date('2027-04-01T12:00:00.000Z') });

    await service.escolher(personal, ['v1', 'v2']);
    expect(escolhas.createMany).toHaveBeenCalledWith({ data: [{ vinculoId: 'v1', personalId: personal }, { vinculoId: 'v2', personalId: personal }] });
  });
});
