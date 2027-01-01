import { type INestApplication, NotFoundException } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';

import type { PrismaService } from '../prisma/prisma.service';

import { CompartilhamentoItensController } from './compartilhamento-itens.controller';
import { CompartilhamentoItensService } from './compartilhamento-itens.service';
import type { VinculoAcompanhamentoPolicy } from './vinculo-acompanhamento.policy';

const concedidoEm = new Date('2026-12-05T12:00:00.000Z');
const data = new Date('2026-12-01T00:00:00.000Z');
const antiga = { dobrasMm: { coxa: 20 }, sexo: 'feminino', nascimento: '1990-05-17' };
const nova = { dobrasMm: { coxa: 10 }, sexo: 'masculino', nascimento: '1991-06-18' };

const linha = (composicao: unknown) => ({
  id: 'av-1', data, objetivos: null, experiencia: null, limitacoes: null, observacoes: null, pesoKg: 70, alturaCm: null,
  circunferencias: [], testes: [], publicadaEm: concedidoEm, revisaoAtual: 2, composicao, gordura: null,
});

interface Concessao { vinculoId: string; alunoId: string; avaliacaoId: string; revisao: number; revogadoEm: Date | null }
interface Filtro { where: Omit<Concessao, 'revisao'> }

/** A revisão 1 está no snapshot; a 2, na linha viva. As concessões são filtradas pelo `where` do serviço. */
function servico({ concessao = {}, snapshot = antiga as unknown, itens = [] as unknown[] }: {
  concessao?: Partial<Concessao>; snapshot?: unknown; itens?: unknown[];
} = {}) {
  const concessoes: Concessao[] = [
    { vinculoId: 'destino', alunoId: 'aluno-1', avaliacaoId: 'av-1', revisao: 1, revogadoEm: null, ...concessao },
  ];
  const tx = {
    $queryRaw: jest.fn().mockResolvedValue(itens),
    compartilhamentoAvaliacao: { findFirst: jest.fn(async ({ where }: Filtro) => concessoes.find((item) =>
      item.vinculoId === where.vinculoId && item.alunoId === where.alunoId && item.avaliacaoId === where.avaliacaoId
      && item.revogadoEm === where.revogadoEm) ?? null) },
    avaliacao: { findFirst: jest.fn().mockResolvedValue(linha(nova)) },
    revisaoAvaliacao: { findUnique: jest.fn().mockResolvedValue(linha(snapshot)) },
  };
  const prisma = { $transaction: (fn: (cliente: unknown) => unknown) => fn(tx) };
  const politica = { exigirAcompanhamentoDoPersonal: jest.fn(async (_tx: unknown, personalId: string) => {
    if (personalId !== 'personal-1') throw new NotFoundException();
    return { alunoId: 'aluno-1' };
  }) };
  return { tx, service: new CompartilhamentoItensService(prisma as unknown as PrismaService, politica as unknown as VinculoAcompanhamentoPolicy) };
}

describe('sexo e nascimento na avaliação compartilhada (#255)', () => {
  it('vêm da revisão concedida, não da mais nova', async () => {
    const lida = await servico().service.lerAvaliacao('personal-1', 'destino', 'av-1');
    expect(lida).toMatchObject({ revisao: 1, composicao: antiga });
    expect(JSON.stringify(lida)).not.toMatch(/masculino|1991/);

    const atual = await servico({ concessao: { revisao: 2 } }).service.lerAvaliacao('personal-1', 'destino', 'av-1');
    expect(atual.composicao).toStrictEqual(nova);
  });

  it('saem mesmo sem dobras; o que a revisão concedida não tem não é completado pela mais nova', async () => {
    const semDobras = await servico({ snapshot: { sexo: 'feminino' } }).service.lerAvaliacao('personal-1', 'destino', 'av-1');
    expect(semDobras.composicao).toStrictEqual({ sexo: 'feminino' });
    const vazia = await servico({ snapshot: null }).service.lerAvaliacao('personal-1', 'destino', 'av-1');
    expect(vazia).not.toHaveProperty('composicao');
  });

  it.each<[string, Partial<Concessao>, string]>([
    ['concessão revogada', { revogadoEm: concedidoEm }, 'personal-1'],
    ['concessão de outro vínculo', { vinculoId: 'outro' }, 'personal-1'],
    ['concessão de outro aluno', { alunoId: 'aluno-2' }, 'personal-1'],
    ['personal de fora do vínculo', {}, 'personal-2'],
  ])('%s: 404, sem ler a avaliação', async (_caso, concessao, personalId) => {
    const { service, tx } = servico({ concessao });
    await expect(service.lerAvaliacao(personalId, 'destino', 'av-1')).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.avaliacao.findFirst).not.toHaveBeenCalled();
    expect(tx.revisaoAvaliacao.findUnique).not.toHaveBeenCalled();
  });

  it('a listagem não pede a composição nem a repassa', async () => {
    const comum = { concedidoEm, data, composicao: antiga, sexo: 'feminino', nascimento: '1990-05-17' };
    const { service, tx } = servico({ itens: [
      { ...comum, tipo: 'avaliacao', id: 'av-1', revisao: 1, formato: null, tamanho: null, pose: null, avaliacaoId: null },
      { ...comum, tipo: 'foto', id: 'f-1', revisao: null, formato: 'image/png', tamanho: 9, pose: 'frente', avaliacaoId: null },
    ] });
    const { itens } = await service.listarCompartilhados('personal-1', 'destino');
    const base = { concedidoEm: concedidoEm.toISOString(), data: '2026-12-01' };
    expect(itens).toStrictEqual([
      { ...base, tipo: 'avaliacao', id: 'av-1', revisao: 1, formato: null, tamanho: null },
      { ...base, tipo: 'foto', id: 'f-1', revisao: null, formato: 'image/png', tamanho: 9, pose: 'frente' },
    ]);
    expect((tx.$queryRaw.mock.calls[0][0] as string[]).join('?')).not.toMatch(/composicao|sexo|nascimento/i);
  });
});

describe('OpenAPI da avaliação compartilhada (#255)', () => {
  let app: INestApplication;
  afterAll(async () => { await app?.close(); });

  it('a composição documentada é a enviada; o item da lista não a declara', async () => {
    const modulo = await Test.createTestingModule({ controllers: [CompartilhamentoItensController] }).useMocker(() => ({})).compile();
    app = modulo.createNestApplication();
    const schemas = SwaggerModule.createDocument(app, new DocumentBuilder().build()).components!.schemas as Record<
      string, { properties: Record<string, { description?: string; example?: object }> }>;
    const { composicao } = schemas.AvaliacaoCompartilhadaDto.properties;
    expect(JSON.stringify(composicao)).toContain('#/components/schemas/ComposicaoAvaliacaoDto');
    expect(composicao.description).toMatch(/sexo e data de nascimento/);
    const campos = Object.keys(schemas.ComposicaoAvaliacaoDto.properties);
    expect(campos).toEqual(['dobrasMm', 'sexo', 'nascimento']);
    expect(Object.keys(composicao.example!)).toEqual(campos);
    for (const campo of ['composicao', 'sexo', 'nascimento']) expect(schemas.ItemCompartilhadoDto.properties).not.toHaveProperty(campo);
  });
});
