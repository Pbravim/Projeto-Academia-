/**
 * E2E contra Postgres real (issue #268): a troca de exercício numa sessão já sincronizada, e dois
 * aparelhos da mesma conta sincronizando ao mesmo tempo.
 */
import { randomUUID } from 'node:crypto';

import type { SyncChanges, SyncResponse } from '@academia/contracts';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';

import { AppModule } from '../src/app.module';
import { FilaConviteAcompanhamentoWorker } from '../src/convites-acompanhamento/fila-convite-acompanhamento.worker';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildValidationPipe } from '../src/validation';

process.env.JWT_ACCESS_SECRET = 'sync-troca-e2e-' + 'x'.repeat(32);
process.env.DATABASE_URL ||= 'postgresql://academia:academia@localhost:5433/academia_db';

const hora = (h: number) => `2026-01-01T${h}:00:00.000Z`;
const relogio = (h: number) => ({ createdAt: hora(10), updatedAt: hora(h), deletedAt: null });
const vazio = (): SyncChanges => ({
  exercises: [], treinos: [], treinoExercicios: [], sessaoTreinos: [], sessaoExercicios: [],
  seriesRegistradas: [], serieSegmentos: [], registrosPeso: [], userSettings: [], exerciseAlternatives: [],
});
const alvos = {
  seriesRecomendadas: 3, execucoesRecomendadas: 10, execucoesMaximas: 12, rirAlvo: 2, cargaPadrao: 40, tempoDescansoSegundos: 90,
  metodo: 'normal', grupoId: null, duracaoRecomendadaSegundos: null, distanciaRecomendadaMetros: null, intensidadeRecomendada: null,
};
const semana = { seg: null, ter: null, qua: null, qui: null, sex: null, sab: null, dom: null };

/** Uma linha de cada tabela, ligadas entre si. `n` marca a edição e `h` é a hora dela. */
function linhas(id: string, n: number, h: number) {
  const r = relogio(h);
  const ids = { ex: `${id}-ex`, tr: `${id}-tr`, st: `${id}-st`, se: `${id}-se`, sr: `${id}-sr`, pl: `${id}-pl` };
  return {
    exercises: [{
      id: ids.ex, name: `N${n}`, normalizedName: `n${n} ${id}`, groupMuscle: 'Peito', category: '', equipment: 'Barra', loadUnit: 'kg',
      isCustom: true, mediaOnline: null, mediaLocal: null, musculoAlvo: null, movementPattern: null, stabilizers: null,
      executionType: null, nameVariations: null, primaryEquipment: null, secondaryEquipment: null, catalogVersion: 0,
      trackingType: 'reps_load', ...r,
    }],
    treinos: [{ id: ids.tr, name: `N${n}`, objetivo: null, ...r }],
    treinoExercicios: [{ id: `${id}-te`, treinoId: ids.tr, exercicioId: ids.ex, ordem: n, ...alvos, updatedAt: r.updatedAt, deletedAt: null }],
    sessaoTreinos: [{
      id: ids.st, treinoId: ids.tr, treinoNomeSnapshot: `N${n}`, dataHoraInicio: hora(10), dataHoraFim: null, status: 'em_andamento', arquivado: false, ...r,
    }],
    sessaoExercicios: [{
      id: ids.se, sessaoTreinoId: ids.st, exercicioId: ids.ex, ordem: 1, nomeSnapshot: `N${n}`, grupoMuscularSnapshot: 'Peito', categoriaSnapshot: 'Força',
      equipamentoSnapshot: 'Barra', musculoAlvoSnapshot: '["peitoral"]', nomeOriginalSnapshot: null, movementPatternSnapshot: 'push', realizado: true,
      substituidoPorExercicioId: null, substituicaoMotivo: null, trackingTypeSnapshot: 'reps_load', ...alvos, ...r,
    }],
    seriesRegistradas: [{
      id: ids.sr, sessaoExercicioId: ids.se, tipoSerie: 'valida', ordem: 1, cargaKg: n, repeticoes: 8, duracaoSegundos: null, distanciaMetros: null,
      intensidade: null, observacao: null, ...r,
    }],
    serieSegmentos: [{ id: `${id}-sg`, serieId: ids.sr, ordem: 2, cargaKg: n, repeticoes: 6, descansoSegundos: 10, ...r }],
    registrosPeso: [{ id: `${id}-rp`, pesoKg: 70 + n, dataRegistro: hora(10), observacao: null, ...r }],
    userSettings: [{ key: `${id}-us`, value: `N${n}`, updatedAt: r.updatedAt, deletedAt: null }],
    exerciseAlternatives: [{ exercicioId: ids.ex, alternativaId: `${id}-alt`, updatedAt: r.updatedAt, deletedAt: null }],
    planos: [{ id: ids.pl, nome: `N${n}`, dataInicio: null, ativo: true, ...r }],
    planoBlocos: [{
      id: `${id}-pb`, planoId: ids.pl, ordem: 1, nome: `N${n}`, objetivo: 'livre', semanas: null, regra: 'livre', regraParams: null, semana,
      updatedAt: r.updatedAt, deletedAt: null,
    }],
    medidasCorporais: [{ id: `${id}-mc`, dataRegistro: hora(10), valores: { 'circ.cintura': 80 + n }, observacao: null, ...r }],
  };
}
type Linhas = ReturnType<typeof linhas>;
type Tabela = keyof Linhas;

const MODELOS: Record<Tabela, string> = {
  exercises: 'exercise', treinos: 'treino', treinoExercicios: 'treinoExercicio', sessaoTreinos: 'sessaoTreino', sessaoExercicios: 'sessaoExercicio',
  seriesRegistradas: 'serieRegistrada', serieSegmentos: 'serieSegmento', registrosPeso: 'registroPeso', userSettings: 'userSetting',
  exerciseAlternatives: 'exerciseAlternative', planos: 'plano', planoBlocos: 'planoBloco', medidasCorporais: 'medidaCorporal',
};
const TABELAS = Object.keys(MODELOS) as Tabela[];

describe('Sync: troca de exercício e aparelhos simultâneos (PostgreSQL)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let userId: string;
  let token: string;

  const sincronizar = async (changes: object) => {
    const res = await request(app.getHttpServer()).post('/api/v1/sync').auth(token, { type: 'bearer' })
      .send({ since: null, changes: { ...vazio(), ...changes } });
    expect({ status: res.status, erro: res.status === 201 ? null : res.body }).toEqual({ status: 201, erro: null });
    return (res.body as SyncResponse).serverChanges;
  };
  const so = (tabela: Tabela, ...versoes: Linhas[]) => ({ [tabela]: versoes.flatMap((versao) => versao[tabela] as object[]) });
  /** A linha desta tabela como o servidor a devolve, só com os campos enviados. */
  const guardada = async (tabela: Tabela, enviada: Linhas) => {
    const alvo = enviada[tabela][0] as Record<string, unknown>;
    const chave = 'id' in alvo ? 'id' : 'key' in alvo ? 'key' : 'exercicioId';
    const recebidas = (await sincronizar({}))[tabela] as unknown as Record<string, unknown>[];
    return recebidas.find((linha) => linha[chave] === alvo[chave]);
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
      email: `sync-troca-${randomUUID()}@example.test`, name: 'Sync', password: randomUUID(), emailVerifiedAt: new Date(),
    } });
    userId = conta.id;
    token = app.get(JwtService).sign({ sub: conta.id, email: conta.email }, { secret: process.env.JWT_ACCESS_SECRET });
  });

  afterAll(async () => {
    if (userId) await prisma?.user.delete({ where: { id: userId } }); // cascateia os dados da conta
    await app?.close();
  });

  it('trocar o exercício de uma sessão já sincronizada leva o exercício novo inteiro, e as séries ficam com ele', async () => {
    const id = randomUUID();
    const antes = linhas(id, 1, 10);
    await sincronizar(antes);
    const novo = { ...linhas(`${id}-novo`, 2, 11).exercises[0], name: 'Remada' };
    const item = {
      ...antes.sessaoExercicios[0], exercicioId: novo.id, ordem: 4, nomeSnapshot: 'Remada', nomeOriginalSnapshot: 'N1', grupoMuscularSnapshot: 'Costas',
      categoriaSnapshot: 'Máquina', equipamentoSnapshot: 'Cabo', musculoAlvoSnapshot: '["dorsal"]', movementPatternSnapshot: 'pull',
      substituidoPorExercicioId: antes.exercises[0].id, substituicaoMotivo: 'equipamento_ocupado', updatedAt: hora(11),
    };
    const serie = { ...antes.seriesRegistradas[0], id: `${id}-sr2`, cargaKg: 55, updatedAt: hora(11) };
    const recebido = await sincronizar({
      exercises: [novo], sessaoExercicios: [item],
      seriesRegistradas: [{ ...antes.seriesRegistradas[0], updatedAt: hora(11), deletedAt: hora(11) }, serie],
    });

    const { createdAt: _c, ...gravado } = item;
    expect(recebido.sessaoExercicios.find((linha) => linha.id === item.id)).toMatchObject(gravado);
    expect(await prisma.sessaoExercicio.findUnique({ where: { id: item.id } })).toMatchObject(gravado);
    const doNovo = await prisma.serieRegistrada.findMany({
      where: { deletedAt: null, sessaoExercicio: { exercicioId: novo.id, sessaoTreino: { userId } } }, select: { id: true },
    });
    expect(doNovo).toEqual([{ id: serie.id }]);
  });

  // A lê a linha guardada; C, com a edição mais nova, sincroniza antes de A gravar.
  describe.each([['vence a guardada', 12], ['perde para a guardada', 10]])('a edição atrasada %s e uma mais nova chega no meio', (_nome, horaDeA) => {
    it.each(TABELAS)('%s: fica a mais nova', async (tabela) => {
      const id = randomUUID();
      await sincronizar(linhas(id, 1, 11));
      const deC = linhas(id, 3, 13);

      let c: Promise<unknown> | undefined;
      const transacao = prisma.$transaction.bind(prisma) as (fn: (tx: any) => Promise<unknown>) => Promise<unknown>;
      const espiao = jest.spyOn(prisma, '$transaction').mockImplementationOnce(((fn: (tx: any) => Promise<unknown>) => transacao((tx) => {
        const modelo = new Proxy(tx[MODELOS[tabela]], {
          get: (alvo, nome) => (nome !== 'findMany' ? alvo[nome] : async (args: { select?: { updatedAt?: boolean } }) => {
            const lidas = await alvo.findMany(args);
            // Só a leitura do relógio, a que decide quem vence; a de posse vem antes.
            if (!c && (!args.select || args.select.updatedAt)) {
              c = sincronizar(so(tabela, deC));
              // C termina, ou espera A: nos dois casos A segue.
              await Promise.race([c, new Promise((seguir) => setTimeout(seguir, 400))]);
            }
            return lidas;
          }),
        });
        return fn(new Proxy(tx, { get: (alvo, nome) => (nome === MODELOS[tabela] ? modelo : alvo[nome]) }));
      })) as never);
      try {
        await sincronizar(so(tabela, linhas(id, 2, horaDeA)));
        expect(c).toBeDefined();
        await c;
      } finally {
        espiao.mockRestore();
      }
      const { createdAt: _c, ...esperada } = deC[tabela][0] as Record<string, unknown>;
      expect(await guardada(tabela, deC)).toMatchObject(esperada);
    });
  });

  it.each(TABELAS)('%s: a mesma linha duas vezes no lote fica com a edição mais nova', async (tabela) => {
    const id = randomUUID();
    await sincronizar(linhas(id, 1, 11));
    const nova = linhas(id, 3, 13);
    await sincronizar(so(tabela, nova, linhas(id, 2, 12)));
    const { createdAt: _c, ...esperada } = nova[tabela][0] as Record<string, unknown>;
    expect(await guardada(tabela, nova)).toMatchObject(esperada);
  });
});
