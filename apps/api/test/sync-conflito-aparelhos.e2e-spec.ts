/**
 * E2E contra Postgres real (docker compose up -d postgres + migrate deploy): dois aparelhos da mesma
 * conta editam a mesma linha e o que editou ANTES sincroniza DEPOIS (issue #221). A API respondia 500
 * e desfazia o backup inteiro do aparelho atrasado, a cada tentativa. Só um Prisma de verdade pega o
 * defeito: é ele quem valida o `create` do upsert.
 */
import { randomUUID } from 'node:crypto';

import type { SyncChanges, SyncRequest, SyncResponse } from '@academia/contracts';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';

import { AppModule } from '../src/app.module';
import { FilaConviteAcompanhamentoWorker } from '../src/convites-acompanhamento/fila-convite-acompanhamento.worker';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildValidationPipe } from '../src/validation';

process.env.JWT_ACCESS_SECRET = 'sync-conflito-e2e-' + 'x'.repeat(32);
process.env.DATABASE_URL ||= 'postgresql://academia:academia@localhost:5433/academia_db';

const CRIADA = '2026-01-01T10:00:00.000Z';
const EDICAO_DE_A = '2026-01-01T11:00:00.000Z';
const EDICAO_DE_B = '2026-01-01T12:00:00.000Z';
const EDICAO_DE_C = '2026-01-01T13:00:00.000Z';

const vazio = (): SyncChanges => ({
  exercises: [], treinos: [], treinoExercicios: [], sessaoTreinos: [], sessaoExercicios: [],
  seriesRegistradas: [], serieSegmentos: [], registrosPeso: [], userSettings: [], exerciseAlternatives: [],
});
const relogio = { createdAt: CRIADA, updatedAt: CRIADA, deletedAt: null as string | null };

const peso = (id: string) => ({ id, pesoKg: 80, dataRegistro: CRIADA, observacao: null as string | null, ...relogio });
const treino = (id: string) => ({ id, name: 'Treino A', objetivo: null, ...relogio });
const sessao = (id: string, treinoId: string | null) => ({
  id, treinoId, treinoNomeSnapshot: 'Treino A', dataHoraInicio: CRIADA, dataHoraFim: null as string | null,
  status: 'em_andamento' as const, arquivado: false, ...relogio,
});

describe('Sync: conflito entre dois aparelhos (PostgreSQL)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let userId: string;
  let token: string;

  const sincronizar = async (changes: Partial<SyncRequest['changes']>, since: string | null = null) => {
    const res = await request(app.getHttpServer()).post('/api/v1/sync').auth(token, { type: 'bearer' })
      .send({ since, changes: { ...vazio(), ...changes } });
    expect({ status: res.status, erro: res.status === 201 ? null : res.body }).toEqual({ status: 201, erro: null });
    return res.body as SyncResponse;
  };

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(FilaConviteAcompanhamentoWorker).useValue({})
      .compile();
    app = modulo.createNestApplication();
    app.useGlobalPipes(buildValidationPipe());
    app.setGlobalPrefix('api/v1');
    await app.init();
    prisma = app.get(PrismaService);
    const conta = await prisma.user.create({ data: {
      email: `sync-${randomUUID()}@example.test`, name: 'Sync', password: randomUUID(), emailVerifiedAt: new Date(),
    } });
    userId = conta.id;
    token = app.get(JwtService).sign({ sub: conta.id, email: conta.email }, { secret: process.env.JWT_ACCESS_SECRET });
  });

  afterAll(async () => {
    if (userId) await prisma.user.delete({ where: { id: userId } }); // cascateia os dados da conta
    await app?.close();
  });

  it('peso: o aparelho atrasado recebe a versão vencedora e o resto do backup dele é gravado', async () => {
    const id = randomUUID();
    const soDeA = randomUUID();
    await sincronizar({ registrosPeso: [peso(id)] });
    const deB = { ...peso(id), pesoKg: 79.5, observacao: 'de B', updatedAt: EDICAO_DE_B };
    // Cursor que A teria depois de B: a linha precisa voltar pelo conflito, não por ser novidade.
    const { newCursor } = await sincronizar({ registrosPeso: [deB] });
    await prisma.registroPeso.update({ where: { id }, data: { serverUpdatedAt: new Date(CRIADA) } });

    const { serverChanges } = await sincronizar({
      registrosPeso: [
        { ...peso(id), pesoKg: 99, observacao: 'de A', updatedAt: EDICAO_DE_A },
        { ...peso(soDeA), pesoKg: 78 },
      ],
    }, newCursor);

    expect(serverChanges.registrosPeso.find((r) => r.id === id)).toEqual(deB);
    expect(await prisma.registroPeso.findUnique({ where: { id } })).toMatchObject({ ...deB, userId });
    expect(await prisma.registroPeso.findUnique({ where: { id: soDeA } })).toMatchObject({ pesoKg: 78, userId });
  });

  it('peso: excluído em B depois da edição de A continua excluído, e A recebe a exclusão', async () => {
    const id = randomUUID();
    await sincronizar({ registrosPeso: [{ ...peso(id), updatedAt: EDICAO_DE_B, deletedAt: EDICAO_DE_B }] });

    const { serverChanges } = await sincronizar({ registrosPeso: [{ ...peso(id), pesoKg: 99, updatedAt: EDICAO_DE_A }] });

    expect(serverChanges.registrosPeso.find((r) => r.id === id)).toMatchObject({ pesoKg: 80, deletedAt: EDICAO_DE_B });
  });

  it('peso: edição de um terceiro aparelho gravada entre a leitura e a escrita de A não é desfeita', async () => {
    const id = randomUUID();
    await sincronizar({ registrosPeso: [{ ...peso(id), updatedAt: EDICAO_DE_B }] });
    const deC = { ...peso(id), pesoKg: 70, observacao: 'de C', updatedAt: EDICAO_DE_C };

    // Sem depender de tempo: a transação de A só segue depois que C gravou e confirmou, logo após
    // A ler a linha guardada.
    let cGravou = false;
    const transacao = prisma.$transaction.bind(prisma) as (fn: (tx: any) => Promise<unknown>) => Promise<unknown>;
    const espiao = jest.spyOn(prisma, '$transaction').mockImplementationOnce(((fn: (tx: any) => Promise<unknown>) => transacao((tx) => {
      const registroPeso = new Proxy(tx.registroPeso, {
        get: (alvo, nome) => (nome !== 'findMany' ? alvo[nome] : async (args: unknown) => {
          const lidas = await alvo.findMany(args);
          if (!cGravou) {
            cGravou = true;
            await sincronizar({ registrosPeso: [deC] });
          }
          return lidas;
        }),
      });
      return fn(new Proxy(tx, { get: (alvo, nome) => (nome === 'registroPeso' ? registroPeso : alvo[nome]) }));
    })) as never);

    try {
      const { serverChanges } = await sincronizar({ registrosPeso: [{ ...peso(id), pesoKg: 99, updatedAt: EDICAO_DE_A }] });
      expect(cGravou).toBe(true);
      expect(await prisma.registroPeso.findUnique({ where: { id } })).toMatchObject(deC);
      expect(serverChanges.registrosPeso.find((r) => r.id === id)).toEqual(deC);
    } finally {
      espiao.mockRestore();
    }
  });

  it('sessão de treino: o aparelho atrasado recebe a versão vencedora, com a ligação com a ficha', async () => {
    const id = randomUUID();
    const treinoId = randomUUID();
    await sincronizar({ treinos: [treino(treinoId)], sessaoTreinos: [sessao(id, treinoId)] });
    const deB = { ...sessao(id, treinoId), status: 'finalizada' as const, dataHoraFim: EDICAO_DE_B, updatedAt: EDICAO_DE_B };
    const { newCursor } = await sincronizar({ sessaoTreinos: [deB] });
    await prisma.sessaoTreino.update({ where: { id }, data: { serverUpdatedAt: new Date(CRIADA) } });

    const { serverChanges } = await sincronizar({
      sessaoTreinos: [{ ...sessao(id, treinoId), treinoNomeSnapshot: 'Nome de A', updatedAt: EDICAO_DE_A }],
    }, newCursor);

    expect(serverChanges.sessaoTreinos.find((s) => s.id === id)).toEqual(deB);
    expect(await prisma.sessaoTreino.findUnique({ where: { id } })).toMatchObject({ ...deB, userId });
  });

  it('demais tabelas com o mesmo defeito: ficha, exercício próprio, itens da sessão, série e degrau', async () => {
    const [ex, fichaId, te, st, se, sr, sg] = Array.from({ length: 7 }, () => randomUUID());
    const alvos = {
      seriesRecomendadas: 3, execucoesRecomendadas: 10, execucoesMaximas: 12, rirAlvo: 2, cargaPadrao: 40, tempoDescansoSegundos: 90,
      metodo: 'normal' as const, grupoId: null, duracaoRecomendadaSegundos: null, distanciaRecomendadaMetros: null, intensidadeRecomendada: null,
    };
    const linhas = (updatedAt: string, nome: string, numero: number) => ({
      exercises: [{
        id: ex, name: nome, normalizedName: `${nome} ${ex}`, groupMuscle: 'Peito', category: '', equipment: 'Barra', loadUnit: 'kg',
        isCustom: true, mediaOnline: null, mediaLocal: null, musculoAlvo: null, movementPattern: null, stabilizers: null,
        executionType: null, nameVariations: null, primaryEquipment: null, secondaryEquipment: null, catalogVersion: 0,
        trackingType: 'reps_load', ...relogio, updatedAt,
      }],
      treinos: [treino(fichaId)],
      treinoExercicios: [{ id: te, treinoId: fichaId, exercicioId: ex, ordem: numero, ...alvos, updatedAt, deletedAt: null }],
      sessaoTreinos: [sessao(st, fichaId)],
      sessaoExercicios: [{
        id: se, sessaoTreinoId: st, exercicioId: ex, ordem: 1, nomeSnapshot: nome, grupoMuscularSnapshot: 'Peito', categoriaSnapshot: '',
        equipamentoSnapshot: null, musculoAlvoSnapshot: null, nomeOriginalSnapshot: null, movementPatternSnapshot: null, realizado: true,
        substituidoPorExercicioId: null, substituicaoMotivo: null, trackingTypeSnapshot: 'reps_load', ...alvos, ...relogio, updatedAt,
      }],
      seriesRegistradas: [{
        id: sr, sessaoExercicioId: se, tipoSerie: 'normal', ordem: 1, cargaKg: numero, repeticoes: 8, duracaoSegundos: null,
        distanciaMetros: null, intensidade: null, observacao: nome, ...relogio, updatedAt,
      }],
      serieSegmentos: [{ id: sg, serieId: sr, ordem: 2, cargaKg: numero, repeticoes: 6, descansoSegundos: 10, ...relogio, updatedAt }],
    }) as unknown as Partial<SyncRequest['changes']>;

    await sincronizar(linhas(EDICAO_DE_B, 'De B', 20));
    const { serverChanges } = await sincronizar(linhas(EDICAO_DE_A, 'De A', 99));

    const achar = (tabela: keyof SyncChanges, id: string) =>
      (serverChanges[tabela] as unknown as { id: string }[]).find((linha) => linha.id === id);
    expect(achar('exercises', ex)).toMatchObject({ name: 'De B', updatedAt: EDICAO_DE_B });
    expect(achar('treinoExercicios', te)).toMatchObject({ ordem: 20, updatedAt: EDICAO_DE_B });
    expect(achar('sessaoExercicios', se)).toMatchObject({ nomeSnapshot: 'De B', updatedAt: EDICAO_DE_B });
    expect(achar('seriesRegistradas', sr)).toMatchObject({ cargaKg: 20, observacao: 'De B', updatedAt: EDICAO_DE_B });
    expect(achar('serieSegmentos', sg)).toMatchObject({ cargaKg: 20, updatedAt: EDICAO_DE_B });
  });
});
