import { randomUUID } from 'node:crypto';

import type { ConsultaAssinaturaProfissional } from '@academia/contracts';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';

import { AppModule } from '../src/app.module';
import { AssinaturaProfissionalService } from '../src/assinatura-profissional/assinatura-profissional.service';
import { OFERTA_ASSINATURA_PROFISSIONAL, PRAZO_TOLERANCIA_DIAS } from '../src/assinatura-profissional/oferta-assinatura-profissional';
import type { EventoCobranca } from '../src/assinatura-profissional/projecao-assinatura';
import { VARIAVEL_LANCAMENTO_PUBLICO } from '../src/assinatura-profissional/transicao-piloto';
import { ConviteAcompanhamentoMailer } from '../src/convites-acompanhamento/convite-acompanhamento.mailer';
import { FilaConviteAcompanhamentoService } from '../src/convites-acompanhamento/fila-convite-acompanhamento.service';
import { FilaConviteAcompanhamentoWorker } from '../src/convites-acompanhamento/fila-convite-acompanhamento.worker';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildValidationPipe } from '../src/validation';

process.env.JWT_ACCESS_SECRET = randomUUID().repeat(2);
process.env.DATABASE_URL ||= 'postgresql://academia:academia@localhost:5433/academia_db';

const api = '/api/v1';
// Curto: a parte local do e-mail (prefixo + UUID da conta) precisa caber em 64 caracteres.
const prefixo = `tp-${randomUUID().slice(0, 8)}`;
const DIA = 24 * 60 * 60 * 1_000;
const MINUTO = 60_000;
const PRAZO = PRAZO_TOLERANCIA_DIAS * DIA;
interface Conta { id: string; email: string; token: string }

describe('Transição do piloto para a oferta pública (PostgreSQL)', () => {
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

  /** Participante do piloto, sem assinatura, com um aluno já ativo. */
  async function cenario() {
    const [personal, aluno, novoAluno] = await Promise.all([criarConta('Personal', true), criarConta('Aluno'), criarConta('Novo aluno')]);
    return { personal, aluno, novoAluno, vinculo: await criarVinculo(personal, aluno) };
  }

  /** Configura o lançamento público ocorrido há `ms` (negativo: ainda por vir) e devolve o instante. */
  function lancadoHa(ms: number): Date {
    const lancamento = new Date(Date.now() - ms);
    process.env[VARIAVEL_LANCAMENTO_PUBLICO] = lancamento.toISOString();
    return lancamento;
  }
  const semLancamento = () => { delete process.env[VARIAVEL_LANCAMENTO_PUBLICO]; };

  /** A contratação chega como evento do provedor de cobrança: vigência de 30 dias a partir de agora. */
  async function contratar(conta: Conta): Promise<Date> {
    const inicio = new Date(Date.now() - MINUTO);
    const fim = new Date(inicio.getTime() + 30 * DIA);
    const ativacao: EventoCobranca = {
      provedor: 'teste', eventoId: randomUUID(), userId: conta.id, tipo: 'ATIVACAO', ocorridoEm: inicio, vigenciaInicio: inicio, vigenciaFim: fim,
    };
    await assinatura.processarEventos([ativacao]);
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
    semLancamento();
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

  beforeEach(() => {
    semLancamento();
    enviarConvite.mockReset().mockResolvedValue(true);
  });

  afterAll(async () => {
    semLancamento();
    await prisma?.exercise.deleteMany({ where: { id: { startsWith: prefixo } } });
    await prisma?.user.deleteMany({ where: { email: { startsWith: prefixo } } });
    await app?.close();
  });

  /** Atendimento manual completo aos alunos já ativos: mensagens das duas partes, avaliação e ficha. */
  async function atendeAlunosAtuais(personal: Conta, aluno: Conta, vinculo: string) {
    await post(personal, chat('personal', vinculo), mensagem('Segue o treino')).expect(200);
    await post(aluno, chat('aluno', vinculo), mensagem('Obrigado')).expect(200);
    const pagina = (await get(aluno, chat('aluno', vinculo)).expect(200)).body;
    expect(pagina).toMatchObject({ podeEnviar: true });
    expect(pagina).not.toHaveProperty('motivoSomenteLeitura');
    await put(personal, avaliacao(vinculo), { data: '2026-12-01' }).expect(200);
    await post(personal, '/prescricoes', ficha(vinculo)).expect(200);
  }

  it('sem data de lançamento, ou antes dela, o piloto continua como hoje', async () => {
    const { personal, aluno, novoAluno, vinculo } = await cenario();
    for (const preparar of [semLancamento, () => lancadoHa(-DIA)]) {
      preparar();
      const consulta = await consultar(personal);
      expect(consulta).toMatchObject({ estado: 'sem-assinatura' });
      for (const campo of ['acesso', 'toleranciaFim', 'transicaoPiloto']) expect(consulta).not.toHaveProperty(campo);
      await atendeAlunosAtuais(personal, aluno, vinculo);
    }
    const credencial = await convidar(personal, novoAluno);
    await post(novoAluno, '/convites-acompanhamento/aceitar', { token: credencial }).expect(200)
      .expect(({ body }) => expect(body.estado).toBe('aceito'));
    expect(await vinculosAtivos(personal)).toBe(2);
  });

  it('no sétimo dia após o lançamento o participante atende os alunos já ativos; novos vínculos exigem a contratação', async () => {
    const { personal, aluno, novoAluno, vinculo } = await cenario();
    const emitidoAntes = await convidar(personal, novoAluno);
    // Faltando um minuto para o fim do sétimo dia.
    const lancamento = lancadoHa(PRAZO - MINUTO);

    expect(await consultar(personal)).toMatchObject({
      estado: 'sem-assinatura', acesso: 'em-tolerancia', transicaoPiloto: true,
      toleranciaFim: new Date(lancamento.getTime() + PRAZO).toISOString(), vinculosAtivos: 1,
    });
    await atendeAlunosAtuais(personal, aluno, vinculo);

    await post(personal, '/convites-acompanhamento', { email: novoAluno.email }).expect(403).expect(({ body }) => {
      expect(body).toEqual(suspensa('ASSINATURA_EXIGE_RENOVACAO'));
      expect(body.message).toMatch(/contrata/);
      expect(body.message).not.toMatch(/venc|renov/i);
    });
    expect(enviarConvite).toHaveBeenCalledTimes(1);
    // Para o aluno convidado a recusa é neutra: nada sobre o piloto ou a assinatura do personal.
    for (const rota of ['consultar', 'aceitar']) {
      await post(novoAluno, `/convites-acompanhamento/${rota}`, { token: emitidoAntes }).expect(200, { estado: 'personal-indisponivel' });
    }
    expect(await vinculosAtivos(personal)).toBe(1);
  });

  it('na transição a fila não promove o aceite que aguardava vaga; a contratação o promove', async () => {
    const { personal, novoAluno } = await cenario();
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { limiteAlunosAtivos: 1 } });
    const credencial = await convidar(personal, novoAluno);
    await post(novoAluno, '/convites-acompanhamento/aceitar', { token: credencial }).expect(200)
      .expect(({ body }) => expect(body.estado).toBe('aguardando-vaga'));
    lancadoHa(DIA);
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { limiteAlunosAtivos: 5 } });
    await app.get(FilaConviteAcompanhamentoService).reconciliar(personal.id);
    expect(await vinculosAtivos(personal)).toBe(1);

    await contratar(personal);
    expect(await vinculosAtivos(personal)).toBe(2);
  });

  it('no oitavo dia os vínculos passam para modo de consulta até a assinatura ser ativada', async () => {
    const { personal, aluno, novoAluno, vinculo } = await cenario();
    const publicada = ficha(vinculo);
    await post(personal, '/prescricoes', publicada).expect(200);
    await post(personal, chat('personal', vinculo), mensagem('Mensagem anterior')).expect(200);
    const doAluno = (await post(aluno, chat('aluno', vinculo), mensagem('Resposta anterior')).expect(200)).body;
    const emitidoAntes = await convidar(personal, novoAluno);
    // Dois segundos depois do fim do sétimo dia.
    const lancamento = lancadoHa(PRAZO + 2_000);

    expect(await consultar(personal)).toMatchObject({
      estado: 'sem-assinatura', acesso: 'em-consulta', transicaoPiloto: true,
      toleranciaFim: new Date(lancamento.getTime() + PRAZO).toISOString(), vinculosAtivos: 1,
    });

    const emConsulta = suspensa('ASSINATURA_EM_CONSULTA');
    await post(personal, chat('personal', vinculo), mensagem('Bloqueada')).expect(403).expect(({ body }) => {
      expect(body).toEqual(emConsulta);
      expect(body.message).not.toMatch(/venc|renov/i);
    });
    // O aluno recebe recusa NEUTRA, ao enviar e ao remover: nada sobre o piloto nem sobre a assinatura do personal.
    const somenteLeitura = { statusCode: 403, code: 'CONVERSA_SOMENTE_LEITURA', message: 'A conversa está disponível somente para leitura.' };
    await post(aluno, chat('aluno', vinculo), mensagem('Bloqueada')).expect(403).expect(({ body }) => expect(body).toEqual(somenteLeitura));
    await del(aluno, `${chat('aluno', vinculo)}/mensagens/${doAluno.id}`).expect(403).expect(({ body }) => expect(body).toEqual(somenteLeitura));
    await post(personal, '/prescricoes', ficha(vinculo)).expect(403).expect(({ body }) => expect(body).toEqual(emConsulta));
    await put(personal, avaliacao(vinculo), { data: '2026-12-02' }).expect(403).expect(({ body }) => expect(body).toEqual(emConsulta));
    await post(personal, '/convites-acompanhamento', { email: novoAluno.email }).expect(403).expect(({ body }) => expect(body).toEqual(emConsulta));
    await post(novoAluno, '/convites-acompanhamento/aceitar', { token: emitidoAntes }).expect(200, { estado: 'personal-indisponivel' });
    expect(await prisma.mensagemAcompanhamento.count({ where: { vinculoId: vinculo, removidaEm: null } })).toBe(2);
    expect(await prisma.prescricao.count({ where: { vinculoId: vinculo } })).toBe(1);
    // O vínculo não é encerrado: fica em consulta.
    expect(await vinculosAtivos(personal)).toBe(1);

    // Leitura preservada; cada parte vê o seu motivo e o do aluno não revela piloto nem assinatura.
    const motivos = [[personal, 'personal', 'TRANSICAO_PILOTO_EM_CONSULTA'], [aluno, 'aluno', 'CONVERSA_SOMENTE_LEITURA']] as const;
    for (const [conta, papel, motivoSomenteLeitura] of motivos) {
      const { body } = await get(conta, chat(papel, vinculo)).expect(200);
      expect(body).toMatchObject({ estado: 'ativo', podeEnviar: false, motivoSomenteLeitura });
      expect(body.mensagens.map(({ texto }: { texto: string }) => texto).sort()).toEqual(['Mensagem anterior', 'Resposta anterior']);
    }
    expect(JSON.stringify((await get(aluno, chat('aluno', vinculo)).expect(200)).body)).not.toMatch(/assinatura|piloto|contrat|lan[cç]amento/i);
    await get(personal, `/prescricoes/vinculos/${vinculo}`).expect(200).expect(({ body }) => expect(body).toHaveLength(1));
    await get(personal, '/vinculos-acompanhamento/personal').expect(200).expect(({ body }) => expect(body).toHaveLength(1));

    // O aluno segue usando a ficha recebida e registrando treinos.
    await get(aluno, '/prescricoes').expect(200).expect(({ body }) => expect(body).toHaveLength(1));
    const sessao = randomUUID();
    await post(aluno, `/prescricoes/${publicada.id}/sessoes`, { id: sessao }).expect(200);
    await post(aluno, `/prescricoes/sessoes/${sessao}/concluir`, { registros: [{ exercicioId: exercicio, repeticoes: 8 }] }).expect(200);
  });

  it('a contratação restabelece o atendimento com a habilitação e a capacidade vigentes', async () => {
    const { personal, aluno, novoAluno, vinculo } = await cenario();
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { limiteAlunosAtivos: 1 } });
    const emitidoAntes = await convidar(personal, novoAluno);
    lancadoHa(PRAZO + DIA);
    await post(personal, chat('personal', vinculo), mensagem('Bloqueada')).expect(403);

    const fim = await contratar(personal);

    const consulta = await consultar(personal);
    expect(consulta).toMatchObject({
      estado: 'ativa', acesso: 'vigente', vigenciaFim: fim.toISOString(),
      toleranciaFim: new Date(fim.getTime() + PRAZO).toISOString(),
      limiteAlunosAtivos: OFERTA_ASSINATURA_PROFISSIONAL.assinatura.vagas,
    });
    expect(consulta).not.toHaveProperty('transicaoPiloto');
    await atendeAlunosAtuais(personal, aluno, vinculo);
    await post(novoAluno, '/convites-acompanhamento/aceitar', { token: emitidoAntes }).expect(200)
      .expect(({ body }) => expect(body.estado).toBe('aceito'));
    expect(await vinculosAtivos(personal)).toBe(2);

    // Habilitação vigente: a assinatura não dispensa a CIP válida — vencida, o atendimento segue recusado.
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { validadeCip: new Date('2020-01-01') } });
    await post(personal, '/prescricoes', ficha(vinculo)).expect(403).expect(({ body }) => expect(body).not.toHaveProperty('code'));
  });

  it('só o participante do piloto sem assinatura entra na transição', async () => {
    const [participante, assinante, revogado, praticante] = await Promise.all([
      criarConta('Participante', true), criarConta('Assinante', true), criarConta('Revogado', true), criarConta('Praticante'),
    ]);
    await prisma.liberacaoPilotoProfissional.updateMany({ where: { userId: revogado.id }, data: { revogadoEm: new Date(), revogadoPor: 'operador-e2e' } });
    await contratar(assinante);
    lancadoHa(PRAZO + DIA);

    expect(await consultar(participante)).toMatchObject({ acesso: 'em-consulta', transicaoPiloto: true });
    const doAssinante = await consultar(assinante);
    expect(doAssinante).toMatchObject({ estado: 'ativa', acesso: 'vigente' });
    expect(doAssinante).not.toHaveProperty('transicaoPiloto');
    for (const conta of [revogado, praticante]) {
      const consulta = await consultar(conta);
      for (const campo of ['acesso', 'toleranciaFim', 'transicaoPiloto']) expect(consulta).not.toHaveProperty(campo);
    }
    // O assinante segue emitindo convites depois do lançamento.
    await convidar(assinante, praticante);
  });
});
