import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';

import { AppModule } from '../src/app.module';
import { ChatAcompanhamentoService } from '../src/chat-acompanhamento/chat-acompanhamento.service';
import { PushNotificacoesService, type PushTransport } from '../src/chat-acompanhamento/push-notificacoes.service';
import { PilotoProfissionalService } from '../src/piloto-profissional/piloto-profissional.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildValidationPipe } from '../src/validation';
import { VinculoAcompanhamentoPolicy } from '../src/vinculos-acompanhamento/vinculo-acompanhamento.policy';

process.env.JWT_ACCESS_SECRET = 'chat-e2e-' + 'x'.repeat(32);
process.env.DATABASE_URL ||= 'postgresql://academia:academia@localhost:5433/academia_db';

const prefixo = `chat-${randomUUID()}`;
const rota = '/api/v1/chat-acompanhamento';
interface Conta { id: string; token: string }

describe('Conversa de acompanhamento (HTTP e PostgreSQL)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let aluno: Conta;
  let personal: Conta;
  let outraPersonal: Conta;
  let vinculo: string;
  let outroVinculo: string;

  const get = (conta: Conta, path: string) => request(app.getHttpServer()).get(`${rota}${path}`).auth(conta.token, { type: 'bearer' });
  const post = (conta: Conta, path: string, body: object) =>
    request(app.getHttpServer()).post(`${rota}${path}`).auth(conta.token, { type: 'bearer' }).send(body);
  const encerrar = (conta: Conta, papel: string, id: string) => request(app.getHttpServer())
    .post(`/api/v1/vinculos-acompanhamento/${papel}/${id}/encerrar`).auth(conta.token, { type: 'bearer' });

  async function criarConta(nome: string, habilitado = false): Promise<Conta> {
    const user = await prisma.user.create({ data: {
      name: nome, email: `${prefixo}-${randomUUID()}@example.test`, password: randomUUID(),
      cadastroProfissional: habilitado ? { create: {
        nome, estado: 'APROVADO', numeroRegistro: '123G', conselhoRegional: 'CREF',
        aprovadoEm: new Date(), revisadoEm: new Date(), revisorId: 'revisor-e2e', validadeCip: new Date('2099-12-31'),
      } } : undefined,
      liberacoesPilotoProfissional: habilitado ? { create: { concedidoEm: new Date(), concedidoPor: 'operador-e2e' } } : undefined,
    } });
    const token = app.get(JwtService).sign({ sub: user.id, email: user.email }, { secret: process.env.JWT_ACCESS_SECRET });
    return { id: user.id, token };
  }

  async function vincular(profissional: Conta) {
    return (await prisma.vinculoAcompanhamento.create({
      data: { alunoId: aluno.id, personalId: profissional.id, iniciadoEm: new Date() },
    })).id;
  }

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = modulo.createNestApplication();
    app.useGlobalPipes(buildValidationPipe());
    app.setGlobalPrefix('api/v1');
    await app.init();
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    aluno = await criarConta('Aluno');
    personal = await criarConta('Personal', true);
    outraPersonal = await criarConta('Outra personal', true);
    vinculo = await vincular(personal);
    outroVinculo = await vincular(outraPersonal);
  });

  afterEach(async () => {
    await prisma?.user.deleteMany({ where: { email: { startsWith: prefixo } } });
  });

  afterAll(async () => {
    await app?.close();
  });

  it('isola cada vínculo e conserva uma mensagem quando o cliente repete o envio', async () => {
    const comoAluno = `/aluno/${vinculo}`;
    const comoPersonal = `/personal/${vinculo}`;
    const dados = { tentativaId: randomUUID(), texto: '  Bom dia! 🏋️\nPosso falar sobre a ficha?  ' };
    await request(app.getHttpServer()).get(`${rota}${comoAluno}`).expect(401);
    await get(aluno, comoAluno).expect('Cache-Control', 'no-store').expect(200, {
      estado: 'ativo', podeEnviar: true, mensagens: [], anterior: null,
    });
    await post(aluno, comoAluno, { ...dados, texto: '   ' }).expect(400);
    await post(aluno, comoAluno, { ...dados, texto: 'a'.repeat(2001) }).expect(400);
    await post(aluno, comoAluno, { ...dados, texto: 'a\0b' }).expect(400);
    await post(aluno, comoAluno, { ...dados, autor: 'personal' }).expect(400);
    const [resposta, repetida] = await Promise.all([
      post(aluno, comoAluno, dados).expect('Cache-Control', 'no-store').expect(200),
      post(aluno, comoAluno, dados).expect(200),
    ]);
    expect(repetida.body).toEqual(resposta.body);
    expect(resposta.body).toMatchObject({ autor: 'aluno', texto: dados.texto.trim() });
    await post(aluno, comoAluno, { ...dados, texto: 'Outro conteúdo' }).expect(409);

    const respostaPersonal = await post(personal, comoPersonal, { ...dados, texto: 'Claro, vamos conversar.' }).expect(200);
    const conversa = [resposta.body, respostaPersonal.body];
    await get(personal, comoPersonal).expect(200, { estado: 'ativo', podeEnviar: true, mensagens: conversa, anterior: null });
    await get(aluno, comoAluno).expect(200, { estado: 'ativo', podeEnviar: true, mensagens: conversa, anterior: null });
    await get(outraPersonal, comoPersonal).expect(404);
    await get(outraPersonal, comoAluno).expect(404);
    await post(outraPersonal, comoPersonal, dados).expect(404);
    await get(outraPersonal, `/personal/${outroVinculo}`).expect(200, { estado: 'ativo', podeEnviar: true, mensagens: [], anterior: null });
    await get(aluno, `/aluno/${outroVinculo}?anterior=${resposta.body.id}`).expect(404);

    await encerrar(aluno, 'aluno', vinculo).expect(200);
    await post(aluno, comoAluno, dados).expect(409).expect(({ body }) => expect(body.code).toBe('VINCULO_ENCERRADO'));
    await post(personal, comoPersonal, dados).expect(404);
    await get(personal, comoPersonal).expect(404);
    const historico = { estado: 'encerrado', podeEnviar: false, mensagens: conversa, anterior: null };
    await get(aluno, comoAluno).expect(200, historico);
    await get(aluno, '/historicos').expect(200, []);

    await prisma.user.delete({ where: { id: personal.id } });
    await get(aluno, '/historicos').expect(200).expect(({ body }) => expect(body).toEqual([
      { vinculoId: vinculo, nomePersonal: 'Personal', iniciadoEm: expect.any(String) },
    ]));
    await get(aluno, comoAluno).expect(200, historico);
    await get(outraPersonal, '/historicos').expect(200, []);
    await get(outraPersonal, comoAluno).expect(404);
  });

  it('pagina o histórico sem perdas e permite só leitura para o personal com CREF vencido', async () => {
    const rotaAluno = `/aluno/${outroVinculo}`;
    const primeira = await post(aluno, rotaAluno, { tentativaId: randomUUID(), texto: 'Primeira' }).expect(200);
    const timestamp = new Date(Date.parse(primeira.body.enviadaEm) + 1000);
    await prisma.mensagemAcompanhamento.createMany({ data: Array.from({ length: 51 }, (_, i) => ({
      vinculoId: outroVinculo, autor: 'aluno', tentativaId: randomUUID(), texto: `Continuação ${i}`, enviadaEm: timestamp,
    })) });
    const recente = (await get(aluno, rotaAluno).expect(200)).body;
    const antiga = (await get(aluno, `${rotaAluno}?anterior=${recente.anterior}`).expect(200)).body;
    expect(recente.mensagens).toHaveLength(50);
    expect(recente.anterior).toBe(recente.mensagens[0].id);
    expect(antiga.mensagens).toHaveLength(2);
    expect(antiga.mensagens[0]).toEqual(primeira.body);
    expect(antiga.anterior).toBeNull();
    expect(new Set([...antiga.mensagens, ...recente.mensagens].map((mensagem) => mensagem.id)).size).toBe(52);

    await prisma.cadastroProfissional.update({
      where: { userId: outraPersonal.id }, data: { validadeCip: new Date('2020-01-01') },
    });
    const rotaPersonal = `/personal/${outroVinculo}`;
    await get(outraPersonal, rotaPersonal).expect(200, { ...recente, podeEnviar: false });
    await post(outraPersonal, rotaPersonal, { tentativaId: randomUUID(), texto: 'Bloqueada' }).expect(403);
    await prisma.user.delete({ where: { id: aluno.id } });
    expect(await prisma.conversaAcompanhamento.count({ where: { alunoId: aluno.id } })).toBe(0);
    await get(aluno, rotaAluno).expect(401);
  });

  it('remove o conteúdo para as duas partes, preserva cursor e recusa autor alheio e mensagem vencida', async () => {
    const rotaAluno = `/aluno/${vinculo}`;
    const rotaPersonal = `/personal/${vinculo}`;
    const conteudo = 'Conteúdo privado de teste';
    const tentativa = randomUUID();
    const enviada = await post(aluno, rotaAluno, { tentativaId: tentativa, texto: conteudo }).expect(200);
    const path = `/aluno/${vinculo}/mensagens/${enviada.body.id}`;
    const removida = await request(app.getHttpServer()).delete(`${rota}${path}`).auth(aluno.token, { type: 'bearer' })
      .expect('Cache-Control', 'no-store').expect(200);
    expect(removida.body).toMatchObject({ id: enviada.body.id, texto: 'Mensagem removida', removidaEm: expect.any(String) });
    await request(app.getHttpServer()).delete(`${rota}${path}`).auth(aluno.token, { type: 'bearer' }).expect(200, removida.body);
    expect(await prisma.mensagemAcompanhamento.findUniqueOrThrow({ where: { id: enviada.body.id } })).toMatchObject({ texto: '', removidaEm: expect.any(Date) });
    await get(aluno, rotaAluno).expect(200).expect(({ body }) => {
      expect(body.mensagens).toContainEqual(removida.body);
      expect(JSON.stringify(body)).not.toContain(conteudo);
    });
    await get(personal, rotaPersonal).expect(200).expect(({ body }) => expect(body.mensagens).toContainEqual(removida.body));
    await post(aluno, rotaAluno, { tentativaId: tentativa, texto: conteudo }).expect(200).expect(removida.body);
    await request(app.getHttpServer()).delete(`${rota}/personal/${vinculo}/mensagens/${enviada.body.id}`)
      .auth(personal.token, { type: 'bearer' }).expect(404);
    await get(aluno, `${rotaAluno}?anterior=${enviada.body.id}`).expect(200).expect(({ body }) => expect(body.mensagens).toEqual([]));

    const enviadaPeloPersonal = await post(personal, rotaPersonal, { tentativaId: randomUUID(), texto: 'Texto privado inventado pelo personal' }).expect(200);
    await request(app.getHttpServer()).delete(`${rota}/personal/${vinculo}/mensagens/${enviadaPeloPersonal.body.id}`)
      .auth(personal.token, { type: 'bearer' }).expect(200).expect(({ body }) => {
        expect(body.texto).toBe('Mensagem removida');
        expect(JSON.stringify(body)).not.toContain('Texto privado inventado pelo personal');
      });
    await get(aluno, rotaAluno).expect(200).expect(({ body }) => expect(body.mensagens).toContainEqual(expect.objectContaining({ id: enviadaPeloPersonal.body.id, texto: 'Mensagem removida' })));

    const vencida = await post(aluno, rotaAluno, { tentativaId: randomUUID(), texto: 'Outra mensagem de teste' }).expect(200);
    await prisma.mensagemAcompanhamento.update({ where: { id: vencida.body.id }, data: { enviadaEm: new Date(Date.now() - 16 * 60_000) } });
    await request(app.getHttpServer()).delete(`${rota}/aluno/${vinculo}/mensagens/${vencida.body.id}`)
      .auth(aluno.token, { type: 'bearer' }).expect(409).expect(({ body }) => expect(body.code).toBe('JANELA_REMOVER_EXPIRADA'));

    const encerrado = await post(aluno, rotaAluno, { tentativaId: randomUUID(), texto: 'Mensagem de vínculo ativo' }).expect(200);
    await encerrar(aluno, 'aluno', vinculo).expect(200);
    await request(app.getHttpServer()).delete(`${rota}/aluno/${vinculo}/mensagens/${encerrado.body.id}`)
      .auth(aluno.token, { type: 'bearer' }).expect(409).expect(({ body }) => expect(body.code).toBe('VINCULO_ENCERRADO'));
  });

  it('reassocia a instalação à conta autenticada seguinte e protege revogação por titular', async () => {
    const instalacaoId = randomUUID();
    const token = `ExponentPushToken[${randomUUID().replaceAll('-', '')}]`;
    const rotaDispositivo = `/dispositivos/${instalacaoId}`;
    await request(app.getHttpServer()).put(`${rota}${rotaDispositivo}`).auth(aluno.token, { type: 'bearer' }).send({ token: 'valor inventado inválido' }).expect(400);
    await request(app.getHttpServer()).put(`${rota}${rotaDispositivo}`).auth(aluno.token, { type: 'bearer' }).send({ token }).expect(204);
    await request(app.getHttpServer()).put(`${rota}${rotaDispositivo}`).auth(personal.token, { type: 'bearer' }).send({ token }).expect(204);
    await expect(prisma.pushDispositivo.findUniqueOrThrow({ where: { instalacaoId } })).resolves.toMatchObject({ contaId: personal.id, token });
    await request(app.getHttpServer()).delete(`${rota}${rotaDispositivo}`).auth(aluno.token, { type: 'bearer' }).expect(204);
    await expect(prisma.pushDispositivo.findUniqueOrThrow({ where: { instalacaoId } })).resolves.toMatchObject({ contaId: personal.id });
    await request(app.getHttpServer()).delete(`${rota}${rotaDispositivo}`).auth(personal.token, { type: 'bearer' }).expect(204);
    await expect(prisma.pushDispositivo.findUnique({ where: { instalacaoId } })).resolves.toBeNull();
  });

  describe('anexos privados', () => {
    const anexo = (conta: Conta | null, path: string, tentativaId: string | null, conteudo: Buffer, tipo: string, nome = 'inventado.bin') => {
      let req = request(app.getHttpServer()).post(`${rota}${path}/anexos`);
      if (conta) req = req.auth(conta.token, { type: 'bearer' });
      if (tentativaId) req = req.field('tentativaId', tentativaId);
      return req.attach('arquivo', conteudo, { filename: nome, contentType: tipo });
    };
    const baixar = (conta: Conta, path: string, mensagemId: string) => get(conta, `${path}/mensagens/${mensagemId}/anexo`)
      .buffer(true).parse((res, callback) => {
        const partes: Buffer[] = [];
        res.on('data', (parte: Buffer) => partes.push(parte));
        res.on('end', () => callback(null, Buffer.concat(partes)));
      });
    const remover = (conta: Conta, path: string, mensagemId: string) => request(app.getHttpServer())
      .delete(`${rota}${path}/mensagens/${mensagemId}`).auth(conta.token, { type: 'bearer' });

    it('aceita JPEG, PNG e PDF até o teto exato, deduplica reenvio e recusa conflito ou ID cruzado', async () => {
      const comoAluno = `/aluno/${vinculo}`;
      const comoPersonal = `/personal/${vinculo}`;
      const tentativa = randomUUID();
      await anexo(null, comoAluno, tentativa, pdfInventado(), 'application/pdf').expect(401);
      await anexo(aluno, comoAluno, tentativa, pdfInventado(20_000_001), 'application/pdf').expect(413);
      await anexo(aluno, comoAluno, null, pdfInventado(), 'application/pdf').expect(400);
      await anexo(aluno, comoAluno, 'nao-uuid', pdfInventado(), 'application/pdf').expect(400);
      await anexo(aluno, comoAluno, tentativa, pdfInventado(), 'image/png').expect(400);
      await anexo(aluno, comoAluno, tentativa, Buffer.from('<html>arquivo inventado disfarçado de PDF</html>'), 'application/pdf').expect(400);
      await request(app.getHttpServer()).post(`${rota}${comoAluno}/anexos`).auth(aluno.token, { type: 'bearer' })
        .field('tentativaId', tentativa).field('extra', 'x').attach('arquivo', pdfInventado(), { filename: 'a.pdf', contentType: 'application/pdf' })
        .expect(400);
      expect(await prisma.mensagemAcompanhamento.count({ where: { vinculoId: vinculo } })).toBe(0);

      const grande = pdfInventado(20_000_000);
      // Pelo HTTP a mesma conta só tem 1 anexo em curso por processo; a corrida da mesma tentativa
      // continua possível entre instâncias da API, e quem deduplica é a unicidade no banco.
      const servico = app.get(ChatAcompanhamentoService);
      const arquivo = { buffer: grande, mimetype: 'application/pdf' };
      const corrida = await Promise.all([
        servico.enviarAnexo(aluno.id, 'aluno', vinculo, tentativa, arquivo),
        servico.enviarAnexo(aluno.id, 'aluno', vinculo, tentativa, arquivo),
      ]);
      expect(corrida[1]).toEqual(corrida[0]);
      expect(await prisma.anexoMensagemAcompanhamento.count({ where: { mensagem: { vinculoId: vinculo } } })).toBe(1);
      const primeiro = await anexo(aluno, comoAluno, tentativa, grande, 'application/pdf', 'exame.pdf')
        .expect('Cache-Control', 'private, no-store').expect(200);
      expect(primeiro.body).toEqual(corrida[0]);
      expect(primeiro.body).toEqual({
        id: expect.any(String), autor: 'aluno', texto: 'Documento PDF', enviadaEm: expect.any(String), removidaEm: null,
        anexo: { tipo: 'application/pdf', tamanho: 20_000_000 },
      });
      expect(JSON.stringify(primeiro.body)).not.toContain('exame');
      await anexo(aluno, comoAluno, tentativa, grande, 'application/pdf').expect(200, primeiro.body);
      await anexo(aluno, comoAluno, tentativa, pdfInventado(), 'application/pdf').expect(409);
      await anexo(aluno, comoAluno, tentativa, pngInventado, 'image/png').expect(409);
      await post(aluno, comoAluno, { tentativaId: tentativa, texto: 'Documento PDF' }).expect(409);
      const texto = await post(aluno, comoAluno, { tentativaId: randomUUID(), texto: 'Texto inventado' }).expect(200);
      expect(texto.body).not.toHaveProperty('anexo');
      await anexo(aluno, comoAluno, (await prisma.mensagemAcompanhamento.findUniqueOrThrow({ where: { id: texto.body.id } })).tentativaId,
        pngInventado, 'image/png').expect(409);
      expect(await prisma.anexoMensagemAcompanhamento.count({ where: { mensagem: { vinculoId: vinculo } } })).toBe(1);
      expect(await prisma.pushEvento.count({ where: { mensagemId: primeiro.body.id } })).toBe(1);

      const png = await anexo(personal, comoPersonal, randomUUID(), pngInventado, 'image/png').expect(200);
      const jpeg = await anexo(aluno, comoAluno, randomUUID(), jpegInventado, 'image/jpeg').expect(200);
      expect(png.body).toMatchObject({ texto: 'Foto', anexo: { tipo: 'image/png', tamanho: pngInventado.length } });
      expect(jpeg.body).toMatchObject({ texto: 'Foto', anexo: { tipo: 'image/jpeg', tamanho: jpegInventado.length } });

      const baixado = await baixar(personal, comoPersonal, primeiro.body.id).expect(200)
        .expect('Cache-Control', 'private, no-store').expect('X-Content-Type-Options', 'nosniff')
        .expect('Content-Type', 'application/pdf').expect('Content-Disposition', 'attachment; filename="anexo.pdf"');
      expect(Buffer.compare(baixado.body as Buffer, grande)).toBe(0);
      const foto = await baixar(aluno, comoAluno, png.body.id).expect(200).expect('Content-Type', 'image/png').expect('Content-Disposition', 'inline');
      expect(Buffer.compare(foto.body as Buffer, pngInventado)).toBe(0);

      await get(aluno, comoAluno).expect(200).expect(({ body }) => {
        expect(body.mensagens.map((mensagem: { anexo?: unknown }) => mensagem.anexo ?? null)).toEqual([
          { tipo: 'application/pdf', tamanho: 20_000_000 }, null,
          { tipo: 'image/png', tamanho: pngInventado.length }, { tipo: 'image/jpeg', tamanho: jpegInventado.length },
        ]);
        expect(JSON.stringify(body)).not.toContain('conteudo');
      });
      await baixar(outraPersonal, comoPersonal, png.body.id).expect(404);
      await baixar(outraPersonal, `/personal/${outroVinculo}`, png.body.id).expect(404);
      await baixar(aluno, `/aluno/${outroVinculo}`, png.body.id).expect(404);
      await baixar(aluno, comoAluno, texto.body.id).expect(404);
      await baixar(aluno, comoAluno, randomUUID()).expect(404);
      await anexo(outraPersonal, comoPersonal, randomUUID(), pngInventado, 'image/png').expect(404);
    });

    it('revoga o binário pelo marcador e mantém só ao aluno os anexos após encerramento e exclusão do personal', async () => {
      const comoAluno = `/aluno/${vinculo}`;
      const comoPersonal = `/personal/${vinculo}`;
      const tentativaPdf = randomUUID();
      const pdf = await anexo(aluno, comoAluno, tentativaPdf, pdfInventado(), 'application/pdf').expect(200);
      const foto = await anexo(personal, comoPersonal, randomUUID(), pngInventado, 'image/png').expect(200);
      await baixar(personal, comoPersonal, pdf.body.id).expect(200);
      await remover(personal, comoPersonal, pdf.body.id).expect(404);

      const removida = await remover(aluno, comoAluno, pdf.body.id).expect(200);
      expect(removida.body).toEqual({ id: pdf.body.id, autor: 'aluno', texto: 'Mensagem removida', enviadaEm: pdf.body.enviadaEm, removidaEm: expect.any(String) });
      expect(await prisma.anexoMensagemAcompanhamento.count({ where: { mensagemId: pdf.body.id } })).toBe(0);
      await baixar(personal, comoPersonal, pdf.body.id).expect(404);
      await baixar(aluno, comoAluno, pdf.body.id).expect(404);
      await anexo(aluno, comoAluno, tentativaPdf, pdfInventado(), 'application/pdf').expect(200, removida.body);
      expect(await prisma.anexoMensagemAcompanhamento.count({ where: { mensagemId: pdf.body.id } })).toBe(0);
      await get(personal, comoPersonal).expect(200).expect(({ body }) => expect(body.mensagens).toContainEqual(removida.body));

      await encerrar(aluno, 'aluno', vinculo).expect(200);
      await baixar(personal, comoPersonal, foto.body.id).expect(404);
      await anexo(aluno, comoAluno, randomUUID(), pngInventado, 'image/png').expect(409);
      await baixar(aluno, comoAluno, foto.body.id).expect(200);

      await prisma.user.delete({ where: { id: personal.id } });
      await baixar(aluno, comoAluno, foto.body.id).expect(200).expect('Content-Type', 'image/png');
      await get(aluno, comoAluno).expect(200).expect(({ body }) => expect(body.mensagens).toContainEqual(foto.body));

      await prisma.user.delete({ where: { id: aluno.id } });
      expect(await prisma.anexoMensagemAcompanhamento.count({ where: { mensagemId: foto.body.id } })).toBe(0);
    });

    it('guarda o binário em partes de 1 MiB e o banco recusa tipo, tamanho e parte fora do contrato', async () => {
      const enviado = await anexo(aluno, `/aluno/${vinculo}`, randomUUID(), pdfInventado(2_500_000), 'application/pdf').expect(200);
      const { id: anexoId } = await prisma.anexoMensagemAcompanhamento.findUniqueOrThrow({ where: { mensagemId: enviado.body.id } });
      const partes = await prisma.parteAnexoMensagemAcompanhamento.findMany({ where: { anexoId }, orderBy: { ordem: 'asc' } });
      expect(partes.map((parte) => [parte.ordem, parte.conteudo.length])).toEqual([[0, 1_048_576], [1, 1_048_576], [2, 2_500_000 - 2 * 1_048_576]]);

      const texto = await post(aluno, `/aluno/${vinculo}`, { tentativaId: randomUUID(), texto: 'Mensagem de apoio' }).expect(200);
      const inserir = (tipo: string, tamanho: number) => prisma.$executeRaw`
        INSERT INTO anexos_mensagem_acompanhamento (id, mensagem_id, tipo, tamanho, hash)
        VALUES (${randomUUID()}, ${texto.body.id}, ${tipo}, ${tamanho}, ${'0'.repeat(64)})`;
      await expect(inserir('text/html', 10)).rejects.toThrow(/anexos_mensagem_acompanhamento_tipo_check/);
      await expect(inserir('application/pdf', 20_000_001)).rejects.toThrow(/anexos_mensagem_acompanhamento_tamanho_check/);
      await expect(inserir('application/pdf', 0)).rejects.toThrow(/anexos_mensagem_acompanhamento_tamanho_check/);
      const parte = (ordem: number, conteudo: Buffer) => prisma.$executeRaw`
        INSERT INTO partes_anexo_mensagem_acompanhamento (anexo_id, ordem, conteudo) VALUES (${anexoId}, ${ordem}, ${conteudo})`;
      await expect(parte(20, Buffer.from('x'))).rejects.toThrow(/partes_anexo_mensagem_acompanhamento_ordem_check/);
      await expect(parte(5, Buffer.alloc(0))).rejects.toThrow(/partes_anexo_mensagem_acompanhamento_conteudo_check/);
      await expect(parte(6, Buffer.alloc(1_048_577))).rejects.toThrow(/partes_anexo_mensagem_acompanhamento_conteudo_check/);

      await remover(aluno, `/aluno/${vinculo}`, enviado.body.id).expect(200);
      expect(await prisma.parteAnexoMensagemAcompanhamento.count({ where: { anexoId } })).toBe(0);
    });

    it('enfileira o mesmo push genérico para texto e arquivo', async () => {
      const token = `ExponentPushToken[${randomUUID().replaceAll('-', '')}]`;
      await prisma.pushDispositivo.create({ data: { instalacaoId: randomUUID(), contaId: personal.id, token, expiraEm: new Date(Date.now() + 60_000) } });
      await post(aluno, `/aluno/${vinculo}`, { tentativaId: randomUUID(), texto: 'Texto privado inventado' }).expect(200);
      await anexo(aluno, `/aluno/${vinculo}`, randomUUID(), pdfInventado(), 'application/pdf', 'exame-privado.pdf').expect(200);
      const enviar = jest.fn().mockResolvedValue({ status: 'ok', ticketId: randomUUID() });
      const fake: PushTransport = { enviar, recibos: jest.fn().mockResolvedValue({}) };
      const anterior = process.env.CHAT_PUSH_ENABLED;
      process.env.CHAT_PUSH_ENABLED = 'true';
      try {
        await new PushNotificacoesService(prisma, app.get(VinculoAcompanhamentoPolicy), app.get(PilotoProfissionalService), fake).processar();
      } finally {
        if (anterior === undefined) delete process.env.CHAT_PUSH_ENABLED;
        else process.env.CHAT_PUSH_ENABLED = anterior;
      }
      const cargas = enviar.mock.calls.filter(([destino]) => destino === token).map(([, carga]) => carga);
      expect(cargas).toHaveLength(2);
      expect(cargas[1]).toEqual(cargas[0]);
      expect(cargas[0]).toEqual({ body: 'Nova mensagem', data: { type: 'chat-message' }, ttl: 60, channelId: 'chat-message' });
    });
  });
});

const pngInventado = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/s2cAAAAASUVORK5CYII=', 'base64');
const jpegInventado = Buffer.from([
  0xff, 0xd8, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01, 0x11, 0x00,
  0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0x00, 0xff, 0xd9,
]);

function pdfInventado(total?: number): Buffer {
  const inicio = '%PDF-1.4\n%';
  const fim = '\nstartxref\n0\n%%EOF\n';
  const preenchimento = total === undefined ? 32 : total - inicio.length - fim.length;
  return Buffer.from(inicio + 'x'.repeat(preenchimento) + fim, 'latin1');
}
