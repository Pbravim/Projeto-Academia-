import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';

import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';

import { AppModule } from '../src/app.module';
import { AuthService } from '../src/auth/auth.service';
import { CadastroProfissionalService } from '../src/cadastro-profissional/cadastro-profissional.service';
import { LIMITE_CIP_BYTES } from '../src/cadastro-profissional/cip';
import * as relogioCref from '../src/cadastro-profissional/revalidacao-cref';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildValidationPipe } from '../src/validation';

process.env.JWT_ACCESS_SECRET = randomUUID().repeat(2);
process.env.DATABASE_URL ||= 'postgresql://academia:academia@localhost:5433/academia_db';

const cadastro = '/api/v1/cadastro-profissional';
const revisao = `${cadastro}/revisao`;
const revalidacoes = `${revisao}/revalidacoes`;
const aprovacao = { resultado: 'APROVADO', validadeCip: '2099-12-31' };
const dados = { nome: '  Rosa de Teste  ', numeroRegistro: ' 000123-G/SP ', conselhoRegional: ' CREF4/SP ' };
const cipPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aBNsAAAAASUVORK5CYII=', 'base64');
const cipJpeg = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVP/Z', 'base64');
interface Conta { id: string; token: string }

describe('Cadastro profissional (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let profissional: CadastroProfissionalService;
  let titular: Conta;
  let outraConta: Conta;
  let revisora: Conta;
  let segundoRevisor: Conta;
  const contas: string[] = [];
  const schema = `fila_cref_${randomUUID().replaceAll('-', '')}`;
  const revisoresAnteriores = process.env.CADASTRO_PROFISSIONAL_REVISORES;

  async function criarConta(): Promise<Conta> {
    const email = `cref-${randomUUID()}@test.local`;
    const { id } = await prisma.user.create({ data: { email, password: randomUUID() } });
    contas.push(id);
    const { accessToken } = await app.get(AuthService).login(id, email);
    return { id, token: `Bearer ${accessToken}` };
  }

  function get(path: string, conta: Conta) {
    return request(app.getHttpServer()).get(path).set('Authorization', conta.token);
  }

  function post(path: string, conta: Conta) {
    return request(app.getHttpServer()).post(path).set('Authorization', conta.token);
  }

  function reapresentar(conta: Conta, rodada = 1) {
    return post(`${cadastro}/reapresentacao`, conta)
      .field({ ...dados, nome: 'Rosa Corrigida', rodada: String(rodada) });
  }

  beforeAll(async () => {
    // A fila é global e outras suítes criam cadastros em paralelo.
    const url = new URL(process.env.DATABASE_URL!);
    url.searchParams.set('schema', schema);
    prisma = new PrismaService({ datasourceUrl: url.href });
    execFileSync(process.execPath, [
      require.resolve('prisma/build/index.js'), 'migrate', 'deploy', '--schema', join(__dirname, '../prisma/schema.prisma'),
    ], { env: { ...process.env, DATABASE_URL: url.href } });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService).useValue(prisma).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(buildValidationPipe());
    await app.init();
    profissional = app.get(CadastroProfissionalService);
    [titular, outraConta, revisora, segundoRevisor] = await Promise.all([
      criarConta(), criarConta(), criarConta(), criarConta(),
    ]);
  });

  beforeEach(() => {
    process.env.CADASTRO_PROFISSIONAL_REVISORES = ` ${revisora.id}, ${segundoRevisor.id} `;
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await prisma?.cadastroProfissional.deleteMany({ where: { userId: { in: contas } } });
  });

  afterAll(async () => {
    if (revisoresAnteriores === undefined) delete process.env.CADASTRO_PROFISSIONAL_REVISORES;
    else process.env.CADASTRO_PROFISSIONAL_REVISORES = revisoresAnteriores;
    try {
      await prisma?.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    } finally {
      await app?.close();
      await prisma?.$disconnect();
    }
  });

  it('exige autenticação, limita a consulta ao titular e mantém os treinos disponíveis', async () => {
    await request(app.getHttpServer()).get(cadastro).expect(401);
    await request(app.getHttpServer()).post(cadastro).send(dados).expect(401);
    await request(app.getHttpServer()).get(revisao).expect(401);
    await request(app.getHttpServer()).post(`${revisao}/${randomUUID()}`).send({ resultado: 'APROVADO' }).expect(401);

    await get(cadastro, titular).expect(200, { pedido: null });
    await expect(profissional.exigirAprovacao(titular.id)).rejects.toMatchObject({ status: 403 });
    const pedido = (await post(cadastro, titular).send(dados).expect(201).expect('Cache-Control', 'no-store')).body;
    expect(pedido).toMatchObject({
      nome: 'Rosa de Teste', numeroRegistro: '000123-G/SP', conselhoRegional: 'CREF4/SP',
      estado: 'PENDENTE', solicitadoEm: expect.any(String), revisadoEm: null,
    });
    expect(pedido).not.toHaveProperty('userId');
    await get(cadastro, titular).expect(200, { pedido });
    await get(`${cadastro}?userId=${titular.id}&id=${pedido.id}`, outraConta).expect(200, { pedido: null });
    await get(cadastro, revisora).expect(200, { pedido: null });
    await get(`${cadastro}/${pedido.id}`, outraConta).expect(404);
    await expect(profissional.estaAprovado(titular.id)).resolves.toBe(false);
    await get('/api/v1/treinos', titular).expect(200);
  });

  it('valida os dados e aceita um só primeiro pedido para envios simultâneos', async () => {
    await post(cadastro, titular).send({ ...dados, nome: '   ' }).expect(400);
    await post(cadastro, titular).send({ ...dados, numeroRegistro: 'AB-SP' }).expect(400);
    await post(cadastro, titular).send({ ...dados, conselhoRegional: 4 }).expect(400);
    await post(cadastro, titular).send({ ...dados, userId: outraConta.id, estado: 'APROVADO' }).expect(400);

    const respostas = await Promise.all([
      post(cadastro, titular).send(dados),
      post(cadastro, titular).send({ ...dados, nome: 'Outro Nome' }),
    ]);
    expect(respostas.map((res) => res.status).sort()).toEqual([201, 409]);
    const salvo = respostas.find((res) => res.status === 201)?.body;
    await get(cadastro, titular).expect(200, { pedido: salvo });
    expect(await prisma.cadastroProfissional.count({ where: { userId: titular.id } })).toBe(1);
  });

  it('restringe a fila e impede decisões de contas comuns e do próprio revisor', async () => {
    const pedido = (await post(cadastro, titular).send(dados).expect(201)).body;
    const daRevisora = (await post(cadastro, revisora).send(dados).expect(201)).body;
    await get(revisao, outraConta).expect(403);
    await get(revisao, titular).expect(403);
    await post(`${revisao}/${pedido.id}`, outraConta).send({ resultado: 'APROVADO' }).expect(403);
    await post(`${revisao}/${pedido.id}`, titular).send({ resultado: 'APROVADO' }).expect(403);
    await post(`${revisao}/${daRevisora.id}`, revisora).send(aprovacao).expect(403);

    const fila = (await get(revisao, revisora).expect(200).expect('Cache-Control', 'no-store')).body;
    expect(fila).toContainEqual(pedido);
    expect(fila).not.toContainEqual(daRevisora);
    await post(`${revisao}/${randomUUID()}`, revisora).send({ resultado: 'RECUSADO' }).expect(404);
    await post(`${revisao}/${pedido.id}`, revisora).send({ resultado: 'PENDENTE' }).expect(400);
    await post(`${revisao}/${pedido.id}`, revisora)
      .send({ resultado: 'APROVADO', revisorId: outraConta.id, revisadoEm: '2000-01-01' }).expect(400);

    delete process.env.CADASTRO_PROFISSIONAL_REVISORES;
    await get(revisao, revisora).expect(403);
    await post(`${revisao}/${pedido.id}`, revisora).send({ resultado: 'APROVADO' }).expect(403);
    await get(cadastro, titular).expect(200, { pedido });
  });

  it.each(['APROVADO', 'RECUSADO'] as const)('persiste a decisão %s, o revisor e a data do servidor', async (resultado) => {
    const pedido = (await post(cadastro, titular).send(dados).expect(201)).body;
    await expect(prisma.cadastroProfissional.update({ where: { id: pedido.id }, data: { estado: resultado } }))
      .rejects.toThrow();
    const decisao = resultado === 'APROVADO' ? aprovacao : { resultado };
    const revisado = (await post(`${revisao}/${pedido.id}`, revisora).send(decisao).expect(200)).body;
    expect(revisado).toEqual({
      ...pedido, estado: resultado, revisadoEm: expect.any(String),
      ...(resultado === 'APROVADO' && {
        acessoProfissional: 'ATENDIMENTO', validadeCip: aprovacao.validadeCip, revisaoAnualEm: expect.any(String),
      }),
    });
    const salvo = await prisma.cadastroProfissional.findUniqueOrThrow({ where: { id: pedido.id } });
    expect(salvo.revisorId).toBe(revisora.id);
    expect(salvo.revisadoEm?.toISOString()).toBe(revisado.revisadoEm);
    expect(Date.parse(revisado.revisadoEm)).toBeGreaterThanOrEqual(Date.parse(revisado.solicitadoEm));
    await get(cadastro, titular).expect(200, { pedido: revisado });
    expect((await get(revisao, revisora).expect(200)).body).not.toContainEqual(revisado);
    await expect(profissional.estaAprovado(titular.id)).resolves.toBe(resultado === 'APROVADO');
    if (resultado === 'APROVADO') await expect(profissional.exigirAprovacao(titular.id)).resolves.toBeUndefined();
    else await expect(profissional.exigirAprovacao(titular.id)).rejects.toMatchObject({ status: 403 });
    await get('/api/v1/treinos', titular).expect(200);
  });

  it('preserva a primeira decisão e seus dados de auditoria sob revisão concorrente', async () => {
    const pedido = (await post(cadastro, titular).send(dados).expect(201)).body;
    const decisoes = await Promise.all([
      post(`${revisao}/${pedido.id}`, revisora).send(aprovacao),
      post(`${revisao}/${pedido.id}`, segundoRevisor).send({ resultado: 'RECUSADO' }),
    ]);
    expect(decisoes.map((res) => res.status).sort()).toEqual([200, 409]);
    const index = decisoes.findIndex((res) => res.status === 200);
    const vencedor = decisoes[index].body;
    await post(`${revisao}/${pedido.id}`, segundoRevisor).send({ resultado: 'RECUSADO' }).expect(409);
    await post(cadastro, titular).send(dados).expect(409);
    await get(cadastro, titular).expect(200, { pedido: vencedor });
    const salvo = await prisma.cadastroProfissional.findUniqueOrThrow({ where: { id: pedido.id } });
    expect(salvo.revisorId).toBe(index === 0 ? revisora.id : segundoRevisor.id);
    expect(salvo.revisadoEm?.toISOString()).toBe(vencedor.revisadoEm);
  });

  it('reapresenta com CIP privada e exige nova aprovação manual da rodada atual', async () => {
    const { id } = (await post(cadastro, titular).send(dados).expect(201)).body;
    const caminhoCip = `${cadastro}/${id}/cip`;
    const solicitarCip = { resultado: 'CIP_SOLICITADA', motivo: '  Envie uma imagem da carteira.  ' };
    await post(`${revisao}/${id}`, revisora).send({ ...solicitarCip, motivo: ' ' }).expect(400);
    await post(`${revisao}/${id}`, revisora).send({ ...solicitarCip, motivo: null }).expect(400);
    const solicitada = (await post(`${revisao}/${id}`, revisora).send(solicitarCip).expect(200)).body;
    expect(solicitada).toMatchObject({ estado: 'CIP_SOLICITADA', motivo: 'Envie uma imagem da carteira.' });
    await reapresentar(titular).expect(400);
    await reapresentar(outraConta).attach('cip', cipPng, { filename: 'teste.png', contentType: 'image/png' }).expect(404);

    const enviada = (await reapresentar(titular).attach('cip', cipPng, {
      filename: 'nome-privado.png', contentType: 'image/png',
    }).expect(200)).body;
    expect(enviada).toMatchObject({ id, estado: 'PENDENTE', rodada: 2, nome: 'Rosa Corrigida', temCip: true, revisadoEm: null });
    expect(enviada).not.toHaveProperty('motivo');
    await expect(profissional.exigirAprovacao(titular.id)).rejects.toMatchObject({ status: 403 });
    await get('/api/v1/treinos', titular).expect(200);
    await get(cadastro, outraConta).expect(200, { pedido: null });
    await get(revisao, outraConta).expect(403);
    await get(caminhoCip, outraConta).expect(404);
    await get(`${cadastro}/${randomUUID()}/cip`, outraConta).expect(404);
    await request(app.getHttpServer()).get(caminhoCip).expect(401);
    for (const conta of [titular, revisora]) {
      const imagem = await get(caminhoCip, conta).expect(200).expect('Content-Type', 'image/png')
        .expect('Cache-Control', 'private, no-store').expect('Content-Disposition', 'inline; filename="cip.png"');
      expect(imagem.body).toEqual(cipPng);
    }
    process.env.CADASTRO_PROFISSIONAL_REVISORES = segundoRevisor.id;
    await get(caminhoCip, revisora).expect(404);
    process.env.CADASTRO_PROFISSIONAL_REVISORES = `${revisora.id},${segundoRevisor.id}`;
    expect((await get(revisao, revisora).expect(200)).body).toContainEqual(enviada);
    await post(`${revisao}/${id}`, revisora).send(aprovacao).expect(409);
    await post(`${revisao}/${id}`, revisora).send({ ...aprovacao, rodada: 1 }).expect(409);
    const aprovado = (await post(`${revisao}/${id}`, segundoRevisor).send({ ...aprovacao, rodada: 2 }).expect(200)).body;
    expect(aprovado.estado).toBe('APROVADO');
    await expect(profissional.exigirAprovacao(titular.id)).resolves.toBeUndefined();
    await get(caminhoCip, titular).expect(200);

    const encerramento = () => request(app.getHttpServer()).delete(cadastro).set('Authorization', titular.token);
    await request(app.getHttpServer()).delete(cadastro).set('Authorization', outraConta.token).expect(404);
    const fechado = (await encerramento().expect(200)).body;
    expect(fechado).toMatchObject({ estado: 'ENCERRADO', encerradoEm: expect.any(String) });
    expect(fechado).not.toHaveProperty('temCip');
    await encerramento().expect(200, fechado);
    await get(cadastro, titular).expect(200, { pedido: fechado });
    await get(caminhoCip, titular).expect(404);
    await get(caminhoCip, revisora).expect(404);
    expect(await prisma.cipCadastroProfissional.count({ where: { cadastroId: id } })).toBe(0);
    await expect(profissional.exigirAprovacao(titular.id)).rejects.toMatchObject({ status: 403 });
    await get('/api/v1/treinos', titular).expect(200);
    expect(await prisma.revisaoCadastroProfissional.findMany({ where: { cadastroId: id }, orderBy: { rodada: 'asc' } }))
      .toEqual([
        expect.objectContaining({ rodada: 1, nome: dados.nome.trim(), resultado: 'CIP_SOLICITADA', revisorId: revisora.id, revisadoEm: new Date(solicitada.revisadoEm) }),
        expect.objectContaining({ rodada: 2, nome: 'Rosa Corrigida', resultado: 'APROVADO', revisorId: segundoRevisor.id, revisadoEm: new Date(aprovado.revisadoEm) }),
      ]);
  });

  it('valida o payload e preserva imagem e revisão se a substituição falhar no banco', async () => {
    const { id } = (await post(cadastro, titular).send(dados).expect(201)).body;
    const caminhoCip = `${cadastro}/${id}/cip`;
    await reapresentar(titular).expect(409);
    await post(`${revisao}/${id}`, revisora).send({ resultado: 'CIP_SOLICITADA', motivo: 'Comprove a titularidade.' }).expect(200);
    await reapresentar(titular).attach('cip', Buffer.from('não é PNG'), { filename: 'teste.png', contentType: 'image/png' }).expect(400);
    await reapresentar(titular).attach('cip', cipPng, { filename: 'teste.jpg', contentType: 'image/jpeg' }).expect(400);
    await reapresentar(titular).attach('cip', Buffer.alloc(LIMITE_CIP_BYTES + 1), 'grande.png').expect(413);
    await reapresentar(titular).field('estado', 'APROVADO').attach('cip', cipPng, 'teste.png').expect(400);
    await reapresentar(titular).attach('cip', cipPng, 'teste.png').expect(200);
    await post(`${revisao}/${id}`, revisora).send({ resultado: 'DEVOLVIDO', rodada: 2 }).expect(400);
    const devolvido = (await post(`${revisao}/${id}`, revisora)
      .send({ resultado: 'DEVOLVIDO', rodada: 2, motivo: 'Atualize o número e a imagem.' }).expect(200)).body;

    await prisma.$executeRawUnsafe(`ALTER TABLE "cips_cadastro_profissional" ADD CONSTRAINT "teste_falha_substituicao"
      CHECK ("tipo" <> 'image/jpeg') NOT VALID`);
    try {
      const falha = await reapresentar(titular, 2).attach('cip', cipJpeg, 'teste.jpg').expect(500);
      expect(falha.body.message).toBe('Não foi possível armazenar a CIP.');
      await get(cadastro, titular).expect(200, { pedido: devolvido });
      expect((await get(caminhoCip, titular).expect(200)).body).toEqual(cipPng);
    } finally {
      await prisma.$executeRawUnsafe('ALTER TABLE "cips_cadastro_profissional" DROP CONSTRAINT "teste_falha_substituicao"');
    }
    const respostas = await Promise.all([
      reapresentar(titular, 2).attach('cip', cipJpeg, 'teste.jpg'),
      reapresentar(titular, 2).attach('cip', cipJpeg, 'teste.jpg'),
    ]);
    expect(respostas.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect((await get(caminhoCip, revisora).expect(200).expect('Content-Type', 'image/jpeg')).body).toEqual(cipJpeg);
    await post(`${revisao}/${id}`, segundoRevisor)
      .send({ resultado: 'RECUSADO', rodada: 3, motivo: 'Registro fora da jurisdição.' }).expect(200);
    const novo = (await reapresentar(titular, 3).expect(200)).body;
    expect(novo).toMatchObject({ estado: 'PENDENTE', rodada: 4, temCip: true });
    expect(await prisma.revisaoCadastroProfissional.count({ where: { cadastroId: id } })).toBe(3);
  });

  it('limita atendimento no primeiro instante após o vencimento e recupera com nova decisão', async () => {
    const relogio = jest.spyOn(relogioCref, 'agoraCref').mockReturnValue(new Date('2030-06-02T02:59:59.999Z'));
    const { id } = (await post(cadastro, titular).send(dados).expect(201)).body;
    const decidir = (conta = revisora) => post(`${revisao}/${id}`, conta);
    await decidir().send({ resultado: 'APROVADO' }).expect(400);
    await decidir().send({ ...aprovacao, validadeCip: '2030-02-29' }).expect(400);
    await decidir().send({ ...aprovacao, validadeCip: '2030-06-01T00:00:00Z' }).expect(400);
    await decidir().send({ ...aprovacao, validadeCip: '2030-05-31' }).expect(400);
    await decidir().send({ ...aprovacao, validadeCip: '2030-06-01' }).expect(200);
    await expect(profissional.exigirAtendimento(titular.id)).resolves.toBeUndefined();
    expect((await get(revalidacoes, revisora).expect(200)).body).toEqual({ pedidos: [] });

    relogio.mockReturnValue(new Date('2030-06-02T03:00:00.000Z'));
    await expect(profissional.exigirAprovacao(titular.id)).resolves.toBeUndefined();
    await expect(profissional.exigirAtendimento(titular.id)).rejects.toMatchObject({ status: 403 });
    await expect(profissional.podeAtender(outraConta.id)).resolves.toBe(false);
    await get('/api/v1/treinos', titular).expect(200);
    const { pedido: vencido } = (await get(cadastro, titular).expect(200)).body;
    expect(vencido).toMatchObject({
      estado: 'APROVADO', acessoProfissional: 'CONSULTA', validadeCip: '2030-06-01', motivoRevalidacao: 'VENCIMENTO',
    });
    await get(revalidacoes, outraConta).expect(403);
    await get(`${revalidacoes}?cursor=inválido`, revisora).expect(400);
    const fila = (await get(revalidacoes, revisora).expect(200).expect('Cache-Control', 'no-store')).body;
    expect(fila.pedidos).toContainEqual(vencido);
    expect((await get(`${revalidacoes}?cursor=${id}`, revisora).expect(200)).body.pedidos).not.toContainEqual(vencido);
    await reapresentar(titular).expect(400);
    const envios = await Promise.all([1, 2].map(() => reapresentar(titular).attach('cip', cipPng, 'teste.png')));
    expect(envios.map(({ status }) => status).sort()).toEqual([200, 409]);
    const novo = envios.find(({ status }) => status === 200)?.body;
    expect(novo).toMatchObject({ estado: 'PENDENTE', rodada: 2, temCip: true, acessoProfissional: 'CONSULTA' });
    expect((await get(revisao, revisora).expect(200)).body).toContainEqual(novo);
    expect((await get(revalidacoes, revisora).expect(200)).body.pedidos).toEqual([]);
    await get(`${cadastro}/${id}/cip`, outraConta).expect(404);
    await expect(profissional.exigirAtendimento(titular.id)).rejects.toMatchObject({ status: 403 });
    await decidir().send(aprovacao).expect(409);
    const decisoes = await Promise.all([revisora, segundoRevisor].map((conta) =>
      decidir(conta).send({ ...aprovacao, rodada: 2, validadeCip: '2031-05-01' })));
    expect(decisoes.map(({ status }) => status).sort()).toEqual([200, 409]);
    const vencedor = decisoes.findIndex(({ status }) => status === 200);
    expect(decisoes[vencedor].body).toMatchObject({ acessoProfissional: 'ATENDIMENTO', validadeCip: '2031-05-01' });
    await expect(profissional.exigirAtendimento(titular.id)).resolves.toBeUndefined();
    expect(await prisma.revisaoCadastroProfissional.findMany({ where: { cadastroId: id }, orderBy: { rodada: 'asc' } }))
      .toEqual([
        expect.objectContaining({ rodada: 1, resultado: 'APROVADO', validadeCip: new Date('2030-06-01'), revisorId: revisora.id }),
        expect.objectContaining({
          rodada: 2, resultado: 'APROVADO', validadeCip: new Date('2031-05-01'),
          revisorId: [revisora.id, segundoRevisor.id][vencedor], revisadoEm: relogioCref.agoraCref(),
        }),
      ]);
  });

  it('detecta aniversário em ano não bissexto e preserva a carteira vigente enquanto revisa os mesmos dados', async () => {
    const relogio = jest.spyOn(relogioCref, 'agoraCref').mockReturnValue(new Date('2032-02-29T12:00:00Z'));
    const { id } = (await post(cadastro, titular).send(dados).expect(201)).body;
    await post(`${revisao}/${id}`, revisora).send({ ...aprovacao, validadeCip: '2033-06-30' }).expect(200)
      .expect(({ body }) => expect(body.revisaoAnualEm).toBe('2033-02-28'));
    relogio.mockReturnValue(new Date('2033-02-28T02:59:59.999Z'));
    expect((await get(revalidacoes, revisora).expect(200)).body.pedidos).toEqual([]);
    relogio.mockReturnValue(new Date('2033-02-28T03:00:00Z'));
    const fila = (await get(revalidacoes, revisora).expect(200)).body;
    expect(fila.pedidos).toEqual([expect.objectContaining({ id, motivoRevalidacao: 'ANUAL', acessoProfissional: 'ATENDIMENTO' })]);
    process.env.CADASTRO_PROFISSIONAL_REVISORES += `,${titular.id}`;
    expect((await get(revalidacoes, titular).expect(200)).body.pedidos).toEqual([]);
    await post(`${cadastro}/reapresentacao`, titular)
      .field({ ...dados, rodada: '1' }).attach('cip', cipPng, 'teste.png').expect(200);
    await expect(profissional.exigirAtendimento(titular.id)).resolves.toBeUndefined();
    await post(`${revisao}/${id}`, revisora)
      .send({ resultado: 'RECUSADO', validadeCip: '2033-01-01', rodada: 2 }).expect(200);
    await expect(profissional.exigirAtendimento(titular.id)).rejects.toMatchObject({ status: 403 });
    await expect(profissional.exigirAprovacao(titular.id)).resolves.toBeUndefined();
    const historico = await prisma.revisaoCadastroProfissional.findUniqueOrThrow({ where: { cadastroId_rodada: { cadastroId: id, rodada: 2 } } });
    expect(historico).toMatchObject({ resultado: 'RECUSADO', validadeCip: new Date('2033-01-01') });
    await reapresentar(titular, 2).expect(400);
    await reapresentar(titular, 2).attach('cip', cipPng, 'teste.png').expect(200);
    await expect(profissional.exigirAtendimento(titular.id)).rejects.toMatchObject({ status: 403 });
  });
});
