import { randomUUID } from 'node:crypto';

import type { ConsultaAssinaturaProfissional } from '@academia/contracts';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';

import { AppModule } from '../src/app.module';
import { AssinaturaProfissionalService } from '../src/assinatura-profissional/assinatura-profissional.service';
import { OFERTA_ASSINATURA_PROFISSIONAL, PRAZO_TOLERANCIA_DIAS } from '../src/assinatura-profissional/oferta-assinatura-profissional';
import type { EventoCobranca, TipoEventoCobranca } from '../src/assinatura-profissional/projecao-assinatura';
import { ConviteAcompanhamentoMailer } from '../src/convites-acompanhamento/convite-acompanhamento.mailer';
import { FilaConviteAcompanhamentoService } from '../src/convites-acompanhamento/fila-convite-acompanhamento.service';
import { FilaConviteAcompanhamentoWorker } from '../src/convites-acompanhamento/fila-convite-acompanhamento.worker';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildValidationPipe } from '../src/validation';

process.env.JWT_ACCESS_SECRET = randomUUID().repeat(2);
process.env.DATABASE_URL ||= 'postgresql://academia:academia@localhost:5433/academia_db';

const api = '/api/v1';
// Curto: a parte local do e-mail (prefixo + UUID da conta) precisa caber em 64 caracteres.
const prefixo = `tol-${randomUUID().slice(0, 8)}`;
const DIA = 24 * 60 * 60 * 1_000;
const MINUTO = 60_000;
const TOLERANCIA = PRAZO_TOLERANCIA_DIAS * DIA;
interface Conta { id: string; email: string; token: string }

describe('Tolerância e modo de consulta da Assinatura profissional (PostgreSQL)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let assinatura: AssinaturaProfissionalService;
  const exercicio = `${prefixo}-agachamento`;
  const enviarConvite = jest.fn<Promise<boolean>, [string, string]>();

  const http = () => request(app.getHttpServer());
  const get = (conta: Conta, path: string) => http().get(`${api}${path}`).auth(conta.token, { type: 'bearer' });
  const post = (conta: Conta, path: string, body: object = {}) => http().post(`${api}${path}`).auth(conta.token, { type: 'bearer' }).send(body);
  const del = (conta: Conta, path: string) => http().delete(`${api}${path}`).auth(conta.token, { type: 'bearer' });
  const put = (conta: Conta, path: string, body: object) => http().put(`${api}${path}`).auth(conta.token, { type: 'bearer' }).send(body);

  async function criarConta(nome: string, profissional = false): Promise<Conta> {
    const conta = await prisma.user.create({ data: {
      email: `${prefixo}-${randomUUID()}@example.test`, password: randomUUID(), name: nome, emailVerifiedAt: new Date(),
      cadastroProfissional: profissional ? { create: {
        nome: `${nome} CREF`, estado: 'APROVADO', numeroRegistro: '123G', conselhoRegional: 'CREF',
        aprovadoEm: new Date(), revisadoEm: new Date(), revisorId: 'revisor-e2e', validadeCip: new Date('2099-12-31'),
      } } : undefined,
      liberacoesPilotoProfissional: profissional ? { create: { concedidoEm: new Date(), concedidoPor: 'operador-e2e' } } : undefined,
    } });
    const token = app.get(JwtService).sign({ sub: conta.id, email: conta.email }, { secret: process.env.JWT_ACCESS_SECRET });
    return { id: conta.id, email: conta.email, token };
  }

  async function criarVinculo(personal: Conta, aluno: Conta) {
    return (await prisma.vinculoAcompanhamento.create({ data: { personalId: personal.id, alunoId: aluno.id, iniciadoEm: new Date() } })).id;
  }

  /** Personal habilitado no piloto, com um aluno já vinculado. */
  async function cenario() {
    const [personal, aluno, novoAluno] = await Promise.all([criarConta('Personal', true), criarConta('Aluno'), criarConta('Novo aluno')]);
    return { personal, aluno, novoAluno, vinculo: await criarVinculo(personal, aluno) };
  }

  function evento(conta: Conta, tipo: TipoEventoCobranca, ocorridoEm: Date, vigencia: (Date | null)[] = []): EventoCobranca {
    return {
      provedor: 'teste', eventoId: randomUUID(), userId: conta.id, tipo, ocorridoEm,
      vigenciaInicio: vigencia[0] ?? null, vigenciaFim: vigencia[1] ?? null,
    };
  }

  /** Assinatura cuja vigência terminou há `ms`; devolve o fim da vigência gravado. */
  async function assinaturaVencidaHa(personal: Conta, ms: number): Promise<Date> {
    const fim = new Date(Date.now() - ms);
    const inicio = new Date(fim.getTime() - 30 * DIA);
    await assinatura.processarEventos([evento(personal, 'ATIVACAO', inicio, [inicio, fim])]);
    return fim;
  }

  async function consultar(conta: Conta): Promise<ConsultaAssinaturaProfissional> {
    return (await get(conta, '/assinatura-profissional').expect(200)).body;
  }

  /** Emite o convite pela rota e devolve a credencial entregue ao mailer. */
  async function convidar(personal: Conta, aluno: Conta): Promise<string> {
    await post(personal, '/convites-acompanhamento', { email: aluno.email }).expect(200, { estado: 'enviado' });
    return [...enviarConvite.mock.calls].reverse().find(([para]) => para === aluno.email)![1];
  }

  const mensagem = (texto: string) => ({ tentativaId: randomUUID(), texto });
  const chat = (papel: 'personal' | 'aluno', vinculo: string) => `/chat-acompanhamento/${papel}/${vinculo}`;
  const avaliacao = (vinculo: string) => `/avaliacoes/vinculos/${vinculo}/${randomUUID()}`;
  const ficha = (vinculo: string) => ({ id: randomUUID(), vinculoId: vinculo, nome: 'Ficha A', exercicioIds: [exercicio] });
  const suspensa = (code: string) => ({ statusCode: 403, code, message: expect.any(String) });
  const vinculosAtivos = (personal: Conta) => prisma.vinculoAcompanhamento.count({ where: { personalId: personal.id, encerradoEm: null } });

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ConviteAcompanhamentoMailer).useValue({ send: enviarConvite })
      .overrideProvider(FilaConviteAcompanhamentoWorker).useValue({})
      .compile();
    app = modulo.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(buildValidationPipe());
    await app.init();
    prisma = app.get(PrismaService);
    assinatura = app.get(AssinaturaProfissionalService);
    await prisma.exercise.create({ data: {
      id: exercicio, name: `${prefixo} Agachamento`, normalizedName: `${prefixo} agachamento`,
      category: 'Teste', groupMuscle: 'Teste', createdAt: '2026-01-01', updatedAt: '2026-01-01', isCustom: false,
    } });
  });

  beforeEach(() => { enviarConvite.mockReset().mockResolvedValue(true); });

  afterAll(async () => {
    await prisma?.exercise.deleteMany({ where: { id: { startsWith: prefixo } } });
    await prisma?.user.deleteMany({ where: { email: { startsWith: prefixo } } });
    await app?.close();
  });

  it('profissional do piloto que nunca assinou não entra em tolerância nem em consulta', async () => {
    const { personal, aluno, novoAluno, vinculo } = await cenario();
    // Evento avulso de expiração, sem nenhuma ativação: cria a projeção, mas nunca houve vigência.
    await assinatura.processarEventos([evento(personal, 'EXPIRACAO', new Date(Date.now() - 400 * DIA))]);

    const consulta = await consultar(personal);
    expect(consulta).not.toHaveProperty('acesso');
    expect(consulta).not.toHaveProperty('toleranciaFim');
    await post(personal, chat('personal', vinculo), mensagem('Segue o treino')).expect(200);
    await post(aluno, chat('aluno', vinculo), mensagem('Obrigado')).expect(200);
    await put(personal, avaliacao(vinculo), { data: '2026-12-01' }).expect(200);
    await post(personal, '/prescricoes', ficha(vinculo)).expect(200);
    const credencial = await convidar(personal, novoAluno);
    await post(novoAluno, '/convites-acompanhamento/aceitar', { token: credencial }).expect(200)
      .expect(({ body }) => expect(body.estado).toBe('aceito'));
    expect(await vinculosAtivos(personal)).toBe(2);
  });

  it('no dia 7 da tolerância o personal atende os alunos atuais, mas novos vínculos exigem renovação', async () => {
    const { personal, aluno, novoAluno, vinculo } = await cenario();
    const emitidoAntes = await convidar(personal, novoAluno);
    // Faltando um minuto para o fim do sétimo dia.
    const fim = await assinaturaVencidaHa(personal, TOLERANCIA - MINUTO);

    expect(await consultar(personal)).toMatchObject({
      estado: 'expirada', acesso: 'em-tolerancia', vigenciaFim: fim.toISOString(),
      toleranciaFim: new Date(fim.getTime() + TOLERANCIA).toISOString(),
    });
    await post(personal, chat('personal', vinculo), mensagem('Segue o treino')).expect(200);
    await post(aluno, chat('aluno', vinculo), mensagem('Obrigado')).expect(200);
    const pagina = (await get(personal, chat('personal', vinculo)).expect(200)).body;
    expect(pagina).toMatchObject({ podeEnviar: true });
    expect(pagina).not.toHaveProperty('motivoSomenteLeitura');
    await put(personal, avaliacao(vinculo), { data: '2026-12-01' }).expect(200);
    await post(personal, '/prescricoes', ficha(vinculo)).expect(200);

    await post(personal, '/convites-acompanhamento', { email: novoAluno.email }).expect(403)
      .expect(({ body }) => expect(body).toEqual(suspensa('ASSINATURA_EXIGE_RENOVACAO')));
    expect(enviarConvite).toHaveBeenCalledTimes(1);
    await post(novoAluno, '/convites-acompanhamento/consultar', { token: emitidoAntes }).expect(200, { estado: 'personal-indisponivel' });
    await post(novoAluno, '/convites-acompanhamento/aceitar', { token: emitidoAntes }).expect(200, { estado: 'personal-indisponivel' });
    expect(await vinculosAtivos(personal)).toBe(1);
  });

  it('no prazo de tolerância a fila não promove o aceite que aguardava vaga', async () => {
    const { personal, novoAluno } = await cenario();
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { limiteAlunosAtivos: 1 } });
    const credencial = await convidar(personal, novoAluno);
    await post(novoAluno, '/convites-acompanhamento/aceitar', { token: credencial }).expect(200)
      .expect(({ body }) => expect(body.estado).toBe('aguardando-vaga'));
    // A vaga abre (limite maior), mas a assinatura está no prazo de tolerância.
    await assinaturaVencidaHa(personal, DIA);
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { limiteAlunosAtivos: 5 } });
    await app.get(FilaConviteAcompanhamentoService).reconciliar(personal.id);
    expect(await vinculosAtivos(personal)).toBe(1);

    // A renovação reabre os novos vínculos: a mesma espera é promovida.
    await assinatura.processarEventos([evento(personal, 'RENOVACAO', new Date(), [new Date(Date.now() - MINUTO), new Date(Date.now() + 30 * DIA)])]);
    await app.get(FilaConviteAcompanhamentoService).reconciliar(personal.id);
    expect(await vinculosAtivos(personal)).toBe(2);
  });

  it('no prazo de tolerância, par que já tem vínculo ativo não conta como vínculo novo (prévia, aceite e fila)', async () => {
    const { personal, novoAluno } = await cenario();
    const outro = await criarConta('Outro aluno');
    // Convite síncrono e espera por vaga emitidos antes do vencimento; depois os dois pares ganham vínculo ativo.
    const credencial = await convidar(personal, novoAluno);
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { limiteAlunosAtivos: 1 } });
    const credencialEspera = await convidar(personal, outro);
    await post(outro, '/convites-acompanhamento/aceitar', { token: credencialEspera }).expect(200)
      .expect(({ body }) => expect(body.estado).toBe('aguardando-vaga'));
    const vinculoNovoAluno = await criarVinculo(personal, novoAluno);
    const vinculoOutro = await criarVinculo(personal, outro);
    await assinaturaVencidaHa(personal, DIA);

    // A prévia concorda com o aceite.
    await post(novoAluno, '/convites-acompanhamento/consultar', { token: credencial }).expect(200)
      .expect(({ body }) => expect(body.estado).toBe('disponivel'));
    await post(novoAluno, '/convites-acompanhamento/aceitar', { token: credencial }).expect(200, { estado: 'aceito', vinculoId: vinculoNovoAluno });

    // A reconciliação associa a espera ao vínculo que já existe, em vez de parar em "indisponível".
    await app.get(FilaConviteAcompanhamentoService).reconciliar(personal.id);
    const espera = await prisma.conviteAcompanhamento.findFirstOrThrow({ where: { personalId: personal.id, email: outro.email } });
    expect(espera).toMatchObject({ vinculoId: vinculoOutro, aceiteAguardandoVagaEm: null });
    expect(await vinculosAtivos(personal)).toBe(3);
  });

  it('no dia 8 a área profissional entra em consulta: leitura mantida, operações suspensas com erro tipado', async () => {
    const { personal, aluno, novoAluno, vinculo } = await cenario();
    // Ficha, avaliação e conversa anteriores ao vencimento.
    const publicada = ficha(vinculo);
    await post(personal, '/prescricoes', publicada).expect(200);
    const avaliacaoAnterior = avaliacao(vinculo);
    await put(personal, avaliacaoAnterior, { data: '2026-12-01' }).expect(200);
    await post(personal, chat('personal', vinculo), mensagem('Mensagem anterior')).expect(200);
    const doAluno = (await post(aluno, chat('aluno', vinculo), mensagem('Resposta anterior')).expect(200)).body;
    const emitidoAntes = await convidar(personal, novoAluno);
    // Dois segundos depois do fim do sétimo dia.
    const fim = await assinaturaVencidaHa(personal, TOLERANCIA + 2_000);

    expect(await consultar(personal)).toMatchObject({
      estado: 'expirada', acesso: 'em-consulta', toleranciaFim: new Date(fim.getTime() + TOLERANCIA).toISOString(),
      limiteAlunosAtivos: OFERTA_ASSINATURA_PROFISSIONAL.assinatura.vagas, vinculosAtivos: 1,
    });

    // Suspensos: mensagens (das duas partes), fichas, avaliações e novos vínculos.
    const emConsulta = suspensa('ASSINATURA_EM_CONSULTA');
    await post(personal, chat('personal', vinculo), mensagem('Bloqueada')).expect(403).expect(({ body }) => expect(body).toEqual(emConsulta));
    // O aluno recebe recusa NEUTRA, ao enviar e ao remover: nada sobre a assinatura do personal.
    const somenteLeitura = { statusCode: 403, code: 'CONVERSA_SOMENTE_LEITURA', message: 'A conversa está disponível somente para leitura.' };
    await post(aluno, chat('aluno', vinculo), mensagem('Bloqueada')).expect(403).expect(({ body }) => expect(body).toEqual(somenteLeitura));
    await del(aluno, `${chat('aluno', vinculo)}/mensagens/${doAluno.id}`).expect(403).expect(({ body }) => expect(body).toEqual(somenteLeitura));
    await post(personal, '/prescricoes', ficha(vinculo)).expect(403).expect(({ body }) => expect(body).toEqual(emConsulta));
    await post(personal, `/prescricoes/${publicada.id}/versoes`, { versaoBase: 1, nome: 'Ficha B', exercicioIds: [exercicio] }).expect(403);
    await put(personal, avaliacao(vinculo), { data: '2026-12-02' }).expect(403).expect(({ body }) => expect(body).toEqual(emConsulta));
    await put(personal, avaliacaoAnterior, { data: '2026-12-03' }).expect(403);
    await post(personal, '/convites-acompanhamento', { email: novoAluno.email }).expect(403).expect(({ body }) => expect(body).toEqual(emConsulta));
    await post(novoAluno, '/convites-acompanhamento/aceitar', { token: emitidoAntes }).expect(200, { estado: 'personal-indisponivel' });
    expect(await prisma.mensagemAcompanhamento.count({ where: { vinculoId: vinculo, removidaEm: null } })).toBe(2);
    expect(await prisma.prescricao.count({ where: { vinculoId: vinculo } })).toBe(1);
    expect(await vinculosAtivos(personal)).toBe(1);

    // Consulta: o personal lê os dados já permitidos e ambos leem a conversa.
    // Cada parte vê o seu motivo: o do aluno não revela a assinatura.
    const motivos = [[personal, 'personal', 'ASSINATURA_EM_CONSULTA'], [aluno, 'aluno', 'CONVERSA_SOMENTE_LEITURA']] as const;
    for (const [conta, papel, motivoSomenteLeitura] of motivos) {
      const { body } = await get(conta, chat(papel, vinculo)).expect(200);
      expect(body).toMatchObject({ estado: 'ativo', podeEnviar: false, motivoSomenteLeitura });
      expect(body.mensagens.map(({ texto }: { texto: string }) => texto).sort()).toEqual(['Mensagem anterior', 'Resposta anterior']);
    }
    expect(JSON.stringify((await get(aluno, chat('aluno', vinculo)).expect(200)).body)).not.toMatch(/assinatura/i);
    await get(personal, `/avaliacoes/vinculos/${vinculo}/consulta/personal`).expect(200)
      .expect(({ body }) => expect(body).toHaveLength(1));
    await get(personal, `/prescricoes/vinculos/${vinculo}`).expect(200).expect(({ body }) => expect(body).toHaveLength(1));
    await get(personal, `/prescricoes/vinculos/${vinculo}/resumo`).expect(200);
    await get(personal, '/vinculos-acompanhamento/personal').expect(200).expect(({ body }) => expect(body).toHaveLength(1));

    // O aluno segue usando a ficha recebida e registrando treinos.
    await get(aluno, '/prescricoes').expect(200).expect(({ body }) => expect(body).toHaveLength(1));
    const sessao = randomUUID();
    await post(aluno, `/prescricoes/${publicada.id}/sessoes`, { id: sessao }).expect(200);
    await post(aluno, `/prescricoes/sessoes/${sessao}/concluir`, { registros: [{ exercicioId: exercicio, repeticoes: 8 }] }).expect(200);
  });

  it('a renovação restabelece o atendimento e os novos vínculos com a capacidade vigente', async () => {
    const { personal, aluno, novoAluno, vinculo } = await cenario();
    const emitidoAntes = await convidar(personal, novoAluno);
    await assinaturaVencidaHa(personal, TOLERANCIA + DIA);
    await post(personal, chat('personal', vinculo), mensagem('Bloqueada')).expect(403);

    const inicio = new Date(Date.now() - MINUTO);
    const fim = new Date(Date.now() + 30 * DIA);
    await assinatura.processarEventos([evento(personal, 'RENOVACAO', inicio, [inicio, fim])]);

    expect(await consultar(personal)).toMatchObject({
      estado: 'ativa', acesso: 'vigente', vigenciaFim: fim.toISOString(),
      toleranciaFim: new Date(fim.getTime() + TOLERANCIA).toISOString(),
      limiteAlunosAtivos: OFERTA_ASSINATURA_PROFISSIONAL.assinatura.vagas,
    });
    await post(personal, chat('personal', vinculo), mensagem('De volta')).expect(200);
    await post(aluno, chat('aluno', vinculo), mensagem('Que bom')).expect(200);
    const pagina = (await get(aluno, chat('aluno', vinculo)).expect(200)).body;
    expect(pagina).toMatchObject({ podeEnviar: true });
    expect(pagina).not.toHaveProperty('motivoSomenteLeitura');
    await put(personal, avaliacao(vinculo), { data: '2026-12-04' }).expect(200);
    await post(personal, '/prescricoes', ficha(vinculo)).expect(200);
    await post(novoAluno, '/convites-acompanhamento/aceitar', { token: emitidoAntes }).expect(200)
      .expect(({ body }) => expect(body.estado).toBe('aceito'));
    expect(await vinculosAtivos(personal)).toBe(2);
    await convidar(personal, await criarConta('Outro aluno'));
  });
});
