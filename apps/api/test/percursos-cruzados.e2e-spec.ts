import { createHash, randomBytes, randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';

import { AppModule } from '../src/app.module';
import { PushNotificacoesService, type PushTransport } from '../src/chat-acompanhamento/push-notificacoes.service';
import { FilaConviteAcompanhamentoWorker } from '../src/convites-acompanhamento/fila-convite-acompanhamento.worker';
import { PilotoProfissionalService } from '../src/piloto-profissional/piloto-profissional.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildValidationPipe } from '../src/validation';
import { VinculoAcompanhamentoPolicy } from '../src/vinculos-acompanhamento/vinculo-acompanhamento.policy';

// Percursos cruzados da integração de dezembro (macro, Parte A, item 9): cada teste atravessa
// várias issues (#94, #95, #96, #98-#102, #107) no mesmo aluno, sem mocks de serviço.
process.env.JWT_ACCESS_SECRET = 'percursos-cruzados-e2e-' + 'x'.repeat(32);
process.env.DATABASE_URL ||= 'postgresql://postgres@127.0.0.1:55620/percursos_cruzados';

const api = '/api/v1';
const vinculos = `${api}/vinculos-acompanhamento`;
const convites = `${api}/convites-acompanhamento`;
const chat = `${api}/chat-acompanhamento`;
const prefixo = `cruzados-${randomUUID()}`;
const dia = 86_400_000;
// Fixture inventada: PNG 1x1.
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/s2cAAAAASUVORK5CYII=', 'base64');
const cargaGenerica = { body: 'Nova mensagem', data: { type: 'chat-message' }, ttl: 60, channelId: 'chat-message' };
interface Conta { id: string; email: string; token: string }

function binario(resposta: request.Response, callback: (erro: Error | null, corpo: Buffer) => void) {
  const fluxo = resposta as unknown as NodeJS.ReadableStream;
  const partes: Buffer[] = [];
  fluxo.on('data', (parte: Buffer) => partes.push(Buffer.from(parte)));
  fluxo.on('end', () => callback(null, Buffer.concat(partes)));
}

describe('Percursos cruzados da integração de dezembro (PostgreSQL descartável)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const http = () => request(app.getHttpServer());
  const get = (conta: Conta, path: string) => http().get(path).auth(conta.token, { type: 'bearer' });
  const post = (conta: Conta, path: string, body: object = {}) => http().post(path).auth(conta.token, { type: 'bearer' }).send(body);
  const put = (conta: Conta, path: string, body: object = {}) => http().put(path).auth(conta.token, { type: 'bearer' }).send(body);
  const del = (conta: Conta, path: string) => http().delete(path).auth(conta.token, { type: 'bearer' });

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

  const vincular = async (personal: Conta, aluno: Conta, encerradoEm: Date | null = null) =>
    (await prisma.vinculoAcompanhamento.create({ data: {
      personalId: personal.id, alunoId: aluno.id, iniciadoEm: new Date(Date.now() - 30 * dia), encerradoEm,
    } })).id;

  async function sessaoConcluida(vinculoId: string, concluidaEm: string, exercicioId = `exercicio-${randomUUID()}`, cargaKg?: number) {
    const prescricaoId = randomUUID();
    await prisma.prescricao.create({ data: { id: prescricaoId, vinculoId, nomeAutor: 'Autor inventado' } });
    await prisma.versaoPrescricao.create({ data: {
      prescricaoId, numero: 1, nome: 'Ficha inventada',
      exercicios: { create: [{ exercicioId, ordem: 0, nome: 'Agachamento', tipo: 'reps_load' }] },
    } });
    const fim = new Date(concluidaEm);
    return (await prisma.sessaoPrescrita.create({ data: {
      id: randomUUID(), prescricaoId, versao: 1, iniciadaEm: new Date(fim.getTime() - 3_600_000), concluidaEm: fim,
      registros: { create: [{ exercicioId, ordem: 0, repeticoes: 10, cargaKg: cargaKg ?? 30 }] },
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

  async function aceitarComRetorno(aluno: Conta, token: string, quantidadeEsperada: number) {
    const { body: previa } = await post(aluno, `${convites}/consultar`, { token }).expect(200);
    expect(previa.retorno).toMatchObject({ quantidade: quantidadeEsperada });
    const { body } = await post(aluno, `${convites}/aceitar`, {
      token, compartilharSessoesAnteriores: true, impressaoSessoesAnteriores: previa.retorno.impressao,
    }).expect(200);
    return body as { estado: string; vinculoId?: string };
  }

  const sessoesDoPersonal = (personal: Conta, vinculoId: string) =>
    get(personal, `${vinculos}/personal/${vinculoId}/compartilhamentos/sessoes`).expect(200).then(({ body }) => body);
  const idsSessoes = (pagina: { sessoes: { id: string }[] }) => pagina.sessoes.map(({ id }) => id).sort();
  const abrirFoto = (personal: Conta, vinculoId: string, fotoId: string) =>
    get(personal, `${vinculos}/personal/${vinculoId}/compartilhamentos/itens/fotos/${fotoId}`).buffer(true).parse(binario);
  const lerAvaliacao = (personal: Conta, vinculoId: string, avaliacaoId: string) =>
    get(personal, `${vinculos}/personal/${vinculoId}/compartilhamentos/itens/avaliacoes/${avaliacaoId}`);
  const item = (aluno: Conta, vinculoId: string, tipo: 'foto' | 'avaliacao', id: string) =>
    `${vinculos}/aluno/${vinculoId}/compartilhamentos/itens/${tipo}/${id}`;

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(FilaConviteAcompanhamentoWorker).useValue({})
      .compile();
    app = modulo.createNestApplication();
    app.useGlobalPipes(buildValidationPipe());
    app.setGlobalPrefix('api/v1');
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await prisma?.user.deleteMany({ where: { email: { startsWith: prefixo } } });
    await app?.close();
  });

  it('aluno com A encerrado e B ativo: período e itens para B, retorno para A, e cada revogação só afeta a própria concessão', async () => {
    const personalA = await criarConta('Personal A', true);
    const personalB = await criarConta('Personal B', true);
    const aluno = await criarConta('Aluna dois vínculos');

    // Vínculo com A: sessão concluída e avaliação publicada com foto, depois encerrado pela aluna (HTTP).
    const vinculoA = await vincular(personalA, aluno);
    const sessaoA = await sessaoConcluida(vinculoA, '2026-08-10T10:00:00Z');
    const avaliacaoId = randomUUID();
    const rotaAvaliacao = `${api}/avaliacoes/vinculos/${vinculoA}/${avaliacaoId}`;
    await put(personalA, rotaAvaliacao, { data: '2026-08-11', objetivos: 'Objetivo inventado', pesoKg: 70 }).expect(200);
    const { body: foto } = await http().post(`${rotaAvaliacao}/fotos`).auth(personalA.token, { type: 'bearer' })
      .attach('foto', png, { filename: 'inventada.png', contentType: 'image/png' }).expect(200);
    await post(personalA, `${rotaAvaliacao}/publicar`).expect(200);
    await post(aluno, `${vinculos}/aluno/${vinculoA}/encerrar`).expect(200);

    // B ativo: período (#94) e itens (#95).
    const vinculoB = await vincular(personalB, aluno);
    await put(aluno, `${vinculos}/aluno/${vinculoB}/compartilhamentos/sessoes`, { inicio: '2026-08-01', fim: '2026-08-31', fuso: 'UTC' }).expect(200);
    await put(aluno, item(aluno, vinculoB, 'foto', foto.id)).expect(200);
    await put(aluno, item(aluno, vinculoB, 'avaliacao', avaliacaoId), { revisao: 1 }).expect(200);
    expect(idsSessoes(await sessoesDoPersonal(personalB, vinculoB))).toEqual([sessaoA]);
    expect((await abrirFoto(personalB, vinculoB, foto.id).expect(200)).body).toEqual(png);
    await lerAvaliacao(personalB, vinculoB, avaliacaoId).expect(200);

    // Retorno para A (#96) com a sessão anterior, e a mesma foto concedida também ao vínculo novo.
    const aceito = await aceitarComRetorno(aluno, await convite(personalA, aluno), 1);
    expect(aceito.estado).toBe('aceito');
    const vinculoA2 = aceito.vinculoId!;
    expect(vinculoA2).not.toBe(vinculoA);
    expect(await sessoesDoPersonal(personalA, vinculoA2)).toMatchObject({ autorizado: true, periodo: null, retorno: { quantidade: 1 } });
    expect(idsSessoes(await sessoesDoPersonal(personalA, vinculoA2))).toEqual([sessaoA]);
    await put(aluno, item(aluno, vinculoA2, 'foto', foto.id)).expect(200);
    await abrirFoto(personalA, vinculoA2, foto.id).expect(200);
    // Nada do que foi concedido a B aparece para A, e vice-versa.
    await lerAvaliacao(personalA, vinculoA2, avaliacaoId).expect(404);
    await get(personalA, `${vinculos}/personal/${vinculoB}/compartilhamentos/sessoes`).expect(404);
    await get(personalB, `${vinculos}/personal/${vinculoA2}/compartilhamentos/sessoes`).expect(404);

    // 1) Revogar o retorno de A não toca o período nem os itens de B, nem o item de A.
    await del(aluno, `${vinculos}/aluno/${vinculoA2}/compartilhamentos/retorno`).expect(200);
    expect(await sessoesDoPersonal(personalA, vinculoA2)).toMatchObject({ autorizado: false, sessoes: [] });
    expect(idsSessoes(await sessoesDoPersonal(personalB, vinculoB))).toEqual([sessaoA]);
    await abrirFoto(personalB, vinculoB, foto.id).expect(200);
    await lerAvaliacao(personalB, vinculoB, avaliacaoId).expect(200);
    await abrirFoto(personalA, vinculoA2, foto.id).expect(200);

    // 2) Revogar o período de B não toca os itens de B nem o item de A.
    await del(aluno, `${vinculos}/aluno/${vinculoB}/compartilhamentos/sessoes`).expect(200);
    expect(await sessoesDoPersonal(personalB, vinculoB)).toMatchObject({ autorizado: false, sessoes: [] });
    await abrirFoto(personalB, vinculoB, foto.id).expect(200);
    await lerAvaliacao(personalB, vinculoB, avaliacaoId).expect(200);
    await abrirFoto(personalA, vinculoA2, foto.id).expect(200);

    // 3) Revogar a foto em B não toca a avaliação de B nem a mesma foto concedida a A.
    await del(aluno, item(aluno, vinculoB, 'foto', foto.id)).expect(200);
    await abrirFoto(personalB, vinculoB, foto.id).expect(404);
    await lerAvaliacao(personalB, vinculoB, avaliacaoId).expect(200);
    await abrirFoto(personalA, vinculoA2, foto.id).expect(200);

    // 4) Revogar a foto em A deixa A sem itens; a avaliação de B segue.
    await del(aluno, item(aluno, vinculoA2, 'foto', foto.id)).expect(200);
    await abrirFoto(personalA, vinculoA2, foto.id).expect(404);
    await lerAvaliacao(personalB, vinculoB, avaliacaoId).expect(200);
    expect(await sessoesDoPersonal(personalA, vinculoA2)).toMatchObject({ autorizado: false });
  });

  it('encerramento com peça aceita: aluno revoga depois, personal recebe um aviso único e a fila promove a espera com retorno', async () => {
    const personal = await criarConta('Personal da peça', true);
    const ocupante = await criarConta('Aluna da peça');
    const espera = await criarConta('Aluno em espera com retorno');
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { limiteAlunosAtivos: 1 } });

    // Peça aceita (#101) no vínculo que ocupa a única vaga.
    const vinculo = await vincular(personal, ocupante);
    const exercicioId = `exercicio-peca-${randomUUID()}`;
    await sessaoConcluida(vinculo, '2026-06-02T11:00:00Z', exercicioId, 40);
    await sessaoConcluida(vinculo, '2026-06-09T11:00:00Z', exercicioId, 45);
    const { body: peca } = await post(personal, `${api}/pecas-divulgacao`, {
      vinculoId: vinculo, exercicioId, inicio: '2026-06-01', fim: '2026-06-30', canais: ['Instagram'],
    }).expect(200);
    await post(ocupante, `${api}/pecas-divulgacao/${peca.id}/aceites`, { canais: ['Instagram'] }).expect(200);
    await get(personal, `${api}/pecas-divulgacao/${peca.id}/arquivo?canal=Instagram`).expect(200);

    // Espera (#107) com intenção de retorno (#96): sessão anterior com o mesmo personal.
    const anterior = await vincular(personal, espera, new Date(Date.now() - dia));
    const sessaoAnterior = await sessaoConcluida(anterior, '2026-05-20T10:00:00Z');
    const aguardando = await aceitarComRetorno(espera, await convite(personal, espera), 1);
    expect(aguardando.estado).toBe('aguardando-vaga');

    // Encerramento pela aluna (HTTP): o controller dispara a fila depois do commit.
    await post(ocupante, `${vinculos}/aluno/${vinculo}/encerrar`).expect(200);
    const promovido = await prisma.vinculoAcompanhamento.findFirstOrThrow({ where: { personalId: personal.id, alunoId: espera.id, encerradoEm: null } });
    expect(await sessoesDoPersonal(personal, promovido.id)).toMatchObject({ autorizado: true, retorno: { quantidade: 1 } });
    expect(idsSessoes(await sessoesDoPersonal(personal, promovido.id))).toEqual([sessaoAnterior]);

    // Depois do encerramento a peça aceita continua com o personal e a aluna ainda a vê e revoga (#102).
    await get(personal, `${api}/pecas-divulgacao/${peca.id}/arquivo?canal=Instagram`).expect(200);
    const { body: daAluna } = await get(ocupante, `${api}/pecas-divulgacao/aluno`).expect(200);
    expect(daAluna).toEqual(expect.arrayContaining([expect.objectContaining({ id: peca.id, revogadaEm: null })]));
    const { body: revogada } = await post(ocupante, `${api}/pecas-divulgacao/${peca.id}/revogacao`).expect(200);
    await post(ocupante, `${api}/pecas-divulgacao/${peca.id}/revogacao`).expect(200)
      .expect(({ body }) => expect(body.revogadaEm).toBe(revogada.revogadaEm));
    await get(personal, `${api}/pecas-divulgacao/${peca.id}/arquivo?canal=Instagram`).expect(404);

    // Avisos: um único de revogação e um único de promoção para o personal; nada da peça para a aluna em espera.
    const { body: avisos } = await get(personal, `${convites}/avisos`).expect(200);
    const porEvento = (evento: string) => avisos.filter((aviso: { evento: string }) => aviso.evento === evento);
    expect(porEvento('peca-divulgacao-revogada')).toEqual([expect.objectContaining({ eventoId: peca.id })]);
    expect(porEvento('vinculo-promovido')).toEqual([expect.objectContaining({ eventoId: promovido.id })]);
    const { body: avisosEspera } = await get(espera, `${convites}/avisos`).expect(200);
    expect(avisosEspera).toEqual([expect.objectContaining({ evento: 'vinculo-promovido', eventoId: promovido.id })]);
    await get(ocupante, `${convites}/avisos`).expect(200, []);
  });

  it('chat: anexo, remoção e push genérico único sem vazar notificações nem anexos na troca de conta A→B→A', async () => {
    const personal = await criarConta('Personal do chat', true);
    const outroPersonal = await criarConta('Outro personal do chat', true);
    const contaA = await criarConta('Aluna conta A');
    const contaB = await criarConta('Aluno conta B');
    const vinculoA = await vincular(personal, contaA);
    const vinculoB = await vincular(outroPersonal, contaB);
    const instalacaoId = randomUUID();
    const tokenPush = `ExponentPushToken[${randomUUID().replaceAll('-', '')}]`;
    const registrar = (conta: Conta) => put(conta, `${chat}/dispositivos/${instalacaoId}`, { token: tokenPush }).expect(204);
    const anexo = (conta: Conta, path: string) => http().post(`${chat}${path}/anexos`).auth(conta.token, { type: 'bearer' })
      .field('tentativaId', randomUUID()).attach('arquivo', png, { filename: 'privado-inventado.png', contentType: 'image/png' });
    const baixar = (conta: Conta, path: string, mensagemId: string) =>
      get(conta, `${chat}${path}/mensagens/${mensagemId}/anexo`).buffer(true).parse(binario);

    const enviar = jest.fn().mockResolvedValue({ status: 'ok', ticketId: randomUUID() });
    const fake: PushTransport = { enviar, recibos: jest.fn().mockResolvedValue({}) };
    const processar = async () => {
      const anterior = process.env.CHAT_PUSH_ENABLED;
      process.env.CHAT_PUSH_ENABLED = 'true';
      try {
        await new PushNotificacoesService(prisma, app.get(VinculoAcompanhamentoPolicy), app.get(PilotoProfissionalService), fake).processar();
      } finally {
        if (anterior === undefined) delete process.env.CHAT_PUSH_ENABLED;
        else process.env.CHAT_PUSH_ENABLED = anterior;
      }
    };
    const enviadosAoAparelho = () => enviar.mock.calls.filter(([destino]) => destino === tokenPush).map(([, carga]) => carga);

    // Conta A no aparelho: texto removido antes do processamento não notifica; anexo notifica uma vez, genérico.
    await registrar(contaA);
    const { body: removida } = await post(personal, `${chat}/personal/${vinculoA}`, { tentativaId: randomUUID(), texto: 'Texto privado inventado' }).expect(200);
    await del(personal, `${chat}/personal/${vinculoA}/mensagens/${removida.id}`).expect(200);
    const { body: fotoA } = await anexo(personal, `/personal/${vinculoA}`).expect(200);
    await processar();
    await processar();
    expect(enviadosAoAparelho()).toEqual([cargaGenerica]);

    // Troca para B: nova mensagem para A não chega ao aparelho; a de B chega uma vez; B não abre o anexo de A.
    await registrar(contaB);
    await post(personal, `${chat}/personal/${vinculoA}`, { tentativaId: randomUUID(), texto: 'Para A enquanto o aparelho é de B' }).expect(200);
    await post(outroPersonal, `${chat}/personal/${vinculoB}`, { tentativaId: randomUUID(), texto: 'Para B' }).expect(200);
    await processar();
    expect(enviadosAoAparelho()).toHaveLength(2);
    await baixar(contaB, `/aluno/${vinculoA}`, fotoA.id).expect(404);
    await baixar(contaB, `/aluno/${vinculoB}`, fotoA.id).expect(404);
    await get(contaB, `${chat}/aluno/${vinculoA}`).expect(404);

    // Volta para A: a mensagem de B não é reenviada ao aparelho; A volta a abrir o próprio anexo.
    await registrar(contaA);
    await post(outroPersonal, `${chat}/personal/${vinculoB}`, { tentativaId: randomUUID(), texto: 'Para B com o aparelho de volta em A' }).expect(200);
    await processar();
    await processar();
    const tentativasB = await prisma.pushTentativa.findMany({ where: { instalacaoId, evento: { destinatarioId: contaB.id } } });
    expect(tentativasB).toHaveLength(1);
    expect((await baixar(contaA, `/aluno/${vinculoA}`, fotoA.id).expect(200)).body).toEqual(png);
    // Toda carga que chegou ao aparelho é a genérica: sem texto, nome, vínculo ou arquivo.
    for (const carga of enviadosAoAparelho()) expect(carga).toEqual(cargaGenerica);
    expect(JSON.stringify(enviar.mock.calls)).not.toMatch(/privado|inventado|Para A|Para B|Personal|Aluna|Aluno|png/i);
    // A mensagem para A durante a troca chega no máximo uma vez depois que A volta ao aparelho.
    const tentativasA = await prisma.pushTentativa.findMany({ where: { instalacaoId, evento: { destinatarioId: contaA.id } } });
    expect(new Set(tentativasA.map(({ eventoId }) => eventoId)).size).toBe(tentativasA.length);
  });
});
