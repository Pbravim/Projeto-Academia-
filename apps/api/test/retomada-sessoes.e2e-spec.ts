import { createHash, randomBytes, randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';

import { AppModule } from '../src/app.module';
import { FilaConviteAcompanhamentoService } from '../src/convites-acompanhamento/fila-convite-acompanhamento.service';
import { FilaConviteAcompanhamentoWorker } from '../src/convites-acompanhamento/fila-convite-acompanhamento.worker';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildValidationPipe } from '../src/validation';

process.env.JWT_ACCESS_SECRET = 'retomada-e2e-' + 'x'.repeat(32);
process.env.DATABASE_URL ||= 'postgresql://postgres@127.0.0.1:55496/academia_096';

const convites = '/api/v1/convites-acompanhamento';
const vinculos = '/api/v1/vinculos-acompanhamento';
const prefixo = `retomada-${randomUUID()}`;
const dia = 86_400_000;
interface Conta { id: string; email: string; token: string }

describe('Retomada com sessões anteriores (PostgreSQL descartável)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let fila: FilaConviteAcompanhamentoService;

  const http = () => request(app.getHttpServer());
  const consultar = (aluno: Conta, token: string) =>
    http().post(`${convites}/consultar`).auth(aluno.token, { type: 'bearer' }).send({ token }).expect(200);
  const aceitar = (aluno: Conta, body: object) =>
    http().post(`${convites}/aceitar`).auth(aluno.token, { type: 'bearer' }).send(body);
  const listar = (personal: Conta, vinculoId: string, cursor?: string) => http()
    .get(`${vinculos}/personal/${vinculoId}/compartilhamentos/sessoes${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`)
    .auth(personal.token, { type: 'bearer' });
  const retorno = (aluno: Conta, vinculoId: string, metodo: 'get' | 'delete') =>
    http()[metodo](`${vinculos}/aluno/${vinculoId}/compartilhamentos/retorno`).auth(aluno.token, { type: 'bearer' });
  const ids = (body: { sessoes: { id: string }[] }) => body.sessoes.map(({ id }) => id).sort();

  async function criarConta(nome: string, profissional = false): Promise<Conta> {
    const conta = await prisma.user.create({ data: {
      email: `${prefixo}-${randomUUID()}@example.test`, name: nome, password: randomUUID(), emailVerifiedAt: new Date(),
      cadastroProfissional: profissional ? { create: {
        nome, estado: 'APROVADO', numeroRegistro: '1234', conselhoRegional: 'CREF', aprovadoEm: new Date(),
        revisadoEm: new Date(), revisorId: 'fixture', validadeCip: new Date('2099-12-31'),
      } } : undefined,
      liberacoesPilotoProfissional: profissional ? { create: { concedidoPor: 'fixture', concedidoEm: new Date() } } : undefined,
    } });
    const token = app.get(JwtService).sign({ sub: conta.id, email: conta.email }, { secret: process.env.JWT_ACCESS_SECRET });
    return { id: conta.id, email: conta.email, token };
  }

  async function vinculoEncerrado(personal: Conta, aluno: Conta) {
    return (await prisma.vinculoAcompanhamento.create({ data: {
      personalId: personal.id, alunoId: aluno.id, iniciadoEm: new Date(Date.now() - 30 * dia), encerradoEm: new Date(Date.now() - dia),
    } })).id;
  }

  async function sessao(vinculoId: string, concluidaEm: string | null) {
    const prescricaoId = randomUUID();
    await prisma.prescricao.create({ data: { id: prescricaoId, vinculoId, nomeAutor: 'Autor' } });
    await prisma.versaoPrescricao.create({ data: {
      prescricaoId, numero: 1, nome: 'Ficha',
      exercicios: { create: [{ exercicioId: 'agachamento', ordem: 0, nome: 'Agachamento', tipo: 'reps_load' }] },
    } });
    return (await prisma.sessaoPrescrita.create({ data: {
      id: randomUUID(), prescricaoId, versao: 1, iniciadaEm: new Date('2026-01-01T09:00:00Z'),
      concluidaEm: concluidaEm ? new Date(concluidaEm) : null,
    } })).id;
  }

  async function convite(personal: Conta, aluno: Conta) {
    const token = randomBytes(32).toString('hex');
    await prisma.conviteAcompanhamento.create({ data: {
      personalId: personal.id, email: aluno.email, tokenHash: createHash('sha256').update(token).digest('hex'),
      criadoEm: new Date(), expiraEm: new Date(Date.now() + 3 * dia),
    } });
    return token;
  }

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(FilaConviteAcompanhamentoWorker).useValue({})
      .compile();
    app = modulo.createNestApplication();
    app.useGlobalPipes(buildValidationPipe());
    app.setGlobalPrefix('api/v1');
    await app.init();
    prisma = app.get(PrismaService);
    fila = app.get(FilaConviteAcompanhamentoService);
  });

  afterAll(async () => {
    await prisma?.user.deleteMany({ where: { email: { startsWith: prefixo } } });
    await app?.close();
  });

  it('pré-seleciona só sessões das fichas do mesmo personal e concede ao vínculo novo, revogável e sem outras autorizações', async () => {
    const personal = await criarConta('Personal', true);
    const outroPersonal = await criarConta('Outro personal', true);
    const aluna = await criarConta('Aluna');
    const segundoAluno = await criarConta('Segundo aluno');

    const anterior = await vinculoEncerrado(personal, aluna);
    const propria = await sessao(anterior, '2026-01-10T10:00:00Z');
    await sessao(anterior, null);
    const deOutroPersonal = await sessao(await vinculoEncerrado(outroPersonal, aluna), '2026-01-11T10:00:00Z');
    const deOutroAluno = await sessao(await vinculoEncerrado(personal, segundoAluno), '2026-01-12T10:00:00Z');
    // Autorizações e dados do vínculo anterior que não podem ser restaurados.
    await prisma.compartilhamentoSessoes.create({ data: {
      vinculoId: anterior, inicio: new Date('2026-01-01'), fim: new Date('2026-12-31'), fuso: 'UTC',
      inicioUtc: new Date('2026-01-01T00:00:00Z'), fimUtc: new Date('2027-01-01T00:00:00Z'),
    } });
    await prisma.avaliacao.create({ data: {
      id: randomUUID(), vinculoId: anterior, data: new Date('2026-01-05'), publicadaEm: new Date(),
      fotos: { create: [{ tipo: 'image/png', tamanho: 1, hash: 'h'.repeat(64), partes: { create: [{ ordem: 0, conteudo: Buffer.from([1]) }] } }] },
    } });
    await prisma.conversaAcompanhamento.create({ data: { vinculoId: anterior, alunoId: aluna.id, iniciadoEm: new Date() } });

    const token = await convite(personal, aluna);
    const { body: previa } = await consultar(aluna, token);
    expect(previa).toMatchObject({
      estado: 'disponivel',
      retorno: { quantidade: 1, primeiraConcluidaEm: '2026-01-10T10:00:00.000Z', ultimaConcluidaEm: '2026-01-10T10:00:00.000Z' },
    });
    expect(JSON.stringify(previa)).not.toContain(propria);

    // Impressão de outro aluno ou convite não vale para este aceite.
    await aceitar(aluna, { token, compartilharSessoesAnteriores: true }).expect(400);
    await aceitar(aluna, { token, compartilharSessoesAnteriores: true, impressaoSessoesAnteriores: 'f'.repeat(64) })
      .expect(200, { estado: 'retorno-alterado' });
    const { body: aceito } = await aceitar(aluna, {
      token, compartilharSessoesAnteriores: true, impressaoSessoesAnteriores: previa.retorno.impressao,
    }).expect(200);
    expect(aceito.estado).toBe('aceito');
    const novo = aceito.vinculoId as string;
    expect(novo).not.toBe(anterior);

    const { body: pagina } = await listar(personal, novo).expect(200);
    expect(pagina).toMatchObject({ autorizado: true, periodo: null, retorno: { quantidade: 1, revogadoEm: null } });
    expect(ids(pagina)).toEqual([propria]);
    expect(ids(pagina)).not.toEqual(expect.arrayContaining([deOutroPersonal]));
    expect(ids(pagina)).not.toEqual(expect.arrayContaining([deOutroAluno]));
    expect(await prisma.compartilhamentoSessoes.findUnique({ where: { vinculoId: novo } })).toBeNull();
    expect(await prisma.avaliacao.count({ where: { vinculoId: novo } })).toBe(0);
    expect(await prisma.conversaAcompanhamento.findUniqueOrThrow({ where: { vinculoId: anterior } }))
      .toMatchObject({ vinculoAtualId: null });
    expect(JSON.stringify(pagina)).not.toMatch(/foto|avaliac|mensage/i);
    // O aceite repetido do mesmo convite não cria nem troca concessão.
    await aceitar(aluna, { token, compartilharSessoesAnteriores: true, impressaoSessoesAnteriores: previa.retorno.impressao })
      .expect(200, { estado: 'aceito', vinculoId: novo });
    expect(await prisma.retornoSessoes.count({ where: { vinculo: { alunoId: aluna.id } } })).toBe(1);

    // IDs cruzados: outro personal, outro aluno e o próprio personal no papel de aluno.
    await listar(outroPersonal, novo).expect(404);
    await retorno(segundoAluno, novo, 'get').expect(404);
    await retorno(segundoAluno, novo, 'delete').expect(404);
    await retorno(personal, novo, 'delete').expect(404);
    await retorno(aluna, anterior, 'get').expect(404);

    await retorno(aluna, novo, 'get').expect(200).expect(({ body }) => expect(body).toMatchObject({ quantidade: 1, revogadoEm: null }));
    const { body: revogado } = await retorno(aluna, novo, 'delete').expect(200);
    expect(revogado.revogadoEm).toEqual(expect.any(String));
    await retorno(aluna, novo, 'delete').expect(200, revogado);
    await listar(personal, novo).expect(200).expect(({ body }) => expect(body).toMatchObject({
      autorizado: false, sessoes: [], retorno: { revogadoEm: revogado.revogadoEm },
    }));

    // Segundo aluno do mesmo personal: prévia própria; cliente antigo (só a credencial) não compartilha.
    const tokenSegundo = await convite(personal, segundoAluno);
    const { body: previaSegundo } = await consultar(segundoAluno, tokenSegundo);
    expect(previaSegundo.retorno).toMatchObject({ quantidade: 1 });
    expect(previaSegundo.retorno.impressao).not.toBe(previa.retorno.impressao);
    const { body: aceitoSegundo } = await aceitar(segundoAluno, { token: tokenSegundo }).expect(200);
    expect(await prisma.retornoSessoes.findUnique({ where: { vinculoId: aceitoSegundo.vinculoId } })).toBeNull();
    await listar(personal, aceitoSegundo.vinculoId).expect(200).expect(({ body }) => expect(body).toMatchObject({ autorizado: false, sessoes: [] }));
  });

  it('exige nova prévia quando uma conclusão retroativa entra no histórico e respeita a desmarcação e o par ativo', async () => {
    const personal = await criarConta('Personal', true);
    const aluno = await criarConta('Aluno');
    const anterior = await vinculoEncerrado(personal, aluno);
    await sessao(anterior, '2026-02-01T10:00:00Z');
    const token = await convite(personal, aluno);
    const { body: previa } = await consultar(aluno, token);
    expect(previa.retorno.quantidade).toBe(1);

    const tardia = await sessao(anterior, '2025-12-01T10:00:00Z');
    await aceitar(aluno, { token, compartilharSessoesAnteriores: true, impressaoSessoesAnteriores: previa.retorno.impressao })
      .expect(200, { estado: 'retorno-alterado' });
    expect(await prisma.vinculoAcompanhamento.count({ where: { personalId: personal.id, alunoId: aluno.id, encerradoEm: null } })).toBe(0);
    const { body: nova } = await consultar(aluno, token);
    expect(nova.retorno).toMatchObject({ quantidade: 2, primeiraConcluidaEm: '2025-12-01T10:00:00.000Z' });

    // Desmarcada: aceita sem concessão.
    const { body: aceito } = await aceitar(aluno, {
      token, compartilharSessoesAnteriores: false, impressaoSessoesAnteriores: nova.retorno.impressao,
    }).expect(200);
    expect(aceito.estado).toBe('aceito');
    expect(await prisma.retornoSessoes.findUnique({ where: { vinculoId: aceito.vinculoId } })).toBeNull();

    // Par já ativo: sem prévia e sem concessão em outro convite.
    const outro = await convite(personal, aluno);
    const { body: previaAtivo } = await consultar(aluno, outro);
    expect(previaAtivo.estado).toBe('disponivel');
    expect(previaAtivo).not.toHaveProperty('retorno');
    await aceitar(aluno, { token: outro, compartilharSessoesAnteriores: true, impressaoSessoesAnteriores: nova.retorno.impressao })
      .expect(200, { estado: 'aceito', vinculoId: aceito.vinculoId });
    expect(await prisma.retornoSessoes.count({ where: { vinculoId: aceito.vinculoId } })).toBe(0);
    expect(tardia).toEqual(expect.any(String));
  });

  it('preserva a escolha durante a espera, concede só na promoção pela fila e descarta a intenção expirada', async () => {
    const personal = await criarConta('Personal fila', true);
    const ocupante = await criarConta('Ocupante');
    const aluna = await criarConta('Aluna em espera');
    const expirada = await criarConta('Aluna expirada');
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { limiteAlunosAtivos: 1 } });
    const ocupado = (await prisma.vinculoAcompanhamento.create({ data: {
      personalId: personal.id, alunoId: ocupante.id, iniciadoEm: new Date(),
    } })).id;
    const propria = await sessao(await vinculoEncerrado(personal, aluna), '2026-03-01T10:00:00Z');
    await sessao(await vinculoEncerrado(personal, expirada), '2026-03-02T10:00:00Z');

    const token = await convite(personal, aluna);
    const { body: previa } = await consultar(aluna, token);
    await aceitar(aluna, { token, compartilharSessoesAnteriores: true, impressaoSessoesAnteriores: previa.retorno.impressao })
      .expect(200).expect(({ body }) => expect(body.estado).toBe('aguardando-vaga'));
    // A repetição não troca a primeira escolha confirmada.
    await aceitar(aluna, { token, compartilharSessoesAnteriores: false }).expect(200)
      .expect(({ body }) => expect(body.estado).toBe('aguardando-vaga'));
    const pendente = await prisma.conviteAcompanhamento.findFirstOrThrow({ where: { alunoAguardandoVagaId: aluna.id } });
    expect(pendente).toMatchObject({ retornoCompartilharSessoes: true, retornoSessoesIds: [propria], vinculoId: null });
    expect(await prisma.retornoSessoes.count({ where: { vinculo: { alunoId: aluna.id } } })).toBe(0);

    const tokenExpirada = await convite(personal, expirada);
    const { body: previaExpirada } = await consultar(expirada, tokenExpirada);
    await aceitar(expirada, { token: tokenExpirada, compartilharSessoesAnteriores: true, impressaoSessoesAnteriores: previaExpirada.retorno.impressao })
      .expect(200).expect(({ body }) => expect(body.estado).toBe('aguardando-vaga'));
    await prisma.conviteAcompanhamento.updateMany({
      where: { alunoAguardandoVagaId: expirada.id }, data: { aceiteAguardandoVagaEm: new Date(Date.now() - 8 * dia) },
    });

    await prisma.vinculoAcompanhamento.update({ where: { id: ocupado }, data: { encerradoEm: new Date() } });
    await fila.reconciliar(personal.id);

    const promovido = await prisma.conviteAcompanhamento.findFirstOrThrow({ where: { id: pendente.id } });
    expect(promovido).toMatchObject({
      vinculoId: expect.any(String), alunoAguardandoVagaId: null, retornoCompartilharSessoes: null, retornoSessoesIds: [],
    });
    const { body: pagina } = await listar(personal, promovido.vinculoId!).expect(200);
    expect(pagina).toMatchObject({ autorizado: true, periodo: null, retorno: { quantidade: 1 } });
    expect(ids(pagina)).toEqual([propria]);

    const descartado = await prisma.conviteAcompanhamento.findFirstOrThrow({ where: { email: expirada.email } });
    expect(descartado).toMatchObject({
      vinculoId: null, aceiteAguardandoVagaEm: null, retornoCompartilharSessoes: null, retornoSessoesIds: [],
    });
    expect(await prisma.retornoSessoes.count({ where: { vinculo: { alunoId: expirada.id } } })).toBe(0);

    await retorno(aluna, promovido.vinculoId!, 'delete').expect(200);
    await listar(personal, promovido.vinculoId!).expect(200).expect(({ body }) => expect(body.autorizado).toBe(false));
  });

  it('descarta a intenção pendente sem conceder ao associar a par já ativo e ao invalidar a espera', async () => {
    const personal = await criarConta('Personal descarte', true);
    const ocupante = await criarConta('Ocupante descarte');
    const repetida = await criarConta('Aluna aceite repetido');
    const associada = await criarConta('Aluna associada pela fila');
    const invalidada = await criarConta('Aluna invalidada');
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { limiteAlunosAtivos: 1 } });
    await prisma.vinculoAcompanhamento.create({ data: { personalId: personal.id, alunoId: ocupante.id, iniciadoEm: new Date() } });
    const esperar = async (aluno: Conta) => {
      await sessao(await vinculoEncerrado(personal, aluno), '2026-06-01T10:00:00Z');
      const token = await convite(personal, aluno);
      const { body: previa } = await consultar(aluno, token);
      await aceitar(aluno, { token, compartilharSessoesAnteriores: true, impressaoSessoesAnteriores: previa.retorno.impressao })
        .expect(200).expect(({ body }) => expect(body.estado).toBe('aguardando-vaga'));
      const pendente = await prisma.conviteAcompanhamento.findFirstOrThrow({ where: { alunoAguardandoVagaId: aluno.id } });
      expect(pendente).toMatchObject({ retornoCompartilharSessoes: true, retornoSessoesIds: [expect.any(String)] });
      return { token, id: pendente.id };
    };
    const ativar = async (aluno: Conta) => (await prisma.vinculoAcompanhamento.create({ data: {
      personalId: personal.id, alunoId: aluno.id, iniciadoEm: new Date(),
    } })).id;
    const descartada = { aceiteAguardandoVagaEm: null, alunoAguardandoVagaId: null, retornoCompartilharSessoes: null, retornoSessoesIds: [] };

    // Aceite repetido com o par já ativo (convite-acompanhamento.service): associa sem conceder.
    const esperaRepetida = await esperar(repetida);
    const ativoRepetida = await ativar(repetida);
    await aceitar(repetida, { token: esperaRepetida.token }).expect(200, { estado: 'aceito', vinculoId: ativoRepetida });
    expect(await prisma.conviteAcompanhamento.findUniqueOrThrow({ where: { id: esperaRepetida.id } }))
      .toMatchObject({ ...descartada, vinculoId: ativoRepetida });

    // Associação pela fila a par já ativo (reconciliarAssociacoesAtivas → associarVinculoExistente).
    const esperaAssociada = await esperar(associada);
    const ativoAssociada = await ativar(associada);
    await fila.reconciliar(personal.id);
    expect(await prisma.conviteAcompanhamento.findUniqueOrThrow({ where: { id: esperaAssociada.id } }))
      .toMatchObject({ ...descartada, vinculoId: ativoAssociada });

    // Espera invalidada por encerramento posterior à emissão do convite (avaliar → encerramento.anterior).
    const esperaInvalidada = await esperar(invalidada);
    await prisma.vinculoAcompanhamento.create({ data: {
      personalId: personal.id, alunoId: invalidada.id, iniciadoEm: new Date(), encerradoEm: new Date(Date.now() + 1_000),
    } });
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { limiteAlunosAtivos: 10 } });
    await fila.reconciliar(personal.id);
    expect(await prisma.conviteAcompanhamento.findUniqueOrThrow({ where: { id: esperaInvalidada.id } }))
      .toMatchObject({ ...descartada, vinculoId: null });
    expect(await prisma.vinculoAcompanhamento.count({ where: { alunoId: invalidada.id, encerradoEm: null } })).toBe(0);

    expect(await prisma.retornoSessoes.count({ where: { vinculo: { personalId: personal.id } } })).toBe(0);
  });

  it('aceita o cursor de período emitido antes da #96 enquanto o escopo continua só o período', async () => {
    const personal = await criarConta('Personal cursor legado', true);
    const aluno = await criarConta('Aluno cursor legado');
    const vinculoId = (await prisma.vinculoAcompanhamento.create({ data: {
      personalId: personal.id, alunoId: aluno.id, iniciadoEm: new Date(),
    } })).id;
    for (let i = 0; i < 21; i++) await sessao(vinculoId, `2026-07-${String(i + 1).padStart(2, '0')}T10:00:00Z`);
    await http().put(`${vinculos}/aluno/${vinculoId}/compartilhamentos/sessoes`).auth(aluno.token, { type: 'bearer' })
      .send({ inicio: '2026-07-01', fim: '2026-07-31', fuso: 'UTC' }).expect(200);
    const primeira = await listar(personal, vinculoId).expect(200);
    const { escopo, sessaoId } = JSON.parse(Buffer.from(primeira.body.proximoCursor, 'base64url').toString('utf8'));
    const legado = Buffer.from(JSON.stringify({ concessaoId: escopo.split('.')[0], sessaoId })).toString('base64url');
    const segunda = await listar(personal, vinculoId, legado).expect(200);
    expect(segunda.body.sessoes).toHaveLength(1);
    expect(segunda.body.sessoes[0].id).not.toBe(sessaoId);
    const alheio = Buffer.from(JSON.stringify({ concessaoId: randomUUID(), sessaoId })).toString('base64url');
    await listar(personal, vinculoId, alheio).expect(400);
  });

  it('une período e retorno sem duplicar sessões e invalida o cursor ao revogar uma das fontes', async () => {
    const personal = await criarConta('Personal união', true);
    const aluno = await criarConta('Aluno união');
    const anterior = await vinculoEncerrado(personal, aluno);
    const antigas: string[] = [];
    for (let i = 0; i < 21; i++) antigas.push(await sessao(anterior, `2026-04-${String(i + 1).padStart(2, '0')}T10:00:00Z`));
    const token = await convite(personal, aluno);
    const { body: previa } = await consultar(aluno, token);
    const { body: aceito } = await aceitar(aluno, {
      token, compartilharSessoesAnteriores: true, impressaoSessoesAnteriores: previa.retorno.impressao,
    }).expect(200);
    const novo = aceito.vinculoId as string;
    const atual = await sessao(novo, '2026-05-02T10:00:00Z');
    await http().put(`${vinculos}/aluno/${novo}/compartilhamentos/sessoes`).auth(aluno.token, { type: 'bearer' })
      .send({ inicio: '2026-04-15', fim: '2026-05-31', fuso: 'UTC' }).expect(200);

    const primeira = await listar(personal, novo).expect(200);
    expect(primeira.body.sessoes).toHaveLength(20);
    const segunda = await listar(personal, novo, primeira.body.proximoCursor).expect(200);
    const todas = [...ids(primeira.body), ...ids(segunda.body)];
    expect(new Set(todas).size).toBe(todas.length);
    expect(todas.sort()).toEqual([...antigas, atual].sort());

    await retorno(aluno, novo, 'delete').expect(200);
    await listar(personal, novo, primeira.body.proximoCursor).expect(400);
    const soPeriodo = await listar(personal, novo).expect(200);
    expect(ids(soPeriodo.body)).toEqual([...antigas.slice(14), atual].sort());
  });
});
