import type { EnviarRelatorioCiclo } from '@academia/contracts';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import type { PrismaService } from '../prisma/prisma.service';
import { buildValidationPipe } from '../validation';
import type { VinculoAcompanhamentoPolicy } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';

import { conteudoDoRelatorio } from './relatorio-ciclo-conteudo';
import { AlterarCompartilhamentoRelatorioCicloDto, EnviarRelatorioCicloDto } from './relatorios-ciclo.dto';
import { RelatoriosCicloService } from './relatorios-ciclo.service';

const VINCULO = '0b1f4a1e-9f0e-4d55-8a35-0f6d1d2c3b4a';
const OUTRO_VINCULO = '7c2d8e0a-1b3c-4d5e-8f9a-0b1c2d3e4f5a';
const PLANO = '5f0c9a52-6a37-4d4e-9d0f-1c5b9f3d7a11';
const PLANO_DE_OUTRO = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const ALUNO = 'aluno-1';
const PERSONAL = 'personal-1';

const aderencia = { feitos: 7, previstos: 8, cumpridos: 6, percentual: 75 };
const relatorio = (over: Record<string, unknown> = {}): EnviarRelatorioCiclo => ({
  planoId: PLANO, versao: 1, estado: 'em-andamento', inicio: '2026-12-07', fim: '2027-01-10', ate: '2026-12-31',
  semanasDecorridas: 4, totalSemanas: 5, aderencia,
  semanas: [{ numero: 1, parcial: false, feitos: 2, previstos: 2, cumpridos: 2, percentual: 100 }, { numero: 2, parcial: true, feitos: 1, previstos: 2, cumpridos: 1, percentual: 50 }],
  blocos: [
    { nome: 'Acumulação', objetivo: 'hipertrofia', semanaInicial: 1, semanaFinal: 4, series: 120, futuro: false, ...aderencia },
    { nome: 'Deload', objetivo: 'deload', semanaInicial: 5, semanaFinal: null, series: 0, futuro: true, feitos: 0, previstos: 0, cumpridos: 0, percentual: null },
  ],
  totalSeries: 120, volume: [{ grupo: 'Peito', series: 40 }],
  cargas: [{ nome: 'Supino reto', primeiraKg: 60, melhorKg: 67.5, sessoes: 6 }],
  medidas: [
    { chave: 'peso', inicial: { valor: 80.2, data: '2026-12-06' }, final: { valor: 79.1, data: '2026-12-30' } },
    { chave: 'circ.cintura', inicial: { valor: 84, data: '2026-12-06' }, final: null },
  ],
  ...over,
} as EnviarRelatorioCiclo);

describe('relatório de ciclo — entrada', () => {
  // O MESMO pipe do main.ts — é o que a API aplica ao @Body() em produção.
  const pipe = buildValidationPipe();
  const enviar = (valor: unknown) => pipe.transform(valor, { type: 'body', metatype: EnviarRelatorioCicloDto });

  it('aceita o relatório inteiro, com os nulos previstos', async () => {
    await expect(enviar(relatorio())).resolves.toMatchObject({ planoId: PLANO, versao: 1, totalSeries: 120 });
    await expect(enviar(relatorio({ fim: null, totalSemanas: null, semanas: [], blocos: [], volume: [], cargas: [], medidas: [] }))).resolves.toBeDefined();
  });

  it.each([
    ['plano que não é uuid', { planoId: 'plano-1' }],
    ['versão zero', { versao: 0 }],
    ['estado desconhecido', { estado: 'pausado' }],
    ['início fora do formato', { inicio: '07/12/2026' }],
    ['campo desconhecido', { fotos: [] }],
    ['campo desconhecido dentro de uma semana', { semanas: [{ ...relatorio().semanas[0], blocoId: 'b1' }] }],
    ['percentual acima de 100', { aderencia: { ...aderencia, percentual: 101 } }],
    ['objetivo desconhecido', { blocos: [{ ...relatorio().blocos[0], objetivo: 'cutting' }] }],
    ['carga negativa', { cargas: [{ nome: 'Supino', primeiraKg: -1, melhorKg: 10, sessoes: 1 }] }],
    ['chave de medida desconhecida', { medidas: [{ chave: 'altura', inicial: null, final: null }] }],
    ['blocos demais', { blocos: Array.from({ length: 101 }, () => relatorio().blocos[0]) }],
    ['versão que não cabe na coluna', { versao: 3_000_000_000 }],
    ['semanas demais na lista', { semanas: Array.from({ length: 521 }, (_, i) => ({ ...relatorio().semanas[0], numero: i + 1 })) }],
    ['semanas que não são lista', { semanas: 'todas' }],
  ])('recusa %s', async (_nome, over) => {
    await expect(enviar(relatorio(over))).rejects.toBeInstanceOf(BadRequestException);
  });

  it('a troca do compartilhamento pede um booleano', async () => {
    const alterar = (valor: unknown) => pipe.transform(valor, { type: 'body', metatype: AlterarCompartilhamentoRelatorioCicloDto });
    await expect(alterar({ compartilhando: false })).resolves.toMatchObject({ compartilhando: false });
    await expect(alterar({ compartilhando: 'sim' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(alterar({})).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('conteudoDoRelatorio', () => {
  it('copia só o conteúdo conhecido, sem o plano e a versão, e apara os nomes', () => {
    const lido = conteudoDoRelatorio({ ...relatorio({ blocos: [{ ...relatorio().blocos[0], nome: '  Acumulação ' }] }), fotos: ['x'] });
    expect(lido).not.toHaveProperty('planoId');
    expect(lido).not.toHaveProperty('fotos');
    expect(lido.blocos[0].nome).toBe('Acumulação');
    expect(lido.medidas[1]).toEqual({ chave: 'circ.cintura', inicial: { valor: 84, data: '2026-12-06' }, final: null });
    expect(Object.keys(lido)).toEqual([
      'estado', 'inicio', 'fim', 'ate', 'semanasDecorridas', 'totalSemanas', 'aderencia', 'semanas', 'blocos', 'totalSeries', 'volume', 'cargas', 'medidas',
    ]);
  });

  it.each([
    ['semana que é uma lista', { semanas: [[]] }],
    ['bloco que é uma lista com um bloco dentro', { blocos: [[relatorio().blocos[0]]] }],
    ['medida nula', { medidas: [null] }],
    ['ponto de medida que é uma lista', { medidas: [{ chave: 'peso', inicial: [], final: null }] }],
    ['aderência que é uma lista', { aderencia: [] }],
    ['dia que não existe', { inicio: '2026-02-31' }],
    ['fim antes do início', { fim: '2026-12-01' }],
    ['até antes do início', { ate: '2026-12-01' }],
    ['cumpridos acima dos previstos', { aderencia: { ...aderencia, cumpridos: 9 } }],
    ['semana repetida', { semanas: [relatorio().semanas[0], relatorio().semanas[0]] }],
    ['medida repetida', { medidas: [relatorio().medidas[0], relatorio().medidas[0]] }],
    ['número que não é finito', { cargas: [{ nome: 'Supino', primeiraKg: Number.NaN, melhorKg: 10, sessoes: 1 }] }],
    ['nome de bloco só com espaços', { blocos: [{ ...relatorio().blocos[0], nome: '   ' }] }],
  ])('recusa o que o DTO deixa passar: %s', (_nome, over) => {
    expect(() => conteudoDoRelatorio(relatorio(over))).toThrow(BadRequestException);
  });
});

interface Copia { vinculoId: string; planoId: string; versao: number; conteudo: unknown; atualizadoEm: Date }

/** Banco em memória com o que o serviço usa; a cascata e a chave estrangeira das cópias são imitadas. */
function montar({ encerrado = false } = {}) {
  const vinculos = [{ id: VINCULO, alunoId: ALUNO, encerradoEm: encerrado ? new Date() : null }, { id: OUTRO_VINCULO, alunoId: 'outro-aluno', encerradoEm: null }];
  const compartilhamentos = new Map<string, { vinculoId: string; concedidoEm: Date }>();
  const copias: Copia[] = [];
  const planos = [
    { id: PLANO, versao: 1, vinculoId: VINCULO, nome: 'Ciclo de verão' }, { id: PLANO, versao: 2, vinculoId: VINCULO, nome: 'Ciclo de verão II' },
    { id: PLANO_DE_OUTRO, versao: 1, vinculoId: OUTRO_VINCULO, nome: 'De outro aluno' },
  ];
  let relogio = Date.parse('2026-12-31T10:00:00.000Z');
  const acontecimentos = { antesDeGravar: undefined as (() => void) | undefined };
  const travas: string[] = [];
  const tx = {
    vinculoAcompanhamento: {
      findFirst: async ({ where }: { where: { id: string; alunoId: string } }) =>
        vinculos.find((v) => v.id === where.id && v.alunoId === where.alunoId) ?? null,
    },
    // A consulta que trava a linha do vínculo: (id, aluno) e, quando só vale ativo, o trecho extra.
    $queryRaw: async (partes: TemplateStringsArray, id: string, alunoId: string, soAtivo: Prisma.Sql) => {
      const sql = partes.join('?') + soAtivo.sql;
      travas.push(sql);
      const ativo = soAtivo.sql.includes('encerrado_em IS NULL');
      return vinculos.filter((v) => v.id === id && v.alunoId === alunoId && (!ativo || v.encerradoEm === null)).map(({ id: achado }) => ({ id: achado }));
    },
    compartilhamentoRelatorioCiclo: {
      findUnique: async ({ where }: { where: { vinculoId: string } }) => compartilhamentos.get(where.vinculoId) ?? null,
      upsert: async ({ where }: { where: { vinculoId: string } }) => {
        if (!compartilhamentos.has(where.vinculoId)) compartilhamentos.set(where.vinculoId, { vinculoId: where.vinculoId, concedidoEm: new Date(relogio += 1000) });
        return compartilhamentos.get(where.vinculoId);
      },
      deleteMany: async ({ where }: { where: { vinculoId: string } }) => {
        compartilhamentos.delete(where.vinculoId);
        for (let i = copias.length - 1; i >= 0; i -= 1) if (copias[i].vinculoId === where.vinculoId) copias.splice(i, 1);
      },
    },
    planoPrescrito: {
      findUnique: async ({ where }: { where: { id_versao: { id: string; versao: number } } }) =>
        planos.find((p) => p.id === where.id_versao.id && p.versao === where.id_versao.versao) ?? null,
      findMany: async ({ where }: { where: { OR: { id: string; versao: number }[] } }) =>
        planos.filter((p) => where.OR.some((o) => o.id === p.id && o.versao === p.versao)),
    },
    relatorioCiclo: {
      upsert: async ({ create }: { create: Copia }) => {
        acontecimentos.antesDeGravar?.();
        if (!compartilhamentos.has(create.vinculoId)) {
          throw new Prisma.PrismaClientKnownRequestError('fk', { code: 'P2003', clientVersion: 'teste' });
        }
        const existente = copias.findIndex((c) => c.vinculoId === create.vinculoId && c.planoId === create.planoId);
        if (existente >= 0) copias[existente] = create; else copias.push(create);
      },
      findMany: async ({ where }: { where: { vinculoId: string } }) =>
        copias.filter((c) => c.vinculoId === where.vinculoId).sort((a, b) => b.atualizadoEm.getTime() - a.atualizadoEm.getTime()),
    },
  };
  const prisma = { $transaction: async <T>(operacao: (cliente: typeof tx) => Promise<T>) => operacao(tx) } as unknown as PrismaService;
  const exigir = jest.fn(async (_tx: unknown, personalId: string, vinculoId: string) => {
    if (personalId !== PERSONAL || vinculoId !== VINCULO) throw new NotFoundException('Vínculo ativo não encontrado.');
    return { personalId, alunoId: ALUNO };
  });
  const servico = new RelatoriosCicloService(prisma, { exigirAcompanhamentoDoPersonal: exigir } as unknown as VinculoAcompanhamentoPolicy);
  return { servico, copias, compartilhamentos, vinculos, exigir, acontecimentos, travas };
}

describe('RelatoriosCicloService', () => {
  it('começa desligado; ligar guarda a data e ligar de novo não a muda', async () => {
    const { servico } = montar();
    await expect(servico.compartilhamento(ALUNO, VINCULO)).resolves.toEqual({ compartilhando: false, desde: null });
    const ligado = await servico.alterar(ALUNO, VINCULO, true);
    expect(ligado).toEqual({ compartilhando: true, desde: expect.any(String) });
    await expect(servico.alterar(ALUNO, VINCULO, true)).resolves.toEqual(ligado);
  });

  it('desligado, o envio é recusado e o personal vê que o aluno não compartilha', async () => {
    const { servico, copias } = montar();
    await expect(servico.enviar(ALUNO, VINCULO, relatorio())).rejects.toBeInstanceOf(ForbiddenException);
    expect(copias).toHaveLength(0);
    await expect(servico.recebidos(PERSONAL, VINCULO)).resolves.toEqual({ compartilhando: false, relatorios: [] });
  });

  it('ligado, o personal lê a cópia com o nome do plano e a data; novo envio do mesmo plano substitui', async () => {
    const { servico, copias, exigir } = montar();
    await servico.alterar(ALUNO, VINCULO, true);
    const { atualizadoEm } = await servico.enviar(ALUNO, VINCULO, relatorio());
    const lido = await servico.recebidos(PERSONAL, VINCULO);
    expect(exigir).toHaveBeenCalledWith(expect.anything(), PERSONAL, VINCULO, 'consulta');
    expect(lido.compartilhando).toBe(true);
    expect(lido.relatorios).toEqual([{ ...relatorio(), nomePlano: 'Ciclo de verão', atualizadoEm }]);

    await servico.enviar(ALUNO, VINCULO, relatorio({ versao: 2, totalSeries: 150 }));
    expect(copias).toHaveLength(1);
    expect((await servico.recebidos(PERSONAL, VINCULO)).relatorios[0]).toMatchObject({ versao: 2, totalSeries: 150, nomePlano: 'Ciclo de verão II' });
  });

  it('desligar apaga as cópias; ligar de novo começa vazio', async () => {
    const { servico, copias } = montar();
    await servico.alterar(ALUNO, VINCULO, true);
    await servico.enviar(ALUNO, VINCULO, relatorio());
    await expect(servico.alterar(ALUNO, VINCULO, false)).resolves.toEqual({ compartilhando: false, desde: null });
    expect(copias).toHaveLength(0);
    await servico.alterar(ALUNO, VINCULO, true);
    await expect(servico.recebidos(PERSONAL, VINCULO)).resolves.toEqual({ compartilhando: true, relatorios: [] });
  });

  it('só aceita o ciclo de um plano deste vínculo, na versão que existe', async () => {
    const { servico } = montar();
    await servico.alterar(ALUNO, VINCULO, true);
    await expect(servico.enviar(ALUNO, VINCULO, relatorio({ planoId: PLANO_DE_OUTRO }))).rejects.toBeInstanceOf(NotFoundException);
    await expect(servico.enviar(ALUNO, VINCULO, relatorio({ versao: 3 }))).rejects.toBeInstanceOf(NotFoundException);
  });

  it('vínculo de outro aluno responde como inexistente em tudo', async () => {
    const { servico } = montar();
    await expect(servico.compartilhamento(ALUNO, OUTRO_VINCULO)).rejects.toBeInstanceOf(NotFoundException);
    await expect(servico.alterar(ALUNO, OUTRO_VINCULO, true)).rejects.toBeInstanceOf(NotFoundException);
    await expect(servico.alterar(ALUNO, OUTRO_VINCULO, false)).rejects.toBeInstanceOf(NotFoundException);
    await expect(servico.enviar(ALUNO, OUTRO_VINCULO, relatorio())).rejects.toBeInstanceOf(NotFoundException);
    await expect(servico.recebidos('outro-personal', VINCULO)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('vínculo encerrado: não liga nem envia, mas o aluno ainda consulta e desliga', async () => {
    const { servico, vinculos, copias } = montar();
    await servico.alterar(ALUNO, VINCULO, true);
    await servico.enviar(ALUNO, VINCULO, relatorio());
    vinculos[0].encerradoEm = new Date();
    await expect(servico.enviar(ALUNO, VINCULO, relatorio())).rejects.toBeInstanceOf(NotFoundException);
    await expect(servico.compartilhamento(ALUNO, VINCULO)).resolves.toMatchObject({ compartilhando: true });
    await expect(servico.alterar(ALUNO, VINCULO, false)).resolves.toEqual({ compartilhando: false, desde: null });
    expect(copias).toHaveLength(0);
    await expect(servico.alterar(ALUNO, VINCULO, true)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('relatório inválido é recusado antes de qualquer consulta ao banco', async () => {
    const { servico, copias } = montar();
    await servico.alterar(ALUNO, VINCULO, true);
    await expect(servico.enviar(ALUNO, VINCULO, relatorio({ semanas: [[]] }))).rejects.toBeInstanceOf(BadRequestException);
    expect(copias).toHaveLength(0);
  });

  it('se o aluno desliga em outro aparelho no meio do envio, a cópia não entra', async () => {
    const { servico, copias, compartilhamentos, acontecimentos } = montar();
    await servico.alterar(ALUNO, VINCULO, true);
    acontecimentos.antesDeGravar = () => compartilhamentos.delete(VINCULO);
    await expect(servico.enviar(ALUNO, VINCULO, relatorio())).rejects.toBeInstanceOf(ForbiddenException);
    expect(copias).toHaveLength(0);
  });

  it('ligar e enviar travam a linha do vínculo ativo; desligar trava o vínculo em qualquer estado; consultar não trava', async () => {
    const { servico, travas } = montar();
    await servico.compartilhamento(ALUNO, VINCULO);
    expect(travas).toHaveLength(0);
    await servico.alterar(ALUNO, VINCULO, true);
    await servico.enviar(ALUNO, VINCULO, relatorio());
    await servico.alterar(ALUNO, VINCULO, false);
    expect(travas).toHaveLength(3);
    expect(travas.every((sql) => sql.includes('FOR NO KEY UPDATE'))).toBe(true);
    expect(travas.map((sql) => sql.includes('encerrado_em IS NULL'))).toEqual([true, true, false]);
  });
});

describe('relatório de ciclo — o que o app do aluno consegue produzir', () => {
  const pipe = buildValidationPipe();
  const passar = async (over: Record<string, unknown>) =>
    conteudoDoRelatorio(await pipe.transform(relatorio(over), { type: 'body', metatype: EnviarRelatorioCicloDto }));

  it('aceita carga digitada alta, nomes longos, muitos blocos e nome com emoji no limite', async () => {
    const nome = `${'a'.repeat(254)}💪`;
    const lido = await passar({
      cargas: [{ nome, primeiraKg: 2500, melhorKg: 9999, sessoes: 1 }],
      volume: [{ grupo: 'g'.repeat(255), series: 1 }],
      blocos: Array.from({ length: 100 }, () => ({ ...relatorio().blocos[0], nome })),
      medidas: [{ chave: 'peso', inicial: { valor: 1500, data: '2026-12-06' }, final: null }],
    });
    expect(lido.cargas[0]).toMatchObject({ nome, melhorKg: 9999 });
    expect(lido.blocos).toHaveLength(100);
  });

  it.each([
    ['caractere nulo', 'Supi\u0000no'],
    ['metade de um emoji', 'Supino \uD83D'],
    ['segunda metade solta', '\uDCAA Supino'],
    ['256 caracteres', 'a'.repeat(256)],
  ])('recusa com 400 um nome que o banco não guardaria: %s', (_nome, nome) => {
    expect(() => conteudoDoRelatorio(relatorio({ cargas: [{ nome, primeiraKg: 1, melhorKg: 1, sessoes: 1 }] }))).toThrow(BadRequestException);
  });
});
