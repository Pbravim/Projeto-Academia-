import type { BlocoPrescrito, DiaDaSemana } from '@academia/contracts';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import type { PrismaService } from '../prisma/prisma.service';
import { buildValidationPipe } from '../validation';
import type { VinculoAcompanhamentoPolicy } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';

import { conteudoNormalizado, diasDaSemana, fichasDoPlano, mesmoPlano, respostaDoPlano, validarPlano } from './plano-prescrito-conteudo';
import { AtualizarPlanoPrescritoDto, PublicarPlanoPrescritoDto } from './planos-prescritos.dto';
import { PlanosPrescritosService } from './planos-prescritos.service';

const ID = '5f0c9a52-6a37-4d4e-9d0f-1c5b9f3d7a11';
const VINCULO = '0b1f4a1e-9f0e-4d55-8a35-0f6d1d2c3b4a';
const FICHA_A = '11111111-1111-4111-8111-111111111111';
const FICHA_B = '22222222-2222-4222-8222-222222222222';
const EM = new Date('2026-12-31T10:00:00.000Z');

const semana = (fichas: Partial<Record<DiaDaSemana, string>> = {}) => diasDaSemana.map((dia) => ({ dia, prescricaoId: fichas[dia] ?? null }));
const bloco = (over: Partial<BlocoPrescrito> = {}): BlocoPrescrito =>
  ({ nome: 'Acumulação', objetivo: 'hipertrofia', semanas: 4, regra: 'dupla', dias: semana({ seg: FICHA_A, qui: FICHA_B }), ...over });
const plano = (blocos: BlocoPrescrito[] = [bloco(), bloco({ nome: 'Deload', objetivo: 'deload', semanas: 1, regra: 'deload', dias: semana({ seg: FICHA_A }) })]) =>
  ({ nome: 'Ciclo de verão', blocos });

describe('plano prescrito — entrada', () => {
  // O MESMO pipe do main.ts — é o que a API aplica ao @Body() em produção.
  const pipe = buildValidationPipe();
  const publicar = (valor: unknown) => pipe.transform(valor, { type: 'body', metatype: PublicarPlanoPrescritoDto });
  const corpo = (over: Record<string, unknown> = {}) => ({ id: ID, vinculoId: VINCULO, ...plano(), ...over });

  it('aceita o plano em blocos e apara os nomes', async () => {
    const lido = await publicar(corpo({ nome: '  Ciclo de verão ', blocos: [bloco({ nome: ' Base ', semanas: null })] }));
    expect(lido.nome).toBe('Ciclo de verão');
    expect(lido.blocos[0]).toMatchObject({ nome: 'Base', semanas: null, objetivo: 'hipertrofia', regra: 'dupla' });
    expect(lido.blocos[0].dias).toHaveLength(7);
  });

  it('a atualização pede a versão que o personal tinha aberta', async () => {
    const atualizar = (valor: unknown) => pipe.transform(valor, { type: 'body', metatype: AtualizarPlanoPrescritoDto });
    await expect(atualizar({ ...plano(), versaoBase: 2 })).resolves.toMatchObject({ versaoBase: 2 });
    await expect(atualizar(plano())).rejects.toBeInstanceOf(BadRequestException);
    await expect(atualizar({ ...plano(), versaoBase: 0 })).rejects.toBeInstanceOf(BadRequestException);
  });

  it.each([
    ['sem blocos', { blocos: [] }],
    ['blocos demais', { blocos: Array.from({ length: 21 }, () => bloco()) }],
    ['nome do plano vazio', { nome: '   ' }],
    ['nome do plano longo demais', { nome: 'x'.repeat(121) }],
    ['nome do bloco vazio', { blocos: [bloco({ nome: ' ' })] }],
    ['objetivo desconhecido', { blocos: [bloco({ objetivo: 'cutting' as never })] }],
    ['regra desconhecida', { blocos: [bloco({ regra: 'ondulada' as never })] }],
    ['duração zero', { blocos: [bloco({ semanas: 0 })] }],
    ['duração acima de 52 semanas', { blocos: [bloco({ semanas: 53 })] }],
    ['duração fracionada', { blocos: [bloco({ semanas: 1.5 })] }],
    ['duração ausente', { blocos: [{ ...bloco(), semanas: undefined }] }],
    ['seis dias', { blocos: [bloco({ dias: semana().slice(1) })] }],
    ['dia desconhecido', { blocos: [bloco({ dias: [...semana().slice(1), { dia: 'feriado' as never, prescricaoId: null }] })] }],
    ['ficha que não é uuid', { blocos: [bloco({ dias: semana({ seg: 'ficha-1' }) })] }],
    ['campo desconhecido no bloco', { blocos: [{ ...bloco(), regraParams: '{}' }] }],
    ['campo desconhecido no plano', { dataInicio: '2027-01-04' }],
    ['id que não é uuid', { id: 'plano-1' }],
  ])('recusa %s', async (_nome, over) => {
    await expect(publicar(corpo(over))).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('plano prescrito — regras do conteúdo', () => {
  it('bloco sem fim só vale no último lugar', () => {
    expect(() => validarPlano(plano([bloco(), bloco({ semanas: null })]))).not.toThrow();
    expect(() => validarPlano(plano([bloco({ semanas: null })]))).not.toThrow();
    expect(() => validarPlano(plano([bloco({ semanas: null }), bloco()]))).toThrow(BadRequestException);
  });

  it('cada bloco traz os sete dias, sem repetir', () => {
    const repetido = [...semana().slice(0, 6), { dia: 'seg' as const, prescricaoId: null }];
    expect(() => validarPlano(plano([bloco({ dias: repetido })]))).toThrow(BadRequestException);
    expect(() => validarPlano(plano([bloco({ dias: semana().slice(0, 6) })]))).toThrow(BadRequestException);
  });

  it('guarda os dias na ordem da semana e compara planos sem depender da ordem enviada', () => {
    const embaralhado = plano([bloco({ nome: ' Acumulação ', dias: [...semana({ seg: FICHA_A, qui: FICHA_B })].reverse() })]);
    expect(conteudoNormalizado(embaralhado).blocos[0].dias.map(({ dia }) => dia)).toEqual([...diasDaSemana]);
    expect(conteudoNormalizado(embaralhado).blocos[0].nome).toBe('Acumulação');
    expect(mesmoPlano(embaralhado, plano([bloco()]))).toBe(true);
    expect(mesmoPlano(plano([bloco()]), plano([bloco({ semanas: 5 })]))).toBe(false);
    expect(mesmoPlano(plano([bloco()]), plano([bloco({ dias: semana({ seg: FICHA_B, qui: FICHA_B }) })]))).toBe(false);
  });

  it.each([
    ['bloco que é uma lista', [[]]],
    ['bloco que é uma lista com um bloco dentro', [[bloco()]]],
    ['dia que é uma lista', [bloco({ dias: [[] as never, ...semana().slice(1)] })]],
    ['dias que não são lista', [bloco({ dias: 'seg' as never })]],
    ['dia nulo', [bloco({ dias: [null as never, ...semana().slice(1)] })]],
  ])('lista dentro de lista, que o DTO deixa passar, é recusada aqui: %s', (_nome, blocos) => {
    expect(() => validarPlano(plano(blocos as never))).toThrow(BadRequestException);
  });

  it('lista cada ficha uma vez', () => {
    expect(fichasDoPlano(plano())).toEqual([FICHA_A, FICHA_B]);
    expect(fichasDoPlano(plano([bloco({ dias: semana() })]))).toEqual([]);
  });

  it('a resposta traz o estado de hoje de cada ficha', () => {
    const guardado = { id: ID, versao: 2, vinculoId: VINCULO, nomePersonal: 'Marina', publicadoEm: EM, ...conteudoNormalizado(plano([bloco({ dias: semana({ seg: FICHA_A, qui: FICHA_B, sab: ID }) })])) };
    const resposta = respostaDoPlano(guardado, new Map([
      [FICHA_A, { id: FICHA_A, nome: 'Treino A renomeado', estadoRev: 3, disponivel: true }],
      [FICHA_B, { id: FICHA_B, nome: 'Treino B', estadoRev: 0, disponivel: false }],
    ]));
    expect(resposta).toMatchObject({ id: ID, versao: 2, vinculoId: VINCULO, nomePersonal: 'Marina', publicadoEm: EM.toISOString(), nome: 'Ciclo de verão' });
    const dias = Object.fromEntries(resposta.blocos[0].dias.map((dia) => [dia.dia, dia]));
    expect(dias.seg).toEqual({ dia: 'seg', prescricaoId: FICHA_A, nome: 'Treino A renomeado', estadoRev: 3 });
    // Arquivada ou retirada: o dia continua apontando para ela, com o aviso.
    expect(dias.qui).toEqual({ dia: 'qui', prescricaoId: FICHA_B, nome: 'Treino B', indisponivel: true });
    // Ficha que sumiu do vínculo.
    expect(dias.sab).toEqual({ dia: 'sab', prescricaoId: ID, nome: null, indisponivel: true });
    expect(dias.dom).toEqual({ dia: 'dom', prescricaoId: null, nome: null });
  });
});

type OrdemPedida = Partial<Record<'id' | 'versao', 'asc' | 'desc'>>[];
/** Ordena como o banco ordenaria: sem `versao: 'desc'` no pedido, a versão vigente NÃO vem primeiro. */
function ordenar(linhas: Linha[], pedido: OrdemPedida): Linha[] {
  return [...linhas].sort((a, b) => {
    for (const criterio of pedido) {
      const [campo, sentido] = Object.entries(criterio)[0] as ['id' | 'versao', 'asc' | 'desc'];
      const diferenca = campo === 'id' ? a.id.localeCompare(b.id) : a.versao - b.versao;
      if (diferenca) return sentido === 'asc' ? diferenca : -diferenca;
    }
    return 0;
  });
}

interface Linha { id: string; versao: number; vinculoId: string; nomePersonal: string; publicadoEm: Date; nome: string; blocos: unknown }

/** Banco em memória com o que o serviço usa: planos por (id, versão) e as fichas do vínculo. */
function montar({ fichas = [FICHA_A, FICHA_B], indisponiveis = [] as string[] } = {}) {
  const linhas: Linha[] = [];
  let relogio = EM.getTime();
  const tx = {
    $queryRaw: jest.fn().mockResolvedValue([]),
    cadastroProfissional: { findUniqueOrThrow: jest.fn().mockResolvedValue({ nome: 'Marina' }) },
    prescricao: {
      findMany: jest.fn().mockImplementation(async ({ where }: { where: { id: { in: string[] }; vinculoId: string } }) =>
        where.id.in.filter((id) => fichas.includes(id) && where.vinculoId === VINCULO).map((id) => ({
          id, estadoRev: 0, arquivada: indisponiveis.includes(id), retiradaEm: null, versoes: [{ nome: `Ficha ${id.slice(0, 2)}` }],
        }))),
    },
    planoPrescrito: {
      findUnique: jest.fn().mockImplementation(async ({ where }: { where: { id_versao: { id: string; versao: number } } }) =>
        linhas.find((l) => l.id === where.id_versao.id && l.versao === where.id_versao.versao) ?? null),
      findFirst: jest.fn().mockImplementation(async ({ where, orderBy }: { where: { id: string; vinculo?: { personalId: string } }; orderBy: OrdemPedida }) =>
        ordenar(linhas.filter((l) => l.id === where.id && (!where.vinculo || where.vinculo.personalId === 'personal')), orderBy)[0] ?? null),
      findFirstOrThrow: jest.fn().mockImplementation(async ({ where, orderBy }: { where: { id: string }; orderBy: OrdemPedida }) =>
        ordenar(linhas.filter((l) => l.id === where.id), orderBy)[0]),
      // Como o Prisma: ordena pelo que foi pedido e fica com a primeira linha de cada `id`.
      findMany: jest.fn().mockImplementation(async ({ where, orderBy }: { where: { vinculoId?: string }; orderBy: OrdemPedida }) => {
        const vistos = new Set<string>();
        return ordenar(linhas.filter((l) => !where.vinculoId || l.vinculoId === where.vinculoId), orderBy)
          .filter((l) => !vistos.has(l.id) && vistos.add(l.id));
      }),
      create: jest.fn().mockImplementation(async ({ data }: { data: Omit<Linha, 'publicadoEm'> }) => {
        if (linhas.some((l) => l.id === data.id && l.versao === data.versao)) {
          throw new Prisma.PrismaClientKnownRequestError('repetida', { code: 'P2002', clientVersion: 'teste' });
        }
        const linha = { ...data, publicadoEm: new Date(relogio += 60_000) };
        linhas.push(linha);
        return linha;
      }),
    },
  };
  const prisma = { ...tx, $transaction: jest.fn().mockImplementation(async (fn: (cliente: typeof tx) => unknown) => fn(tx)) };
  const vinculos = { exigirAcompanhamentoDoPersonal: jest.fn().mockResolvedValue({ personalId: 'personal', alunoId: 'aluno' }) };
  const service = new PlanosPrescritosService(prisma as unknown as PrismaService, vinculos as unknown as VinculoAcompanhamentoPolicy);
  return { service, tx, vinculos, linhas };
}

describe('PlanosPrescritosService', () => {
  const pedido = (over = {}) => ({ id: ID, vinculoId: VINCULO, ...plano(), ...over });

  it('publica a versão 1 em nome do personal, só com vínculo em atendimento', async () => {
    const { service, vinculos, linhas } = montar();
    const publicado = await service.publicar('personal', pedido());
    expect(publicado).toMatchObject({ id: ID, vinculoId: VINCULO, versao: 1, nomePersonal: 'Marina', nome: 'Ciclo de verão' });
    expect(publicado.blocos.map(({ nome, semanas }) => [nome, semanas])).toEqual([['Acumulação', 4], ['Deload', 1]]);
    expect(publicado.blocos[0].dias[0]).toEqual({ dia: 'seg', prescricaoId: FICHA_A, nome: 'Ficha 11' });
    expect(vinculos.exigirAcompanhamentoDoPersonal).toHaveBeenCalledWith(expect.anything(), 'personal', VINCULO, 'atendimento');
    expect(linhas).toHaveLength(1);
  });

  it('reenviar o mesmo pedido devolve o que já foi publicado, sem versão nova', async () => {
    const { service, linhas } = montar();
    const primeira = await service.publicar('personal', pedido());
    await expect(service.publicar('personal', pedido())).resolves.toEqual(primeira);
    expect(linhas).toHaveLength(1);
  });

  it('reenvio tardio da publicação devolve o plano como está hoje, não a versão 1', async () => {
    const { service } = montar();
    await service.publicar('personal', pedido());
    await service.atualizar('personal', ID, { ...plano(), nome: 'Ciclo v2', versaoBase: 1 });
    await expect(service.publicar('personal', pedido())).resolves.toMatchObject({ versao: 2, nome: 'Ciclo v2' });
  });

  it.each([
    ['publicar', (s: PlanosPrescritosService) => s.publicar('personal', pedido())],
    ['atualizar', (s: PlanosPrescritosService) => s.atualizar('personal', ID, { ...plano(), versaoBase: 1 })],
    ['consultar os publicados', (s: PlanosPrescritosService) => s.publicados('personal', VINCULO)],
  ])('vínculo de outro personal, encerrado ou em consulta impede %s', async (_nome, chamar) => {
    const { service, vinculos, linhas } = montar();
    await service.publicar('personal', pedido());
    vinculos.exigirAcompanhamentoDoPersonal.mockRejectedValue(new NotFoundException('Vínculo ativo não encontrado.'));
    await expect(chamar(service)).rejects.toBeInstanceOf(NotFoundException);
    expect(linhas).toHaveLength(1);
  });

  it('plano de outro personal responde como plano que não existe', async () => {
    const { service, vinculos } = montar();
    await service.publicar('personal', pedido());
    vinculos.exigirAcompanhamentoDoPersonal.mockClear();
    await expect(service.atualizar('intruso', ID, { ...plano(), versaoBase: 1 })).rejects.toThrow('Plano não encontrado.');
    expect(vinculos.exigirAcompanhamentoDoPersonal).not.toHaveBeenCalled();
  });

  it('trava as fichas do plano antes de conferir se estão disponíveis', async () => {
    const { service, tx } = montar();
    await service.publicar('personal', pedido());
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    const [sql, ...valores] = tx.$queryRaw.mock.calls[0] as [TemplateStringsArray, ...unknown[]];
    expect(sql.join('?')).toContain('FOR SHARE');
    expect(valores[0]).toBe(VINCULO);
  });

  it('o mesmo id com outro conteúdo ou outro vínculo é recusado', async () => {
    const { service } = montar();
    await service.publicar('personal', pedido());
    await expect(service.publicar('personal', pedido({ nome: 'Outro ciclo' }))).rejects.toBeInstanceOf(ConflictException);
    await expect(service.publicar('personal', pedido({ vinculoId: ID }))).rejects.toBeInstanceOf(ConflictException);
  });

  it.each([
    ['de outro vínculo ou inexistente', { fichas: [FICHA_A] }],
    ['arquivada ou retirada', { indisponiveis: [FICHA_B] }],
  ])('recusa plano com ficha %s e não grava nada', async (_nome, cenario) => {
    const { service, linhas } = montar(cenario);
    await expect(service.publicar('personal', pedido())).rejects.toBeInstanceOf(BadRequestException);
    expect(linhas).toHaveLength(0);
  });

  it('plano inválido é recusado antes de abrir transação', async () => {
    const { service, vinculos } = montar();
    await expect(service.publicar('personal', pedido({ blocos: [bloco({ semanas: null }), bloco()] }))).rejects.toBeInstanceOf(BadRequestException);
    expect(vinculos.exigirAcompanhamentoDoPersonal).not.toHaveBeenCalled();
  });

  it('plano só com dias livres não consulta fichas', async () => {
    const { service, tx } = montar();
    await expect(service.publicar('personal', pedido({ blocos: [bloco({ dias: semana() })] }))).resolves.toMatchObject({ versao: 1 });
    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });

  it('atualizar publica a versão seguinte e guarda a anterior', async () => {
    const { service, linhas, vinculos } = montar();
    await service.publicar('personal', pedido());
    const nova = await service.atualizar('personal', ID, { ...plano([bloco({ semanas: 6 })]), versaoBase: 1 });
    expect(nova).toMatchObject({ id: ID, versao: 2, vinculoId: VINCULO });
    expect(nova.blocos).toHaveLength(1);
    expect(linhas.map((l) => l.versao)).toEqual([1, 2]);
    expect(vinculos.exigirAcompanhamentoDoPersonal).toHaveBeenLastCalledWith(expect.anything(), 'personal', VINCULO, 'atendimento');
  });

  it('atualizar sobre versão antiga é recusado; reenviar a atualização que já entrou devolve a vigente', async () => {
    const { service, linhas } = montar();
    await service.publicar('personal', pedido());
    const mudanca = { ...plano([bloco({ semanas: 6 })]), versaoBase: 1 };
    const nova = await service.atualizar('personal', ID, mudanca);
    await expect(service.atualizar('personal', ID, mudanca)).resolves.toEqual(nova);
    await expect(service.atualizar('personal', ID, { ...plano(), versaoBase: 1 })).rejects.toBeInstanceOf(ConflictException);
    await expect(service.atualizar('personal', ID, { ...plano(), versaoBase: 5 })).rejects.toBeInstanceOf(ConflictException);
    expect(linhas).toHaveLength(2);
    // Reenvio tardio: a versão 3 já existe e a atualização 1→2 chega de novo.
    const terceira = await service.atualizar('personal', ID, { ...plano(), nome: 'Ciclo v3', versaoBase: 2 });
    await expect(service.atualizar('personal', ID, mudanca)).resolves.toEqual(terceira);
    expect(linhas).toHaveLength(3);
  });

  it('atualizar plano que não existe devolve 404 sem olhar vínculo', async () => {
    const { service, vinculos } = montar();
    await expect(service.atualizar('personal', ID, { ...plano(), versaoBase: 1 })).rejects.toBeInstanceOf(NotFoundException);
    expect(vinculos.exigirAcompanhamentoDoPersonal).not.toHaveBeenCalled();
  });

  it('dois envios iguais ao mesmo tempo: quem perde a corrida recebe o plano publicado, não um erro', async () => {
    const { service, tx, linhas } = montar();
    const primeira = await service.publicar('personal', pedido());
    // A outra transação gravou a versão 1 depois da leitura desta: a gravação esbarra na chave.
    tx.planoPrescrito.findUnique.mockResolvedValueOnce(null);
    await expect(service.publicar('personal', pedido())).resolves.toEqual(primeira);

    const mudanca = { ...plano(), nome: 'Ciclo v2', versaoBase: 1 };
    const segunda = await service.atualizar('personal', ID, mudanca);
    tx.planoPrescrito.findFirst.mockResolvedValueOnce(linhas[0]);
    await expect(service.atualizar('personal', ID, mudanca)).resolves.toEqual(segunda);
    expect(linhas).toHaveLength(2);
  });

  it('corrida com conteúdo diferente continua sendo conflito', async () => {
    const { service, tx, linhas } = montar();
    await service.publicar('personal', pedido());
    tx.planoPrescrito.findUnique.mockResolvedValueOnce(null);
    await expect(service.publicar('personal', pedido({ nome: 'Outro' }))).rejects.toBeInstanceOf(ConflictException);
    await service.atualizar('personal', ID, { ...plano(), nome: 'Ciclo v2', versaoBase: 1 });
    tx.planoPrescrito.findFirst.mockResolvedValueOnce(linhas[0]);
    await expect(service.atualizar('personal', ID, { ...plano(), nome: 'Ciclo de outro aparelho', versaoBase: 1 })).rejects.toBeInstanceOf(ConflictException);
    // Chave repetida nas duas tentativas vira conflito, nunca erro interno.
    tx.planoPrescrito.findUnique.mockResolvedValue(null);
    await expect(service.publicar('personal', pedido())).rejects.toBeInstanceOf(ConflictException);
    expect(linhas).toHaveLength(2);
  });

  it('erro que não é de versão repetida sobe como veio', async () => {
    const { service, tx } = montar();
    tx.planoPrescrito.create.mockRejectedValue(new Error('banco fora'));
    await expect(service.publicar('personal', pedido())).rejects.toThrow('banco fora');
    tx.planoPrescrito.findFirst.mockRejectedValue(new Error('banco fora'));
    await expect(service.atualizar('personal', ID, { ...plano(), versaoBase: 1 })).rejects.toThrow('banco fora');
  });

  it('o aluno recebe só a versão vigente de cada plano, do mais recente para o mais antigo', async () => {
    const { service, tx } = montar();
    const outro = '33333333-3333-4333-8333-333333333333';
    await service.publicar('personal', pedido());
    await service.publicar('personal', pedido({ id: outro, nome: 'Ciclo de inverno' }));
    await service.atualizar('personal', ID, { ...plano(), nome: 'Ciclo de verão v2', versaoBase: 1 });
    const recebidos = await service.recebidos('aluno');
    expect(recebidos.map(({ nome, versao }) => [nome, versao])).toEqual([['Ciclo de verão v2', 2], ['Ciclo de inverno', 1]]);
    expect(tx.planoPrescrito.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { vinculo: { alunoId: 'aluno', encerradoEm: null } }, distinct: ['id'],
    }));
  });

  it('o personal consulta os planos do vínculo, mesmo em modo de consulta', async () => {
    const { service, vinculos } = montar();
    await service.publicar('personal', pedido());
    await expect(service.publicados('personal', VINCULO)).resolves.toHaveLength(1);
    expect(vinculos.exigirAcompanhamentoDoPersonal).toHaveBeenLastCalledWith(expect.anything(), 'personal', VINCULO, 'consulta');
  });

  it('ficha arquivada depois da publicação aparece com aviso para o aluno', async () => {
    const cenario = montar();
    await cenario.service.publicar('personal', pedido());
    cenario.tx.prescricao.findMany.mockResolvedValue([
      { id: FICHA_A, estadoRev: 2, arquivada: false, retiradaEm: null, versoes: [{ nome: 'Treino A' }] },
      { id: FICHA_B, estadoRev: 0, arquivada: false, retiradaEm: EM, versoes: [{ nome: 'Treino B' }] },
    ]);
    const [recebido] = await cenario.service.recebidos('aluno');
    expect(recebido.blocos[0].dias.filter(({ prescricaoId }) => prescricaoId)).toEqual([
      { dia: 'seg', prescricaoId: FICHA_A, nome: 'Treino A', estadoRev: 2 },
      { dia: 'qui', prescricaoId: FICHA_B, nome: 'Treino B', indisponivel: true },
    ]);
  });
});
