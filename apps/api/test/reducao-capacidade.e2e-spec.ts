import { randomUUID } from 'node:crypto';

import type { ConsultaReducaoCapacidade } from '@academia/contracts';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';

import { AppModule } from '../src/app.module';
import { AssinaturaProfissionalService } from '../src/assinatura-profissional/assinatura-profissional.service';
import { BlocosAdicionaisWorker } from '../src/assinatura-profissional/blocos-adicionais.worker';
import { OFERTA_ASSINATURA_PROFISSIONAL } from '../src/assinatura-profissional/oferta-assinatura-profissional';
import type { EventoCobranca } from '../src/assinatura-profissional/projecao-assinatura';
import type { EventoBlocoAdicional, TipoEventoBlocoAdicional } from '../src/assinatura-profissional/projecao-blocos-adicionais';
import { ReducaoCapacidadeService } from '../src/assinatura-profissional/reducao-capacidade.service';
import { ReducaoCapacidadeWorker } from '../src/assinatura-profissional/reducao-capacidade.worker';
import { ConviteAcompanhamentoMailer } from '../src/convites-acompanhamento/convite-acompanhamento.mailer';
import { FilaConviteAcompanhamentoService } from '../src/convites-acompanhamento/fila-convite-acompanhamento.service';
import { FilaConviteAcompanhamentoWorker } from '../src/convites-acompanhamento/fila-convite-acompanhamento.worker';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildValidationPipe } from '../src/validation';

process.env.JWT_ACCESS_SECRET = randomUUID().repeat(2);
process.env.DATABASE_URL ||= 'postgresql://academia:academia@localhost:5433/academia_db';

const api = '/api/v1';
// Curto: a parte local do e-mail (prefixo + UUID) precisa caber em 64 caracteres.
const prefixo = `red-${randomUUID().slice(0, 8)}`;
const DIA = 24 * 60 * 60 * 1_000;
const MINUTO = 60 * 1_000;
const em = (dias: number) => new Date(Date.now() + dias * DIA);
const { assinatura: { vagas }, blocoAdicional: { vagas: vagasDoBloco } } = OFERTA_ASSINATURA_PROFISSIONAL;
interface Conta { id: string; email: string; token: string }
interface Vinculo { id: string; aluno: Conta }

describe('Redução de capacidade e prioridade de reativação (PostgreSQL)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let assinatura: AssinaturaProfissionalService;
  let reducao: ReducaoCapacidadeService;
  let fila: FilaConviteAcompanhamentoService;
  const enviarConvite = jest.fn<Promise<boolean>, [string, string]>();

  const http = () => request(app.getHttpServer());
  const get = (conta: Conta, path: string) => http().get(`${api}${path}`).auth(conta.token, { type: 'bearer' });
  const post = (conta: Conta, path: string, body: object = {}) => http().post(`${api}${path}`).auth(conta.token, { type: 'bearer' }).send(body);
  const put = (conta: Conta, path: string, body: object) => http().put(`${api}${path}`).auth(conta.token, { type: 'bearer' }).send(body);

  async function criarConta(profissional = false): Promise<Conta> {
    const conta = await prisma.user.create({ data: {
      email: `${prefixo}-${randomUUID()}@example.test`, password: randomUUID(), name: 'Conta de teste', emailVerifiedAt: new Date(),
      cadastroProfissional: profissional ? { create: {
        nome: 'Profissional CREF', estado: 'APROVADO', numeroRegistro: '123G', conselhoRegional: 'CREF', limiteAlunosAtivos: 1,
        aprovadoEm: new Date(), revisadoEm: new Date(), revisorId: 'revisor-e2e', validadeCip: new Date('2099-12-31'),
      } } : undefined,
      liberacoesPilotoProfissional: profissional ? { create: { concedidoEm: new Date(), concedidoPor: 'operador-e2e' } } : undefined,
    } });
    const token = app.get(JwtService).sign({ sub: conta.id, email: conta.email }, { secret: process.env.JWT_ACCESS_SECRET });
    return { id: conta.id, email: conta.email, token };
  }

  const ativacao = (conta: Conta): EventoCobranca => ({
    provedor: 'teste', eventoId: randomUUID(), userId: conta.id, tipo: 'ATIVACAO', ocorridoEm: em(-1), vigenciaInicio: em(-1), vigenciaFim: em(29),
  });

  function bloco(conta: Conta, blocoId: string, tipo: TipoEventoBlocoAdicional, ocorridoEm: Date, vigencia: (Date | null)[] = []): EventoBlocoAdicional {
    return {
      provedor: 'teste', eventoId: randomUUID(), userId: conta.id, blocoId, tipo, ocorridoEm,
      vigenciaInicio: vigencia[0] ?? null, vigenciaFim: vigencia[1] ?? null,
    };
  }
  const contratacao = (conta: Conta, blocoId: string, fim = em(29)) => bloco(conta, blocoId, 'CONTRATACAO', em(-1), [em(-1), fim]);
  const expiracao = (conta: Conta, blocoId: string) => bloco(conta, blocoId, 'EXPIRACAO', em(-0.1));

  /**
   * Vínculos criados em ordem de antiguidade: o primeiro devolvido é o mais antigo. A ordem de
   * criação das linhas é embaralhada de propósito, para a antiguidade não coincidir com a inserção.
   */
  async function vincular(personal: Conta, quantidade: number, maisAntigoHaMinutos = 1_000): Promise<Vinculo[]> {
    const alunos = await Promise.all(Array.from({ length: quantidade }, () => criarConta()));
    const dados = alunos.map((aluno, indice) => ({
      id: randomUUID(), personalId: personal.id, alunoId: aluno.id, iniciadoEm: new Date(Date.now() - (maisAntigoHaMinutos - indice) * MINUTO),
    }));
    await prisma.vinculoAcompanhamento.createMany({ data: [...dados].reverse() });
    return dados.map(({ id }, indice) => ({ id, aluno: alunos[indice] }));
  }

  /** Personal com a assinatura vigente e um bloco adicional: limite = vagas da oferta + vagas do bloco. */
  async function assinanteComBloco(): Promise<{ personal: Conta; blocoId: string }> {
    const personal = await criarConta(true);
    const blocoId = randomUUID();
    await assinatura.processarEventos([ativacao(personal)]);
    await assinatura.processarEventosDeBlocos([contratacao(personal, blocoId)]);
    return { personal, blocoId };
  }

  const consultar = async (conta: Conta): Promise<ConsultaReducaoCapacidade> => (await get(conta, '/assinatura-profissional/reducao').expect(200)).body;
  const escolher = (conta: Conta, vinculoIds: string[]) => put(conta, '/assinatura-profissional/reducao/escolha', { vinculoIds });
  const limite = async (conta: Conta) => (await prisma.cadastroProfissional.findUniqueOrThrow({ where: { userId: conta.id } })).limiteAlunosAtivos;
  const emConsulta = async (personal: Conta) => (await prisma.vinculoEmConsulta.findMany({
    where: { personalId: personal.id, vinculo: { encerradoEm: null } }, select: { vinculoId: true },
  })).map(({ vinculoId }) => vinculoId).sort();
  const ativos = (personal: Conta) => prisma.vinculoAcompanhamento.count({ where: { personalId: personal.id, encerradoEm: null, emConsulta: { none: {} } } });
  const ids = (vinculos: Vinculo[]) => vinculos.map(({ id }) => id).sort();
  const mensagem = (texto: string) => ({ tentativaId: randomUUID(), texto });
  const chat = (papel: 'personal' | 'aluno', vinculo: string) => `/chat-acompanhamento/${papel}/${vinculo}`;

  /** O aluno aceita um convite novo do personal pelas rotas e devolve o estado que ELE recebeu. */
  async function aceitarConvite(personal: Conta, aluno: Conta): Promise<string> {
    await post(personal, '/convites-acompanhamento', { email: aluno.email }).expect(200, { estado: 'enviado' });
    const credencial = [...enviarConvite.mock.calls].reverse().find(([para]) => para === aluno.email)![1];
    return (await post(aluno, '/convites-acompanhamento/aceitar', { token: credencial }).expect(200)).body.estado;
  }

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ConviteAcompanhamentoMailer).useValue({ send: enviarConvite })
      // As varreduras periódicas ficam fora: cada teste as dispara quando quer.
      .overrideProvider(FilaConviteAcompanhamentoWorker).useValue({})
      .overrideProvider(BlocosAdicionaisWorker).useValue({})
      .overrideProvider(ReducaoCapacidadeWorker).useValue({})
      .compile();
    app = modulo.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(buildValidationPipe());
    await app.init();
    prisma = app.get(PrismaService);
    assinatura = app.get(AssinaturaProfissionalService);
    reducao = app.get(ReducaoCapacidadeService);
    fila = app.get(FilaConviteAcompanhamentoService);
  });

  beforeEach(() => { enviarConvite.mockReset().mockResolvedValue(true); });

  afterAll(async () => {
    await prisma?.user.deleteMany({ where: { email: { startsWith: prefixo } } });
    await app?.close();
  });

  it('sem escolha prévia, a redução mantém ativos os vínculos mais antigos até o limite e põe os excedentes em consulta, sem encerrar nem apagar', async () => {
    const { personal, blocoId } = await assinanteComBloco();
    const vinculos = await vincular(personal, vagas + 2);
    await post(personal, chat('personal', vinculos.at(-1)!.id), mensagem('Antes da redução')).expect(200);

    await assinatura.processarEventosDeBlocos([expiracao(personal, blocoId)]);

    expect(await limite(personal)).toBe(vagas);
    // Os dois mais novos (os últimos da lista) passam à consulta; os mais antigos seguem ativos.
    expect(await emConsulta(personal)).toEqual(ids(vinculos.slice(vagas)));
    expect(await ativos(personal)).toBe(vagas);
    expect(await prisma.vinculoAcompanhamento.count({ where: { personalId: personal.id, encerradoEm: null } })).toBe(vagas + 2);
    expect(await prisma.mensagemAcompanhamento.count({ where: { vinculoId: vinculos.at(-1)!.id } })).toBe(1);

    const consulta = await consultar(personal);
    expect(consulta).toMatchObject({
      limiteAlunosAtivos: vagas, limiteFuturo: vagas, reducaoEm: null, vinculosAtivos: vagas, vinculosEmConsulta: 2,
    });
    expect(consulta.vinculos.map(({ id }) => id)).toEqual(vinculos.map(({ id }) => id));
    expect(consulta.vinculos.map((vinculo) => vinculo.emConsulta)).toEqual(vinculos.map((_, indice) => indice >= vagas));
  });

  it('com a renovação do bloco cancelada, o app vê a capacidade futura e a data; a escolha prévia decide quem fica ativo quando a redução passa a valer', async () => {
    const { personal, blocoId } = await assinanteComBloco();
    const vinculos = await vincular(personal, vagas + 2);
    const fimDoBloco = em(29);
    await assinatura.processarEventosDeBlocos([
      bloco(personal, blocoId, 'RENOVACAO', em(-0.5), [em(-0.5), fimDoBloco]), bloco(personal, blocoId, 'CANCELAMENTO', em(-0.2)),
    ]);

    // Redução programada: nada muda ainda, e a previsão sem escolha são os mais antigos.
    const programada = await consultar(personal);
    expect(programada).toMatchObject({
      limiteAlunosAtivos: vagas + vagasDoBloco, limiteFuturo: vagas, reducaoEm: fimDoBloco.toISOString(),
      vinculosAtivos: vagas + 2, vinculosEmConsulta: 0,
    });
    expect(programada.vinculos.map((vinculo) => vinculo.ativoNoLimiteFuturo)).toEqual(vinculos.map((_, indice) => indice < vagas));
    expect(await emConsulta(personal)).toEqual([]);

    // O personal escolhe os dois MAIS NOVOS; o restante do limite segue pelos mais antigos.
    const escolhidos = vinculos.slice(vagas);
    const comEscolha: ConsultaReducaoCapacidade = (await escolher(personal, ids(escolhidos)).expect(200)).body;
    expect(comEscolha.vinculos.filter(({ escolhido }) => escolhido).map(({ id }) => id).sort()).toEqual(ids(escolhidos));
    const previstosEmConsulta = vinculos.slice(vagas - 2, vagas);
    expect(comEscolha.vinculos.filter((vinculo) => !vinculo.ativoNoLimiteFuturo).map(({ id }) => id).sort()).toEqual(ids(previstosEmConsulta));

    await assinatura.processarEventosDeBlocos([expiracao(personal, blocoId)]);

    expect(await emConsulta(personal)).toEqual(ids(previstosEmConsulta));
    expect(await ativos(personal)).toBe(vagas);
    // A escolha é consumida pela redução.
    expect(await prisma.escolhaVinculoAtivo.count({ where: { personalId: personal.id } })).toBe(0);
    expect((await consultar(personal)).vinculos.every(({ escolhido }) => !escolhido)).toBe(true);
  });

  it('a escolha prévia recusa mais vínculos que o limite futuro, vínculo alheio, encerrado ou já em consulta, e exige autenticação', async () => {
    const { personal, blocoId } = await assinanteComBloco();
    const vinculos = await vincular(personal, vagas + 1);
    const { personal: outro } = await assinanteComBloco();
    const [alheio] = await vincular(outro, 1);
    await assinatura.processarEventosDeBlocos([bloco(personal, blocoId, 'CANCELAMENTO', em(-0.2))]);

    const recusa = (code: string) => ({ statusCode: 400, code, message: expect.any(String) });
    await escolher(personal, ids(vinculos)).expect(400).expect(({ body }) => expect(body).toEqual(recusa('ESCOLHA_ACIMA_DO_LIMITE')));
    await escolher(personal, [vinculos[0].id, alheio.id]).expect(400).expect(({ body }) => expect(body).toEqual(recusa('ESCOLHA_COM_VINCULO_INVALIDO')));
    await prisma.vinculoAcompanhamento.update({ where: { id: vinculos[1].id }, data: { encerradoEm: new Date() } });
    await escolher(personal, [vinculos[1].id]).expect(400).expect(({ body }) => expect(body).toEqual(recusa('ESCOLHA_COM_VINCULO_INVALIDO')));
    await put(personal, '/assinatura-profissional/reducao/escolha', { vinculoIds: ['nao-e-uuid'] }).expect(400);
    await put(personal, '/assinatura-profissional/reducao/escolha', {}).expect(400);
    expect(await prisma.escolhaVinculoAtivo.count({ where: { personalId: personal.id } })).toBe(0);
    await http().get(`${api}/assinatura-profissional/reducao`).expect(401);
    await http().put(`${api}/assinatura-profissional/reducao/escolha`).send({ vinculoIds: [] }).expect(401);

    // A escolha substitui a anterior, e a lista vazia a desfaz.
    await escolher(personal, [vinculos[0].id, vinculos[2].id]).expect(200);
    await escolher(personal, [vinculos[3].id]).expect(200);
    expect((await prisma.escolhaVinculoAtivo.findMany({ where: { personalId: personal.id } })).map(({ vinculoId }) => vinculoId)).toEqual([vinculos[3].id]);
    await escolher(personal, []).expect(200);
    expect(await prisma.escolhaVinculoAtivo.count({ where: { personalId: personal.id } })).toBe(0);

    // Depois da redução, o vínculo que ficou em consulta não entra em escolha nova.
    await vincular(personal, 1, 10);
    await assinatura.processarEventosDeBlocos([expiracao(personal, blocoId)]);
    const [consultado] = await emConsulta(personal);
    await escolher(personal, [consultado]).expect(400).expect(({ body }) => expect(body).toEqual(recusa('ESCOLHA_COM_VINCULO_INVALIDO')));
  });

  it('o vínculo em consulta fica só para leitura: o personal recebe o motivo, o aluno recebe recusa neutra, e os demais vínculos seguem atendidos', async () => {
    const { personal, blocoId } = await assinanteComBloco();
    const vinculos = await vincular(personal, vagas + 1);
    const [ativo, consultado] = [vinculos[0], vinculos.at(-1)!];
    await post(personal, chat('personal', consultado.id), mensagem('Mensagem anterior')).expect(200);
    await assinatura.processarEventosDeBlocos([expiracao(personal, blocoId)]);
    expect(await emConsulta(personal)).toEqual([consultado.id]);

    await post(personal, chat('personal', consultado.id), mensagem('Bloqueada')).expect(403)
      .expect(({ body }) => expect(body).toEqual({ statusCode: 403, code: 'VINCULO_EM_CONSULTA', message: expect.any(String) }));
    await put(personal, `/avaliacoes/vinculos/${consultado.id}/${randomUUID()}`, { data: '2026-12-02' }).expect(403)
      .expect(({ body }) => expect(body.code).toBe('VINCULO_EM_CONSULTA'));
    // O aluno não fica sabendo de limite, redução nem assinatura do personal.
    const recusaDoAluno = await post(consultado.aluno, chat('aluno', consultado.id), mensagem('Bloqueada')).expect(403);
    expect(recusaDoAluno.body).toEqual({ statusCode: 403, code: 'CONVERSA_SOMENTE_LEITURA', message: 'A conversa está disponível somente para leitura.' });

    // Leitura preservada para as duas partes.
    const doPersonal = (await get(personal, chat('personal', consultado.id)).expect(200)).body;
    expect(doPersonal).toMatchObject({ estado: 'ativo', podeEnviar: false, vinculoEmConsulta: true });
    expect(doPersonal.mensagens.map(({ texto }: { texto: string }) => texto)).toEqual(['Mensagem anterior']);
    const doAluno = (await get(consultado.aluno, chat('aluno', consultado.id)).expect(200)).body;
    expect(doAluno).toMatchObject({ estado: 'ativo', podeEnviar: false, motivoSomenteLeitura: 'CONVERSA_SOMENTE_LEITURA' });
    expect(doAluno).not.toHaveProperty('vinculoEmConsulta');
    expect(JSON.stringify([doAluno, recusaDoAluno.body])).not.toMatch(/assinatura|renov|venc|limite|redu|capacidade|vaga/i);
    await get(personal, `/avaliacoes/vinculos/${consultado.id}/consulta/personal`).expect(200);
    await get(personal, `/prescricoes/vinculos/${consultado.id}`).expect(200);

    // O vínculo que seguiu ativo continua sendo atendido normalmente pelas duas partes.
    await post(personal, chat('personal', ativo.id), mensagem('Segue o treino')).expect(200);
    await post(ativo.aluno, chat('aluno', ativo.id), mensagem('Combinado')).expect(200);
    expect((await get(personal, chat('personal', ativo.id)).expect(200)).body).toMatchObject({ podeEnviar: true });
  });

  it('quando abre capacidade, os vínculos em consulta por redução são reativados antes da fila, e só as vagas restantes seguem os aceites por ordem de chegada', async () => {
    const { personal, blocoId } = await assinanteComBloco();
    const vinculos = await vincular(personal, vagas + 2);
    await assinatura.processarEventosDeBlocos([expiracao(personal, blocoId)]);
    const [maisAntigoEmConsulta, maisNovoEmConsulta] = vinculos.slice(vagas);
    expect(await emConsulta(personal)).toEqual(ids([maisAntigoEmConsulta, maisNovoEmConsulta]));

    // Dois aceites novos chegam com a carteira cheia: os dois esperam vaga.
    const [primeiro, segundo] = await Promise.all([criarConta(), criarConta()]);
    expect(await aceitarConvite(personal, primeiro)).toBe('aguardando-vaga');
    expect(await aceitarConvite(personal, segundo)).toBe('aguardando-vaga');

    // Abre UMA vaga (o personal encerra um vínculo ativo): ela vai para o vínculo em consulta mais antigo, não para a fila.
    await post(personal, `/vinculos-acompanhamento/personal/${vinculos[0].id}/encerrar`).expect(200);
    expect(await emConsulta(personal)).toEqual([maisNovoEmConsulta.id]);
    expect(await ativos(personal)).toBe(vagas);
    expect(await prisma.conviteAcompanhamento.count({ where: { personalId: personal.id, aceiteAguardandoVagaEm: { not: null } } })).toBe(2);
    await post(personal, chat('personal', maisAntigoEmConsulta.id), mensagem('De volta')).expect(200);

    // Abrem DUAS vagas pelo limite: a primeira reativa o último vínculo em consulta, a restante segue a fila — o aceite que chegou antes.
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { limiteAlunosAtivos: vagas + 2 } });
    await fila.reconciliar(personal.id);
    expect(await emConsulta(personal)).toEqual([]);
    expect(await ativos(personal)).toBe(vagas + 2);
    expect(await prisma.vinculoAcompanhamento.count({ where: { personalId: personal.id, alunoId: primeiro.id, encerradoEm: null } })).toBe(1);
    expect(await prisma.vinculoAcompanhamento.count({ where: { personalId: personal.id, alunoId: segundo.id } })).toBe(0);
  });

  it('o bloco contratado de novo devolve as vagas: reativa os vínculos em consulta na mesma entrega e a fila anda com o que sobra', async () => {
    const { personal, blocoId } = await assinanteComBloco();
    await vincular(personal, vagas + 2);
    await assinatura.processarEventosDeBlocos([expiracao(personal, blocoId)]);
    const esperando = await criarConta();
    expect(await aceitarConvite(personal, esperando)).toBe('aguardando-vaga');
    expect((await emConsulta(personal))).toHaveLength(2);

    await assinatura.processarEventosDeBlocos([contratacao(personal, randomUUID())]);

    expect(await limite(personal)).toBe(vagas + vagasDoBloco);
    expect(await emConsulta(personal)).toEqual([]);
    expect(await ativos(personal)).toBe(vagas + 3);
    expect(await prisma.vinculoAcompanhamento.count({ where: { personalId: personal.id, alunoId: esperando.id, encerradoEm: null } })).toBe(1);
  });

  it('limite baixado fora da assinatura não põe vínculo em consulta, e a varredura reativa quando o limite sobe sem evento', async () => {
    const { personal, blocoId } = await assinanteComBloco();
    await vincular(personal, 3);
    // Assinatura vencida (não volta a elevar o limite) e ajuste manual abaixo dos vínculos ativos:
    // não é redução da assinatura, então ninguém vai para consulta — nem quando o bloco termina.
    await assinatura.processarEventos([{ ...ativacao(personal), tipo: 'EXPIRACAO', ocorridoEm: new Date(), vigenciaInicio: null, vigenciaFim: null }]);
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { limiteAlunosAtivos: 1 } });
    await assinatura.processarEventosDeBlocos([bloco(personal, randomUUID(), 'CONTRATACAO', em(-1), [em(-1), em(29)])]);
    await assinatura.processarEventosDeBlocos([expiracao(personal, blocoId)]);
    await fila.reconciliar(personal.id);
    expect(await limite(personal)).toBe(1);
    expect(await emConsulta(personal)).toEqual([]);

    // Outra conta, reduzida pela assinatura; o limite sobe por ajuste manual, sem evento nem fila.
    const { personal: reduzido, blocoId: outroBloco } = await assinanteComBloco();
    await vincular(reduzido, vagas + 2);
    await assinatura.processarEventosDeBlocos([expiracao(reduzido, outroBloco)]);
    expect(await emConsulta(reduzido)).toHaveLength(2);
    await prisma.cadastroProfissional.update({ where: { userId: reduzido.id }, data: { limiteAlunosAtivos: vagas + 1 } });

    await reducao.reativarPendentes();

    expect(await emConsulta(reduzido)).toHaveLength(1);
    expect(await ativos(reduzido)).toBe(vagas + 1);
  });

  it('entregas concorrentes da redução, da abertura de vaga e da fila preservam o limite e a prioridade', async () => {
    const { personal, blocoId } = await assinanteComBloco();
    const vinculos = await vincular(personal, vagas + 3);
    // A mesma expiração entregue cinco vezes ao mesmo tempo: o resultado é o de uma entrega.
    const entrega = expiracao(personal, blocoId);
    await Promise.all(Array.from({ length: 5 }, () => assinatura.processarEventosDeBlocos([entrega])));
    expect(await ativos(personal)).toBe(vagas);
    expect(await emConsulta(personal)).toEqual(ids(vinculos.slice(vagas)));

    const esperando = await criarConta();
    expect(await aceitarConvite(personal, esperando)).toBe('aguardando-vaga');

    // Dois encerramentos, a fila e a varredura disputam as duas vagas que abrem.
    const resultados = await Promise.allSettled([
      post(personal, `/vinculos-acompanhamento/personal/${vinculos[0].id}/encerrar`),
      post(personal, `/vinculos-acompanhamento/personal/${vinculos[1].id}/encerrar`),
      ...Array.from({ length: 4 }, () => fila.reconciliar(personal.id)),
      ...Array.from({ length: 2 }, () => reducao.reativarPendentes()),
    ]);
    expect(resultados.filter(({ status }) => status === 'rejected')).toEqual([]);
    await fila.reconciliar(personal.id);

    // As duas vagas foram para os dois vínculos em consulta mais antigos; a fila não passou à frente.
    expect(await ativos(personal)).toBe(vagas);
    expect(await emConsulta(personal)).toEqual([vinculos.at(-1)!.id]);
    expect(await prisma.vinculoAcompanhamento.count({ where: { personalId: personal.id, alunoId: esperando.id } })).toBe(0);
    expect(await prisma.vinculoAcompanhamento.count({ where: { personalId: personal.id, encerradoEm: null } })).toBe(vagas + 1);
  });
});
