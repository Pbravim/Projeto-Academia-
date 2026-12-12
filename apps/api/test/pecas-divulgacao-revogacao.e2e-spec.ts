import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';

import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildValidationPipe } from '../src/validation';

const prefixo = `revogacao-${randomUUID()}`;
process.env.JWT_ACCESS_SECRET = `pecas-revogacao-e2e-${'x'.repeat(32)}`;
process.env.DATABASE_URL ||= 'postgresql://academia:academia@localhost:5433/academia_db';

interface Conta { id: string; token: string }

describe('revogação da peça de divulgação pelo aluno (#102, PostgreSQL)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let outroPersonal: Conta;
  let outroAluno: Conta;

  const obter = (conta: Conta, path: string) => request(app.getHttpServer()).get(`/api/v1${path}`).auth(conta.token, { type: 'bearer' });
  const postar = (conta: Conta, path: string, body: object) => request(app.getHttpServer()).post(`/api/v1${path}`).auth(conta.token, { type: 'bearer' }).send(body);

  async function criarConta(nome: string, profissional = false): Promise<Conta> {
    const user = await prisma.user.create({ data: {
      email: `${prefixo}-${randomUUID()}@example.test`, password: randomUUID(), name: nome,
      cadastroProfissional: profissional ? { create: {
        nome: `${nome} CREF`, estado: 'APROVADO', numeroRegistro: '123G', conselhoRegional: 'CREF',
        aprovadoEm: new Date(), revisadoEm: new Date(), revisorId: 'revisor-falso', validadeCip: new Date('2099-12-31'),
      } } : undefined,
      liberacoesPilotoProfissional: profissional ? { create: { concedidoEm: new Date(), concedidoPor: 'operador-falso' } } : undefined,
    } });
    return { id: user.id, token: app.get(JwtService).sign({ sub: user.id, email: user.email }, { secret: process.env.JWT_ACCESS_SECRET }) };
  }

  async function vinculoComCargas(dono: Conta, aluna: Conta, exercicioId: string, cargas: [string, number][]) {
    const vinculo = await prisma.vinculoAcompanhamento.create({ data: { personalId: dono.id, alunoId: aluna.id, iniciadoEm: new Date() } });
    const ficha = await prisma.prescricao.create({ data: {
      id: randomUUID(), vinculoId: vinculo.id, nomeAutor: 'Autor falso',
      versoes: { create: { numero: 1, nome: 'Ficha privada', exercicios: { create: {
        exercicioId, ordem: 0, nome: 'Levantamento seguro', tipo: 'musculação', proprio: false,
      } } } },
    } });
    for (const [dia, cargaKg] of cargas) {
      const sessao = await prisma.sessaoPrescrita.create({ data: {
        id: randomUUID(), prescricaoId: ficha.id, versao: 1, iniciadaEm: new Date(`${dia}T10:00:00Z`), concluidaEm: new Date(`${dia}T11:00:00Z`),
      } });
      await prisma.registroSessaoPrescrita.create({ data: { sessaoId: sessao.id, exercicioId, ordem: 0, cargaKg } });
    }
    return vinculo.id;
  }

  const avisosRevogacao = (destinatarioId: string, eventoId?: string) => prisma.avisoConta.count({
    where: { destinatarioId, evento: 'peca-divulgacao-revogada', ...(eventoId ? { eventoId } : {}) },
  });

  async function registrosDoVinculo(vinculo: string) {
    const fichas = await prisma.prescricao.findMany({ where: { vinculoId: vinculo }, select: { id: true } });
    return prisma.registroSessaoPrescrita.count({ where: { sessao: { prescricaoId: { in: fichas.map(({ id }) => id) } } } });
  }

  async function pecaAceita(dono: Conta, aluna: Conta, vinculo: string, exercicioId: string, canais: string[]) {
    const peca = await postar(dono, '/pecas-divulgacao', { vinculoId: vinculo, exercicioId, inicio: '2026-06-01', fim: '2026-06-30', canais }).expect(200);
    await postar(aluna, `/pecas-divulgacao/${peca.body.id}/aceites`, { canais }).expect(200);
    return peca.body.id as string;
  }

  // Consultas de outras conexões paradas num lock de linha de pecas_divulgacao, esperando até `total` ou o prazo.
  async function consultasBloqueadas(total: number, prazoMs = 5_000) {
    const limite = Date.now() + prazoMs;
    for (;;) {
      const linhas = await prisma.$queryRaw<{ query: string }[]>`
        SELECT query FROM pg_stat_activity
        WHERE datname = current_database() AND pid <> pg_backend_pid()
          AND wait_event_type = 'Lock' AND query ILIKE '%pecas_divulgacao%'`;
      if (linhas.length >= total || Date.now() > limite) return linhas.map(({ query }) => query);
      await new Promise((resolver) => setTimeout(resolver, 25));
    }
  }

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(buildValidationPipe());
    app.setGlobalPrefix('api/v1');
    await app.init();
    prisma = app.get(PrismaService);
    outroPersonal = await criarConta('Outro Personal', true);
    outroAluno = await criarConta('Outro Aluno');
  });

  afterAll(async () => {
    await prisma?.user.deleteMany({ where: { email: { startsWith: prefixo } } });
    await app?.close();
  });

  it('revoga com vínculo ativo e encerrado, recusa personal e terceiro, avisa uma vez e preserva a outra peça e o treino', async () => {
    const dono = await criarConta('Personal Revogacao', true);
    const aluna = await criarConta('Aluna Revogacao');
    const vinculo = await vinculoComCargas(dono, aluna, 'exercicio-revogacao', [['2026-06-02', 40], ['2026-06-09', 45]]);
    const primeira = await pecaAceita(dono, aluna, vinculo, 'exercicio-revogacao', ['Instagram', 'Site']);
    const segunda = await pecaAceita(dono, aluna, vinculo, 'exercicio-revogacao', ['Instagram']);
    const treinoAntes = await registrosDoVinculo(vinculo);
    expect(treinoAntes).toBe(2);
    const canaisAntes = await prisma.canalPecaDivulgacao.findMany({ where: { pecaId: primeira }, orderBy: { chave: 'asc' } });

    await postar(dono, `/pecas-divulgacao/${primeira}/revogacao`, {}).expect(404);
    await postar(outroAluno, `/pecas-divulgacao/${primeira}/revogacao`, {}).expect(404);
    await postar(outroPersonal, `/pecas-divulgacao/${primeira}/revogacao`, {}).expect(404);
    await request(app.getHttpServer()).post(`/api/v1/pecas-divulgacao/${primeira}/revogacao`).expect(401);
    await postar(aluna, '/pecas-divulgacao/nao-uuid/revogacao', {}).expect(400);
    await postar(aluna, `/pecas-divulgacao/${randomUUID()}/revogacao`, {}).expect(404);
    expect(await prisma.pecaDivulgacao.findUniqueOrThrow({ where: { id: primeira } })).toMatchObject({ revogadaEm: null, revogadaPorId: null });
    expect(await avisosRevogacao(dono.id)).toBe(0);

    const revogada = await postar(aluna, `/pecas-divulgacao/${primeira}/revogacao`, {}).expect(200).expect('Cache-Control', 'private, no-store');
    expect(revogada.body).toMatchObject({ id: primeira, revogadaEm: expect.any(String) });
    const replay = await postar(aluna, `/pecas-divulgacao/${primeira}/revogacao`, {}).expect(200);
    expect(replay.body.revogadaEm).toBe(revogada.body.revogadaEm);
    expect(await prisma.pecaDivulgacao.findUniqueOrThrow({ where: { id: primeira } })).toMatchObject({ revogadaPorId: aluna.id });
    expect(await avisosRevogacao(dono.id, primeira)).toBe(1);
    expect(await avisosRevogacao(aluna.id)).toBe(0);

    // ID copiado depois da revogação: nenhum dos dois canais aceitos entrega bytes, nem reabre aceite ou proposta.
    for (const canal of ['Instagram', 'Site']) await obter(dono, `/pecas-divulgacao/${primeira}/arquivo?canal=${canal}`).expect(404);
    await postar(aluna, `/pecas-divulgacao/${primeira}/aceites`, { canais: ['Site'] }).expect(404);
    await postar(dono, `/pecas-divulgacao/${primeira}/canais`, { canais: ['Blog'] }).expect(404);
    await obter(dono, `/pecas-divulgacao/${segunda}/arquivo?canal=Instagram`).expect(200);
    expect(await prisma.canalPecaDivulgacao.findMany({ where: { pecaId: primeira }, orderBy: { chave: 'asc' } })).toEqual(canaisAntes);

    const avisosDono = await obter(dono, '/convites-acompanhamento/avisos').expect(200).expect('Cache-Control', 'no-store');
    expect(avisosDono.body).toEqual([{ id: expect.any(String), evento: 'peca-divulgacao-revogada', eventoId: primeira, criadoEm: expect.any(String) }]);
    expect(avisosDono.text).not.toMatch(/Aluna Revogacao|@example\.test|exercicio-revogacao/);
    await obter(aluna, '/convites-acompanhamento/avisos').expect(200, []);
    await obter(outroPersonal, '/convites-acompanhamento/avisos').expect(200).expect(({ body }) => {
      expect(body).not.toContainEqual(expect.objectContaining({ eventoId: primeira }));
    });
    const listaAluna = await obter(aluna, '/pecas-divulgacao/aluno').expect(200);
    expect(listaAluna.body).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: primeira, revogadaEm: revogada.body.revogadaEm }), expect.objectContaining({ id: segunda, revogadaEm: null }),
    ]));

    await prisma.vinculoAcompanhamento.update({ where: { id: vinculo }, data: { encerradoEm: new Date(), encerradoPorId: dono.id } });
    await obter(dono, `/pecas-divulgacao/${segunda}/arquivo?canal=Instagram`).expect(200);
    await postar(dono, `/pecas-divulgacao/${segunda}/revogacao`, {}).expect(404);
    await postar(aluna, `/pecas-divulgacao/${segunda}/revogacao`, {}).expect(200).expect(({ body }) => expect(body.revogadaEm).toEqual(expect.any(String)));
    await obter(dono, `/pecas-divulgacao/${segunda}/arquivo?canal=Instagram`).expect(404);
    expect(await avisosRevogacao(dono.id)).toBe(2);
    expect(await registrosDoVinculo(vinculo)).toBe(treinoAntes);
    expect(await prisma.vinculoAcompanhamento.findUniqueOrThrow({ where: { id: vinculo } })).toMatchObject({ encerradoPorId: dono.id });
  });

  it('documenta a rota de revogação com resposta completa e erros', () => {
    const { paths } = SwaggerModule.createDocument(app, new DocumentBuilder().addBearerAuth().build());
    const rota = paths['/api/v1/pecas-divulgacao/{id}/revogacao']?.post;
    expect(rota?.security).toEqual([{ bearer: [] }]);
    expect(rota?.responses?.['200']).toMatchObject({ content: { 'application/json': { schema: { $ref: '#/components/schemas/PecaDivulgacaoDto' } } } });
    for (const status of ['400', '401', '404']) expect(rota?.responses?.[status]).toBeDefined();
  });

  it('revogações concorrentes com download e aceite gravam um único instante, um único aviso e um aceite coerente com a ordem', async () => {
    const dono = await criarConta('Personal Concorrencia', true);
    const aluna = await criarConta('Aluna Concorrencia');
    const vinculo = await vinculoComCargas(dono, aluna, 'exercicio-corrida', [['2026-06-03', 50]]);
    const idPeca = await pecaAceita(dono, aluna, vinculo, 'exercicio-corrida', ['Instagram']);
    await postar(dono, `/pecas-divulgacao/${idPeca}/canais`, { canais: ['Site'] }).expect(200);

    const respostas = await Promise.all([
      ...[0, 1, 2].map(() => postar(aluna, `/pecas-divulgacao/${idPeca}/revogacao`, {})),
      ...[0, 1].map(() => obter(dono, `/pecas-divulgacao/${idPeca}/arquivo?canal=Instagram`)),
      postar(aluna, `/pecas-divulgacao/${idPeca}/aceites`, { canais: ['Site'] }),
    ]);
    const [revogacoes, downloads, [aceite]] = [respostas.slice(0, 3), respostas.slice(3, 5), respostas.slice(5)];
    const { revogadaEm } = await prisma.pecaDivulgacao.findUniqueOrThrow({ where: { id: idPeca } });
    expect(revogacoes.map(({ status, body }) => [status, body.revogadaEm])).toEqual(Array(3).fill([200, revogadaEm!.toISOString()]));
    for (const { status } of downloads) expect([200, 404]).toContain(status);
    expect(await avisosRevogacao(dono.id, idPeca)).toBe(1);

    // O aceite só pode ter sido gravado se serializou antes da revogação; recusado, o canal continua pendente.
    expect([200, 404]).toContain(aceite.status);
    const site = await prisma.canalPecaDivulgacao.findFirstOrThrow({ where: { pecaId: idPeca, chave: 'site' } });
    expect(site.aceitoEm !== null).toBe(aceite.status === 200);
    expect((site.aceitoEm ?? revogadaEm!).getTime()).toBeLessThanOrEqual(revogadaEm!.getTime());
    await obter(dono, `/pecas-divulgacao/${idPeca}/arquivo?canal=Instagram`).expect(404);
    await obter(dono, `/pecas-divulgacao/${idPeca}/arquivo?canal=Site`).expect(404);
  });

  it('download e aceite parados no lock da revogação em curso releem a peça e respondem 404 após o commit', async () => {
    const dono = await criarConta('Personal Lock', true);
    const aluna = await criarConta('Aluna Lock');
    const vinculo = await vinculoComCargas(dono, aluna, 'exercicio-lock', [['2026-06-04', 60]]);
    const idPeca = await pecaAceita(dono, aluna, vinculo, 'exercicio-lock', ['Instagram']);
    await postar(dono, `/pecas-divulgacao/${idPeca}/canais`, { canais: ['Site'] }).expect(200);
    let download!: Promise<request.Response>;
    let aceite!: Promise<request.Response>;
    let bloqueadas: string[] = [];

    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM pecas_divulgacao WHERE id = ${idPeca} FOR UPDATE`;
      await tx.$executeRaw`UPDATE pecas_divulgacao SET revogada_em = clock_timestamp(), revogada_por_id = ${aluna.id} WHERE id = ${idPeca}`;
      download = obter(dono, `/pecas-divulgacao/${idPeca}/arquivo?canal=Instagram`).then((resposta) => resposta);
      aceite = postar(aluna, `/pecas-divulgacao/${idPeca}/aceites`, { canais: ['Site'] }).then((resposta) => resposta);
      // Só libera a revogação quando o banco mostra os dois pedidos esperando o lock desta linha.
      bloqueadas = await consultasBloqueadas(2);
    }, { timeout: 15_000 });

    expect(bloqueadas).toHaveLength(2);
    expect(bloqueadas).toEqual(expect.arrayContaining([expect.stringMatching(/FOR SHARE/), expect.stringMatching(/FOR UPDATE/)]));
    expect((await download).status).toBe(404);
    expect((await aceite).status).toBe(404);
    expect(await prisma.canalPecaDivulgacao.findFirstOrThrow({ where: { pecaId: idPeca, chave: 'site' } })).toMatchObject({ aceitoEm: null });
  });
});
