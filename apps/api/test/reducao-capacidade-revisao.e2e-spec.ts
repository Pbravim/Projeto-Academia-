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
const prefixo = `rev-${randomUUID().slice(0, 8)}`;
const DIA = 24 * 60 * 60 * 1_000;
const MINUTO = 60 * 1_000;
const em = (dias: number) => new Date(Date.now() + dias * DIA);
const { assinatura: { vagas }, blocoAdicional: { vagas: vagasDoBloco } } = OFERTA_ASSINATURA_PROFISSIONAL;
interface Conta { id: string; email: string; token: string }
interface Vinculo { id: string; aluno: Conta }

/** Achados da revisão do PR da redução de capacidade (#111), provados em PostgreSQL real. */
describe('Redução de capacidade: achados da revisão (PostgreSQL)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let assinatura: AssinaturaProfissionalService;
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
    provedor: 'teste', eventoId: randomUUID(), userId: conta.id, tipo: 'ATIVACAO', ocorridoEm: em(-1), vigenciaInicio: em(-1), vigenciaFim: em(60),
  });

  function bloco(conta: Conta, blocoId: string, tipo: TipoEventoBlocoAdicional, ocorridoEm: Date, vigencia: (Date | null)[] = []): EventoBlocoAdicional {
    return {
      provedor: 'teste', eventoId: randomUUID(), userId: conta.id, blocoId, tipo, ocorridoEm,
      vigenciaInicio: vigencia[0] ?? null, vigenciaFim: vigencia[1] ?? null,
    };
  }
  const expiracao = (conta: Conta, blocoId: string) => bloco(conta, blocoId, 'EXPIRACAO', em(-0.1));
  const cancelamento = (conta: Conta, blocoId: string) => bloco(conta, blocoId, 'CANCELAMENTO', em(-0.2));

  /** O primeiro vínculo devolvido é o mais antigo. */
  async function vincular(personal: Conta, quantidade: number): Promise<Vinculo[]> {
    const alunos = await Promise.all(Array.from({ length: quantidade }, () => criarConta()));
    const dados = alunos.map((aluno, indice) => ({
      id: randomUUID(), personalId: personal.id, alunoId: aluno.id, iniciadoEm: new Date(Date.now() - (1_000 - indice) * MINUTO),
    }));
    await prisma.vinculoAcompanhamento.createMany({ data: dados });
    return dados.map(({ id }, indice) => ({ id, aluno: alunos[indice] }));
  }

  /** Personal com a assinatura vigente e blocos adicionais, cada um com o fim de vigência dado. */
  async function assinanteComBlocos(...fins: Date[]): Promise<{ personal: Conta; blocos: string[] }> {
    const personal = await criarConta(true);
    const blocos = fins.map(() => randomUUID());
    await assinatura.processarEventos([ativacao(personal)]);
    await assinatura.processarEventosDeBlocos(blocos.map((id, indice) => bloco(personal, id, 'CONTRATACAO', em(-1), [em(-1), fins[indice]])));
    return { personal, blocos };
  }

  const consultar = async (conta: Conta): Promise<ConsultaReducaoCapacidade> => (await get(conta, '/assinatura-profissional/reducao').expect(200)).body;
  const escolher = (conta: Conta, vinculoIds: string[]) => put(conta, '/assinatura-profissional/reducao/escolha', { vinculoIds });
  const escolhas = (personal: Conta) => prisma.escolhaVinculoAtivo.count({ where: { personalId: personal.id } });
  const emConsulta = async (personal: Conta) => (await prisma.vinculoEmConsulta.findMany({
    where: { personalId: personal.id, vinculo: { encerradoEm: null } }, select: { vinculoId: true },
  })).map(({ vinculoId }) => vinculoId).sort();
  const ids = (vinculos: Vinculo[]) => vinculos.map(({ id }) => id).sort();

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ConviteAcompanhamentoMailer).useValue({ send: enviarConvite })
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
    fila = app.get(FilaConviteAcompanhamentoService);
  });

  beforeEach(() => { enviarConvite.mockReset().mockResolvedValue(true); });

  afterAll(async () => {
    await prisma?.user.deleteMany({ where: { email: { startsWith: prefixo } } });
    await app?.close();
  });

  it('a consulta da assinatura diz quantos vínculos estão em consulta, e a lista de vínculos e a de publicáveis os marcam só para o personal', async () => {
    const { personal, blocos: [blocoId] } = await assinanteComBlocos(em(29));
    const vinculos = await vincular(personal, vagas + 2);

    // Sem ninguém em consulta os campos novos nem aparecem: nada muda para quem não teve redução.
    const antes = (await get(personal, '/assinatura-profissional').expect(200)).body;
    expect(antes.vinculosAtivos).toBe(vagas + 2);
    expect(antes).not.toHaveProperty('vinculosEmConsulta');
    expect((await get(personal, '/vinculos-acompanhamento/personal').expect(200)).body.some((v: object) => 'emConsulta' in v)).toBe(false);

    await assinatura.processarEventosDeBlocos([expiracao(personal, blocoId)]);
    const consultados = ids(vinculos.slice(vagas));

    // `vinculosAtivos` segue contando os não encerrados; o campo novo separa os que estão em consulta.
    expect((await get(personal, '/assinatura-profissional').expect(200)).body).toMatchObject({
      limiteAlunosAtivos: vagas, vinculosAtivos: vagas + 2, vinculosEmConsulta: 2,
    });

    const marcados = (lista: { id: string; emConsulta?: true }[]) => lista.filter((v) => v.emConsulta === true).map(({ id }) => id).sort();
    const doPersonal = (await get(personal, '/vinculos-acompanhamento/personal').expect(200)).body;
    expect(doPersonal).toHaveLength(vagas + 2);
    expect(marcados(doPersonal)).toEqual(consultados);
    const publicaveis = (await get(personal, '/prescricoes/vinculos-publicaveis').expect(200)).body;
    expect(publicaveis).toHaveLength(vagas + 2);
    expect(marcados(publicaveis)).toEqual(consultados);

    // O aluno do vínculo em consulta não recebe a marca: o motivo é da conta do personal.
    const doAluno = (await get(vinculos.at(-1)!.aluno, '/vinculos-acompanhamento/aluno').expect(200)).body;
    expect(doAluno).toHaveLength(1);
    expect(doAluno[0]).not.toHaveProperty('emConsulta');
  });

  it('a escolha prévia deixa de existir quando a renovação do bloco volta, e sem redução programada a escolha é recusada', async () => {
    const { personal, blocos: [blocoId] } = await assinanteComBlocos(em(29));
    const vinculos = await vincular(personal, vagas + 2);
    const maisNovos = ids(vinculos.slice(vagas));

    // Sem redução programada não há o que escolher; a lista vazia (limpar) segue aceita.
    await escolher(personal, maisNovos).expect(400).expect(({ body }) => expect(body.code).toBe('ESCOLHA_SEM_REDUCAO_PROGRAMADA'));
    await escolher(personal, []).expect(200);
    expect(await escolhas(personal)).toBe(0);

    await assinatura.processarEventosDeBlocos([cancelamento(personal, blocoId)]);
    await escolher(personal, maisNovos).expect(200);
    expect(await escolhas(personal)).toBe(2);

    // O personal reativa a renovação: a redução deixa de estar programada e a escolha some com ela.
    await assinatura.processarEventosDeBlocos([bloco(personal, blocoId, 'RENOVACAO', em(-0.1), [em(-0.1), em(29)])]);
    expect(await escolhas(personal)).toBe(0);
    const semReducao = await consultar(personal);
    expect(semReducao).toMatchObject({ limiteAlunosAtivos: vagas + vagasDoBloco, limiteFuturo: vagas + vagasDoBloco, reducaoEm: null });
    expect(semReducao.vinculos.some(({ escolhido }) => escolhido)).toBe(false);
    await escolher(personal, maisNovos).expect(400).expect(({ body }) => expect(body.code).toBe('ESCOLHA_SEM_REDUCAO_PROGRAMADA'));

    // Meses depois, uma redução nova não é decidida pela escolha antiga: ficam os mais antigos.
    await assinatura.processarEventosDeBlocos([expiracao(personal, blocoId)]);
    expect(await emConsulta(personal)).toEqual(maisNovos);
  });

  it('com dois blocos cancelados que terminam em datas diferentes, o limite futuro e a data falam da próxima redução', async () => {
    const primeiroFim = em(10);
    const segundoFim = em(40);
    const { personal, blocos: [primeiro, segundo] } = await assinanteComBlocos(primeiroFim, segundoFim);
    const vinculos = await vincular(personal, vagas + vagasDoBloco + 1);
    await assinatura.processarEventosDeBlocos([cancelamento(personal, primeiro), cancelamento(personal, segundo)]);

    // Na primeira data só o primeiro bloco deixa de somar: o limite prometido é o daquela data.
    const etapa = await consultar(personal);
    expect(etapa).toMatchObject({
      limiteAlunosAtivos: vagas + 2 * vagasDoBloco, limiteFuturo: vagas + vagasDoBloco, reducaoEm: primeiroFim.toISOString(),
    });
    expect(etapa.vinculos.filter((vinculo) => !vinculo.ativoNoLimiteFuturo).map(({ id }) => id)).toEqual([vinculos.at(-1)!.id]);
    // A escolha é conferida contra o limite dessa mesma etapa.
    await escolher(personal, ids(vinculos)).expect(400).expect(({ body }) => expect(body.code).toBe('ESCOLHA_ACIMA_DO_LIMITE'));
    await escolher(personal, [vinculos.at(-1)!.id]).expect(200);

    await assinatura.processarEventosDeBlocos([expiracao(personal, primeiro)]);

    // A primeira redução aconteceu (com a escolha: saiu o penúltimo); agora a próxima é a do segundo bloco.
    expect(await emConsulta(personal)).toEqual([vinculos.at(-2)!.id]);
    expect(await consultar(personal)).toMatchObject({
      limiteAlunosAtivos: vagas + vagasDoBloco, limiteFuturo: vagas, reducaoEm: segundoFim.toISOString(), vinculosEmConsulta: 1,
    });
  });

  it('convite novo para o aluno de um vínculo em consulta não é consumido; depois da reativação o mesmo convite é aceito', async () => {
    const { personal, blocos: [blocoId] } = await assinanteComBlocos(em(29));
    const vinculos = await vincular(personal, vagas + 1);
    await assinatura.processarEventosDeBlocos([expiracao(personal, blocoId)]);
    const consultado = vinculos.at(-1)!;
    expect(await emConsulta(personal)).toEqual([consultado.id]);

    await post(personal, '/convites-acompanhamento', { email: consultado.aluno.email }).expect(200, { estado: 'enviado' });
    const credencial = [...enviarConvite.mock.calls].reverse().find(([para]) => para === consultado.aluno.email)![1];
    const aceitar = async () => (await post(consultado.aluno, '/convites-acompanhamento/aceitar', { token: credencial }).expect(200)).body;

    // O aluno recebe a recusa neutra de sempre; o convite fica intacto e o vínculo segue em consulta.
    expect(await aceitar()).toEqual({ estado: 'personal-indisponivel' });
    const convite = () => prisma.conviteAcompanhamento.findFirstOrThrow({
      where: { personalId: personal.id, email: consultado.aluno.email }, orderBy: { criadoEm: 'desc' },
    });
    expect(await convite()).toMatchObject({ aceitoEm: null, vinculoId: null, aceiteAguardandoVagaEm: null });
    expect(await emConsulta(personal)).toEqual([consultado.id]);

    // Abre vaga: o vínculo em consulta volta à ativa, e o mesmo convite passa a ser aceito para ele.
    await post(personal, `/vinculos-acompanhamento/personal/${vinculos[0].id}/encerrar`).expect(200);
    await fila.reconciliar(personal.id);
    expect(await emConsulta(personal)).toEqual([]);
    expect(await aceitar()).toEqual({ estado: 'aceito', vinculoId: consultado.id });
    expect((await convite()).vinculoId).toBe(consultado.id);
  });
});
