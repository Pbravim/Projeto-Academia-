/**
 * E2E real contra o Postgres do docker (docker compose up -d postgres + migrate deploy).
 * Cobre o fluxo register → login → sync ponta-a-ponta, exercitando guards JWT, o
 * SyncService e o round-trip dos campos biomecânicos sobre HTTP.
 *
 * Env injetada ANTES de importar o AppModule (o app não usa ConfigModule; a JwtStrategy
 * exige secret >= 32 chars).
 */
import type { SyncRequest, TreinoSyncRow } from '@academia/contracts';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';

import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

// Segredos FIXOS (=, não ||=): o e2e não pode depender do .env da máquina.
// `||=` não substitui valor curto porém truthy, e o resultado passava a
// depender da ordem de carga do dotenv do Prisma (ver LEARNINGS, jest 30).
process.env.JWT_ACCESS_SECRET = 'e2e-access-secret-0123456789-abcdefghij';
process.env.JWT_REFRESH_SECRET = 'e2e-refresh-secret-0123456789-abcdefghij';
process.env.JWT_ACCESS_EXPIRES_IN = '15m';
process.env.JWT_REFRESH_EXPIRES_IN = '30d';
process.env.DATABASE_URL ||= 'postgresql://academia:academia@localhost:5433/academia_db';

const emptyChanges = (): SyncRequest['changes'] => ({
  exercises: [], treinos: [], treinoExercicios: [], sessaoTreinos: [],
  sessaoExercicios: [], seriesRegistradas: [], serieSegmentos: [], registrosPeso: [], userSettings: [],
  exerciseAlternatives: [],
});

describe('API (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const email = `e2e-${Date.now()}@test.local`;
  const password = 'supersecret';
  let accessToken: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    app.setGlobalPrefix('api/v1');
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    const user = await prisma.user.findUnique({ where: { email } });
    if (user) await prisma.user.delete({ where: { id: user.id } }); // cascateia dados do user
    await app.close();
  });

  it('POST /auth/register cria o usuário e retorna tokens', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email, password, name: 'E2E' })
      .expect(201);
    expect(typeof res.body.accessToken).toBe('string');
  });

  it('POST /auth/login autentica e retorna access token', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);
    expect(typeof res.body.accessToken).toBe('string');
    accessToken = res.body.accessToken;
  });

  it('POST /sync sem token retorna 401', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/sync')
      .send({ since: null, changes: emptyChanges() })
      .expect(401);
  });

  it('POST /sync preserva o arquivamento em edição antiga e permite restaurar o próprio treino', async () => {
    const id = `treino-arquivado-${Date.now()}`;
    const base = { id, name: 'Treino A', objetivo: null, createdAt: '2026-01-01T10:00:00.000Z', deletedAt: null };
    const historico = {
      id: `sessao-${id}`, treinoId: id, treinoNomeSnapshot: base.name,
      dataHoraInicio: base.createdAt, dataHoraFim: '2026-01-01T10:30:00.000Z',
      status: 'finalizada' as const, arquivado: false,
      createdAt: base.createdAt, updatedAt: '2026-01-01T10:30:00.000Z', deletedAt: null,
    };
    const sync = async (changes: SyncRequest['changes'], token = accessToken, since: string | null = null) => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/sync')
        .set('Authorization', `Bearer ${token}`)
        .send({ since, changes })
        .expect(201);
      return res.body.serverChanges as SyncRequest['changes'];
    };
    const syncTreino = async (row?: TreinoSyncRow, token = accessToken) => {
      const changes = await sync({ ...emptyChanges(), treinos: row ? [row] : [] }, token);
      return changes.treinos.find((treino) => treino.id === id);
    };

    const antes = await sync({
      ...emptyChanges(),
      treinos: [{ ...base, updatedAt: base.createdAt }],
      sessaoTreinos: [historico],
    });
    expect(antes.treinos.find((treino) => treino.id === id)).toMatchObject({ arquivado: false });
    expect(antes.sessaoTreinos).toContainEqual(expect.objectContaining(historico));

    const editado = { ...base, name: 'Edição antiga', updatedAt: '2026-01-01T12:00:00.000Z' };
    expect(await syncTreino(editado)).toMatchObject({ arquivado: false, name: 'Edição antiga' });
    const pedidoArquivar = {
      ...base, updatedAt: base.createdAt, arquivado: true, arquivamentoVersao: 0,
      arquivamentoOrigem: 'aparelho-a', arquivamentoNumero: 1,
    };
    const arquivo = await sync({
      ...emptyChanges(),
      treinos: [pedidoArquivar],
    });
    expect(arquivo.treinos.find((treino) => treino.id === id)).toMatchObject({
      arquivado: true, arquivamentoVersao: 1, name: 'Edição antiga',
    });
    expect(arquivo.sessaoTreinos).toContainEqual(expect.objectContaining(historico));
    const reeditado = { ...editado, name: 'Nome final', updatedAt: '2026-01-01T13:00:00.000Z' };
    expect(await syncTreino(reeditado)).toMatchObject({ arquivado: true, name: 'Nome final' });
    await prisma.treino.update({ where: { id }, data: { serverUpdatedAt: new Date('2026-01-02T00:00:00.000Z') } });
    const atraso = await sync({
      ...emptyChanges(),
      treinos: [{ ...pedidoArquivar, arquivado: false, arquivamentoOrigem: 'aparelho-b' }],
    }, accessToken, '2026-01-03T00:00:00.000Z');
    expect(atraso.treinos.find((treino) => treino.id === id)).toMatchObject({ arquivado: true, name: 'Nome final' });

    const outroEmail = `outro-${email}`;
    const registro = await request(app.getHttpServer()).post('/api/v1/auth/register')
      .send({ email: outroEmail, password, name: 'E2E outra conta' }).expect(201);
    try {
      expect(await syncTreino({
        ...pedidoArquivar, updatedAt: '2026-01-01T14:00:00.000Z', arquivado: false,
        arquivamentoVersao: 1, arquivamentoNumero: 2,
      }, registro.body.accessToken)).toBeUndefined();
      expect(await syncTreino()).toMatchObject({ arquivado: true });
    } finally {
      await prisma.user.delete({ where: { email: outroEmail } });
    }
    // Mesmo aparelho restaura sem ter recebido a resposta do arquivamento.
    expect(await syncTreino({ ...pedidoArquivar, arquivado: false, arquivamentoNumero: 2 }))
      .toMatchObject({ arquivado: false, arquivamentoVersao: 2, name: 'Nome final' });
    expect(await syncTreino(pedidoArquivar))
      .toMatchObject({ arquivado: false, arquivamentoVersao: 2, name: 'Nome final' });
    expect((await sync(emptyChanges())).sessaoTreinos).toContainEqual(expect.objectContaining(historico));
  });

  it('POST /sync faz round-trip de um exercício custom (prova user.id + campos biomecânicos)', async () => {
    const id = `ex-e2e-${Date.now()}`;
    const now = new Date().toISOString();

    // push
    await request(app.getHttpServer())
      .post('/api/v1/sync')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        since: null,
        changes: {
          ...emptyChanges(),
          exercises: [{
            id, name: 'Supino E2E', normalizedName: 'supino e2e', groupMuscle: 'Peito',
            category: '', equipment: 'Barra', loadUnit: 'kg', isCustom: true,
            mediaOnline: null, mediaLocal: null, musculoAlvo: '["Peitoral maior"]',
            movementPattern: 'Horizontal Push', stabilizers: '["Triceps"]',
            executionType: 'Bilateral', nameVariations: '["Bench Press"]',
            primaryEquipment: 'Barbell', secondaryEquipment: 'Bench',
            catalogVersion: 5, trackingType: 'reps_load',
            createdAt: now, updatedAt: now, deletedAt: null,
          }],
        },
      })
      .expect(201);

    // pull (since=null devolve tudo do usuário)
    const pull = await request(app.getHttpServer())
      .post('/api/v1/sync')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ since: null, changes: emptyChanges() })
      .expect(201);

    const got = pull.body.serverChanges.exercises.find((e: any) => e.id === id);
    expect(got).toBeDefined();
    expect(got).toMatchObject({
      movementPattern: 'Horizontal Push', stabilizers: '["Triceps"]',
      executionType: 'Bilateral', nameVariations: '["Bench Press"]',
      primaryEquipment: 'Barbell', secondaryEquipment: 'Bench',
      catalogVersion: 5, trackingType: 'reps_load',
    });
  });

  it('POST /sync faz round-trip de uma sessao sem treino (treinoId null)', async () => {
    const id = `sessao-livre-e2e-${Date.now()}`;
    const now = new Date().toISOString();

    await request(app.getHttpServer())
      .post('/api/v1/sync')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        since: null,
        changes: {
          ...emptyChanges(),
          sessaoTreinos: [{
            id, treinoId: null, treinoNomeSnapshot: 'Treino livre E2E',
            dataHoraInicio: now, dataHoraFim: null, status: 'em_andamento', arquivado: false,
            createdAt: now, updatedAt: now, deletedAt: null,
          }],
        },
      })
      .expect(201);

    const pull = await request(app.getHttpServer())
      .post('/api/v1/sync')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ since: null, changes: emptyChanges() })
      .expect(201);

    const got = pull.body.serverChanges.sessaoTreinos.find((s: any) => s.id === id);
    expect(got).toBeDefined();
    expect(got.treinoId).toBeNull();
  });
});
