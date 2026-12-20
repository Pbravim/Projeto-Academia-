import { randomUUID } from 'node:crypto';

import type { GeracaoTreinoIaConcluida, GerarTreinoIa, PrescricaoRecebida } from '@academia/contracts';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';

import { AppModule } from '../src/app.module';
import { AssinaturaProfissionalService } from '../src/assinatura-profissional/assinatura-profissional.service';
import { BlocosAdicionaisWorker } from '../src/assinatura-profissional/blocos-adicionais.worker';
import { COTA_PROFISSIONAL_IA } from '../src/assinatura-profissional/oferta-assinatura-profissional';
import type { EventoCobranca } from '../src/assinatura-profissional/projecao-assinatura';
import { ReducaoCapacidadeWorker } from '../src/assinatura-profissional/reducao-capacidade.worker';
import { FilaConviteAcompanhamentoWorker } from '../src/convites-acompanhamento/fila-convite-acompanhamento.worker';
import { CotaProfissionalIaService } from '../src/cota-profissional-ia/cota-profissional-ia.service';
import type { PropostaTreinoGerada, RespostaIa } from '../src/ia-treino/provedor-ia-treino';
import { ProvedorIaTreinoEmMemoria } from '../src/ia-treino/provedor-ia-treino-em-memoria';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildValidationPipe } from '../src/validation';

process.env.JWT_ACCESS_SECRET = randomUUID().repeat(2);
process.env.DATABASE_URL ||= 'postgresql://academia:academia@localhost:5433/academia_db';

const api = '/api/v1';
const rota = '/ia/treinos/geracoes';
// Curto: a parte local do e-mail (prefixo + UUID) precisa caber em 64 caracteres.
const prefixo = `gia-${randomUUID().slice(0, 8)}`;
const DIA = 24 * 60 * 60 * 1_000;
const em = (dias: number) => new Date(Date.now() + dias * DIA);
const creditos = COTA_PROFISSIONAL_IA.creditosPorPeriodo;
const dias = ['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom'] as const;
interface Conta { id: string; email: string; nome: string; token: string }

describe('Geração de treino com IA (PostgreSQL)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let assinatura: AssinaturaProfissionalService;
  let ia: ProvedorIaTreinoEmMemoria;
  const supino = `${prefixo}-supino`;
  const prancha = `${prefixo}-prancha`;

  const http = () => request(app.getHttpServer());
  const get = (conta: Conta, path: string) => http().get(`${api}${path}`).auth(conta.token, { type: 'bearer' });
  const post = (conta: Conta, path: string, body: object = {}) => http().post(`${api}${path}`).auth(conta.token, { type: 'bearer' }).send(body);

  async function criarConta(profissional = false): Promise<Conta> {
    const nome = `Pessoa ${randomUUID()}`;
    const conta = await prisma.user.create({ data: {
      email: `${prefixo}-${randomUUID()}@example.test`, password: randomUUID(), name: nome, emailVerifiedAt: new Date(),
      cadastroProfissional: profissional ? { create: {
        nome: 'Profissional CREF', estado: 'APROVADO', numeroRegistro: '123G', conselhoRegional: 'CREF', limiteAlunosAtivos: 10,
        aprovadoEm: new Date(), revisadoEm: new Date(), revisorId: 'revisor-e2e', validadeCip: new Date('2099-12-31'),
      } } : undefined,
      liberacoesPilotoProfissional: profissional ? { create: { concedidoEm: new Date(), concedidoPor: 'operador-e2e' } } : undefined,
    } });
    const token = app.get(JwtService).sign({ sub: conta.id, email: conta.email }, { secret: process.env.JWT_ACCESS_SECRET });
    return { id: conta.id, email: conta.email, nome, token };
  }

  const ativacao = (conta: Conta, inicio = em(-1), fim = em(29)): EventoCobranca => ({
    provedor: 'teste', eventoId: randomUUID(), userId: conta.id, tipo: 'ATIVACAO', ocorridoEm: inicio, vigenciaInicio: inicio, vigenciaFim: fim,
  });

  /** Personal habilitado; por padrão com a assinatura vigente. */
  async function personalCom(vigencia: [Date, Date] | null = [em(-1), em(29)]): Promise<Conta> {
    const personal = await criarConta(true);
    if (vigencia) await assinatura.processarEventos([ativacao(personal, ...vigencia)]);
    return personal;
  }

  async function vincular(personal: Conta, aluno?: Conta): Promise<{ id: string; aluno: Conta }> {
    const conta = aluno ?? await criarConta();
    const { id } = await prisma.vinculoAcompanhamento.create({ data: { id: randomUUID(), personalId: personal.id, alunoId: conta.id, iniciadoEm: em(-10) } });
    return { id, aluno: conta };
  }

  async function cenario() {
    const personal = await personalCom();
    const vinculo = await vincular(personal);
    return { personal, vinculo };
  }

  const pedido = (vinculoId: string, extra: Partial<GerarTreinoIa> = {}): GerarTreinoIa => ({ id: randomUUID(), vinculoId, tipo: 'ficha', ...extra });
  const gerar = (conta: Conta, dados: GerarTreinoIa) => post(conta, rota, dados);
  const saldo = async (conta: Conta): Promise<number> => (await get(conta, '/assinatura-profissional/cota-ia').expect(200)).body.saldo;
  const usos = (conta: Conta) => prisma.usoCotaProfissionalIa.findMany({ where: { userId: conta.id } });
  const fichaUnica: PropostaTreinoGerada = { resumo: 'Ênfase em peito.', fichas: [{ nome: 'Treino A', exercicios: [
    { exercicioId: supino, series: 4, repeticoes: 10, cargaKg: 40, descansoSegundos: 90 }, { exercicioId: prancha, series: 3, duracaoSegundos: 45 },
  ] }] };
  const concluida = (resultado: PropostaTreinoGerada = fichaUnica): RespostaIa<PropostaTreinoGerada> => ({ tipo: 'concluida', resultado });

  /** Publica uma ficha pela rota de prescrição e devolve o que o personal recebeu. */
  async function publicarFicha(personal: Conta, vinculoId: string, nome: string, exercicioIds = [supino]): Promise<PrescricaoRecebida> {
    return (await post(personal, '/prescricoes', { id: randomUUID(), vinculoId, nome, exercicioIds }).expect(200)).body;
  }

  async function registrarSessao(ficha: PrescricaoRecebida, cargaKg: number) {
    await prisma.sessaoPrescrita.create({ data: {
      id: randomUUID(), prescricaoId: ficha.id, versao: ficha.versao, iniciadaEm: em(-2), concluidaEm: em(-2),
      registros: { create: [{ exercicioId: supino, ordem: 0, repeticoes: 10, cargaKg }] },
    } });
  }

  async function avaliar(vinculoId: string, objetivos: string, publicada = true): Promise<string> {
    const { id } = await prisma.avaliacao.create({ data: {
      id: randomUUID(), vinculoId, data: new Date('2026-12-01'), objetivos, experiencia: 'Intermediário', pesoKg: 81,
      publicadaEm: publicada ? new Date() : null,
    } });
    return id;
  }

  async function consumirTudoMenos(personal: Conta, sobra: number) {
    const agora = new Date();
    const { vigenciaInicio } = await prisma.assinaturaProfissional.findUniqueOrThrow({ where: { userId: personal.id } });
    await prisma.usoCotaProfissionalIa.createMany({ data: Array.from({ length: creditos - sobra }, () => ({
      userId: personal.id, chaveIdempotencia: randomUUID(), operacao: 'GERACAO_TREINO' as const, estado: 'CONFIRMADO' as const,
      periodoInicio: vigenciaInicio!, reservadoEm: agora, expiraEm: agora, confirmadoEm: agora,
    })) });
  }

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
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
    ia = app.get(ProvedorIaTreinoEmMemoria);
    const agora = new Date().toISOString();
    await prisma.exercise.createMany({ data: [
      { id: supino, name: `${prefixo} Supino reto`, trackingType: 'reps_load' },
      { id: prancha, name: `${prefixo} Prancha`, trackingType: 'hold' },
    ].map((exercicio) => ({
      ...exercicio, normalizedName: exercicio.name.toLowerCase(), groupMuscle: 'peito', category: 'forca', isCustom: false,
      createdAt: agora, updatedAt: agora,
    })) });
  });

  beforeEach(() => ia.limpar());

  afterAll(async () => {
    await prisma?.user.deleteMany({ where: { email: { startsWith: prefixo } } });
    await prisma?.exercise.deleteMany({ where: { id: { startsWith: prefixo } } });
    await app?.close();
  });

  describe('geração concluída', () => {
    it('devolve a proposta para revisão, consome UM Crédito de IA e não publica nada', async () => {
      const { personal, vinculo } = await cenario();
      ia.responder(concluida());
      const dados = pedido(vinculo.id, { disponibilidadeDias: 3, duracaoSessaoMinutos: 50, equipamentos: 'Halteres e barra' });

      const { body } = await gerar(personal, dados).expect(200).expect('Cache-Control', 'no-store');

      expect(body).toEqual({
        id: dados.id, vinculoId: vinculo.id, tipo: 'ficha', estado: 'proposta', concluidaEm: expect.any(String),
        proposta: { resumo: 'Ênfase em peito.', fichas: [{ nome: 'Treino A', exercicios: [
          { id: supino, nome: `${prefixo} Supino reto`, tipo: 'reps_load', recomendacao: { series: 4, repeticoes: 10, cargaKg: 40, descansoSegundos: 90 } },
          { id: prancha, nome: `${prefixo} Prancha`, tipo: 'hold', recomendacao: { series: 3, duracaoSegundos: 45 } },
        ] }] },
      });
      expect(await saldo(personal)).toBe(creditos - 1);
      expect(await usos(personal)).toEqual([expect.objectContaining({ chaveIdempotencia: dados.id, operacao: 'GERACAO_TREINO', estado: 'CONFIRMADO' })]);
      // Nada foi salvo como prescrição nem enviado ao aluno: a proposta só existe para o personal revisar.
      expect(await prisma.prescricao.count({ where: { vinculoId: vinculo.id } })).toBe(0);
      expect(await prisma.propostaPlanoSemanal.count({ where: { vinculoId: vinculo.id } })).toBe(0);
      expect((await get(vinculo.aluno, '/prescricoes').expect(200)).body).toEqual([]);
      expect((await get(vinculo.aluno, '/prescricoes/propostas-plano/recebidas').expect(200)).body).toEqual([]);
    });

    it('o conjunto revisado é publicável pelas rotas de prescrição e de proposta de plano, e só então chega ao aluno', async () => {
      const { personal, vinculo } = await cenario();
      ia.responder(concluida({
        fichas: [fichaUnica.fichas[0], { nome: 'Treino B', exercicios: [{ exercicioId: prancha, duracaoSegundos: 60 }] }],
        plano: dias.map((dia, posicao) => ({ dia, ficha: posicao === 0 ? 0 : posicao === 2 ? 1 : null })),
      }));

      const { body } = await gerar(personal, pedido(vinculo.id, { tipo: 'conjunto' })).expect(200);
      const { proposta } = body as GeracaoTreinoIaConcluida;
      expect(proposta.plano).toEqual(dias.map((dia, posicao) => ({ dia, ficha: posicao === 0 ? 0 : posicao === 2 ? 1 : null })));

      // O personal edita o nome da primeira ficha na revisão e publica cada uma como veio no editor.
      const publicadas: string[] = [];
      for (const [posicao, ficha] of proposta.fichas.entries()) {
        const id = randomUUID();
        await post(personal, '/prescricoes', {
          id, vinculoId: vinculo.id, nome: posicao === 0 ? 'Treino A revisado' : ficha.nome, exercicioIds: ficha.exercicios.map((exercicio) => exercicio.id),
          recomendacoes: ficha.exercicios.flatMap((exercicio) => exercicio.recomendacao ? [{ exercicioId: exercicio.id, ...exercicio.recomendacao }] : []),
        }).expect(200);
        publicadas.push(id);
      }
      await post(personal, '/prescricoes/propostas-plano', {
        id: randomUUID(), vinculoId: vinculo.id, dias: proposta.plano!.map(({ dia, ficha }) => ({ dia, prescricaoId: ficha === null ? null : publicadas[ficha] })),
      }).expect(200);

      const recebidas = (await get(vinculo.aluno, '/prescricoes').expect(200)).body as PrescricaoRecebida[];
      expect(recebidas.map(({ nome }) => nome).sort()).toEqual(['Treino A revisado', 'Treino B']);
      expect(recebidas.every(({ autor }) => autor.id === personal.id)).toBe(true);
      const [plano] = (await get(vinculo.aluno, '/prescricoes/propostas-plano/recebidas').expect(200)).body;
      expect(plano.dias.filter((dia: { prescricaoId: string | null }) => dia.prescricaoId).map((dia: { nome: string }) => dia.nome)).toEqual(['Treino A revisado', 'Treino B']);
      expect(await saldo(personal)).toBe(creditos - 1);
    });
  });

  describe('dados enviados à IA', () => {
    it('manda só o que é deste vínculo: ficha, histórico e avaliação publicada; nada de outro aluno, de outro personal, de rascunho, de foto, de anexo ou da identidade do aluno', async () => {
      const { personal, vinculo } = await cenario();
      const ficha = await publicarFicha(personal, vinculo.id, 'FICHA-DO-VINCULO');
      await registrarSessao(ficha, 47.5);
      const avaliacaoId = await avaliar(vinculo.id, 'OBJETIVO-DO-VINCULO');
      await avaliar(vinculo.id, 'RASCUNHO-PRIVADO', false);
      const foto = await prisma.fotoAvaliacao.create({ data: {
        avaliacaoId, tipo: 'image/jpeg', tamanho: 9, hash: 'HASH-DA-FOTO', partes: { create: [{ ordem: 0, conteudo: Buffer.from('BYTES-FOTO') }] },
      } });
      await prisma.conversaAcompanhamento.create({ data: {
        vinculoId: vinculo.id, vinculoAtualId: vinculo.id, alunoId: vinculo.aluno.id, iniciadoEm: em(-10),
        mensagens: { create: [{ autor: 'aluno', tentativaId: randomUUID(), texto: 'MENSAGEM-DO-CHAT', anexo: { create: {
          tipo: 'application/pdf', tamanho: 9, hash: 'a'.repeat(64), partes: { create: [{ ordem: 0, conteudo: Buffer.from('BYTES-ANEXO') }] },
        } } }] },
      } });
      // Outro aluno do MESMO personal.
      const outroAluno = await vincular(personal);
      await registrarSessao(await publicarFicha(personal, outroAluno.id, 'FICHA-DE-OUTRO-ALUNO'), 99);
      await avaliar(outroAluno.id, 'OBJETIVO-DE-OUTRO-ALUNO');
      // O MESMO aluno com OUTRO personal, sem compartilhar nada com este vínculo.
      const outroPersonal = await personalCom();
      const outroVinculo = await vincular(outroPersonal, vinculo.aluno);
      await registrarSessao(await publicarFicha(outroPersonal, outroVinculo.id, 'FICHA-DE-OUTRO-PERSONAL'), 123);
      await avaliar(outroVinculo.id, 'OBJETIVO-COM-OUTRO-PERSONAL');
      ia.responder(concluida());

      await gerar(personal, pedido(vinculo.id, { orientacoes: 'Sem impacto', respostas: [{ pergunta: 'Quantos dias?', resposta: 'Três' }] })).expect(200);

      const [recebido] = ia.pedidos;
      expect(recebido.contexto.fichas).toEqual([{ nome: 'FICHA-DO-VINCULO', exercicios: [{ exercicioId: supino, nome: `${prefixo} Supino reto`, tipo: 'reps_load' }] }]);
      expect(recebido.contexto.historico).toEqual([{
        concluidaEm: expect.any(String), nomeFicha: 'FICHA-DO-VINCULO', exercicios: [{ exercicioId: supino, nome: `${prefixo} Supino reto` }],
        registros: [{ exercicioId: supino, repeticoes: 10, cargaKg: 47.5 }],
      }]);
      expect(recebido.contexto.avaliacoes).toEqual([{
        data: '2026-12-01', objetivos: 'OBJETIVO-DO-VINCULO', experiencia: 'Intermediário', pesoKg: 81, circunferencias: [], testes: [],
      }]);
      expect(recebido.preferencias).toEqual({ orientacoes: 'Sem impacto', respostas: [{ pergunta: 'Quantos dias?', resposta: 'Três' }] });
      expect(recebido.catalogo).toEqual(expect.arrayContaining([expect.objectContaining({ id: supino, tipo: 'reps_load' })]));

      const enviado = JSON.stringify(recebido);
      for (const proibido of [
        'OUTRO-ALUNO', 'OUTRO-PERSONAL', 'RASCUNHO-PRIVADO', 'MENSAGEM-DO-CHAT', 'BYTES', 'HASH-DA-FOTO', foto.id, avaliacaoId,
        vinculo.aluno.id, vinculo.aluno.email, vinculo.aluno.nome, vinculo.id, personal.id,
      ]) expect(enviado).not.toContain(proibido);
      expect(enviado).not.toMatch(/foto|anexo|image\//i);
    });

    it('a avaliação de outro vínculo só entra enquanto o aluno a compartilha com este; revogada, sai', async () => {
      const { personal, vinculo } = await cenario();
      const origem = await vincular(await personalCom(), vinculo.aluno);
      const avaliacaoId = await avaliar(origem.id, 'OBJETIVO-COMPARTILHADO');
      const concessao = await prisma.compartilhamentoAvaliacao.create({ data: {
        id: randomUUID(), vinculoId: vinculo.id, alunoId: vinculo.aluno.id, vinculoOrigemId: origem.id, avaliacaoId, revisao: 1, concedidoEm: new Date(),
      } });
      ia.responder(concluida(), concluida());

      await gerar(personal, pedido(vinculo.id)).expect(200);
      expect(ia.pedidos[0].contexto.avaliacoes.map(({ objetivos }) => objetivos)).toEqual(['OBJETIVO-COMPARTILHADO']);

      await prisma.compartilhamentoAvaliacao.update({ where: { id: concessao.id }, data: { revogadoEm: new Date() } });
      await gerar(personal, pedido(vinculo.id)).expect(200);
      expect(ia.pedidos[1].contexto.avaliacoes).toEqual([]);
    });

    it('sessões de outros acompanhamentos só entram no período que o aluno autorizou para este vínculo', async () => {
      const { personal, vinculo } = await cenario();
      const outroPersonal = await personalCom();
      const outroVinculo = await vincular(outroPersonal, vinculo.aluno);
      await registrarSessao(await publicarFicha(outroPersonal, outroVinculo.id, 'FICHA-AUTORIZADA-POR-PERIODO'), 61);
      ia.responder(concluida(), concluida(), concluida());

      await gerar(personal, pedido(vinculo.id)).expect(200);
      expect(ia.pedidos[0].contexto.historico).toEqual([]);

      const concessao = await prisma.compartilhamentoSessoes.create({ data: {
        vinculoId: vinculo.id, inicio: em(-5), fim: em(1), fuso: 'UTC', inicioUtc: em(-5), fimUtc: em(1),
      } });
      await gerar(personal, pedido(vinculo.id)).expect(200);
      expect(ia.pedidos[1].contexto.historico.map(({ nomeFicha }) => nomeFicha)).toEqual(['FICHA-AUTORIZADA-POR-PERIODO']);

      await prisma.compartilhamentoSessoes.update({ where: { id: concessao.id }, data: { revogadoEm: new Date() } });
      await gerar(personal, pedido(vinculo.id)).expect(200);
      expect(ia.pedidos[2].contexto.historico).toEqual([]);
    });
  });

  describe('o que não consome crédito', () => {
    it('faltando informação essencial, a IA pergunta em vez de gerar: nenhum crédito, nenhuma geração gravada', async () => {
      const { personal, vinculo } = await cenario();
      ia.responder({ tipo: 'informacao-insuficiente', perguntas: ['Quantos dias por semana o aluno treina?', 'Quais equipamentos ele tem?'] });
      const dados = pedido(vinculo.id);

      await gerar(personal, dados).expect(200, { id: dados.id, estado: 'perguntas', perguntas: ['Quantos dias por semana o aluno treina?', 'Quais equipamentos ele tem?'] });

      expect(await saldo(personal)).toBe(creditos);
      expect(await usos(personal)).toEqual([expect.objectContaining({ estado: 'LIBERADO', motivoLiberacao: 'INFORMACAO_INSUFICIENTE' })]);
      expect(await prisma.geracaoTreinoIa.count({ where: { personalId: personal.id } })).toBe(0);
    });

    it('o pedido novo com as respostas gera a proposta e consome só um crédito', async () => {
      const { personal, vinculo } = await cenario();
      ia.responder({ tipo: 'informacao-insuficiente', perguntas: ['Quais equipamentos?'] }, concluida());
      await gerar(personal, pedido(vinculo.id)).expect(200);

      const { body } = await gerar(personal, pedido(vinculo.id, { respostas: [{ pergunta: 'Quais equipamentos?', resposta: 'Barra e anilhas' }] })).expect(200);

      expect(body.estado).toBe('proposta');
      expect(ia.pedidos[1].preferencias.respostas).toEqual([{ pergunta: 'Quais equipamentos?', resposta: 'Barra e anilhas' }]);
      expect(await saldo(personal)).toBe(creditos - 1);
    });

    it.each([
      ['a IA falha', () => new Error('provedor fora do ar')],
      ['a IA devolve um exercício que o personal não pode prescrever', () => concluida({ fichas: [{ nome: 'A', exercicios: [{ exercicioId: 'exercicio-inventado' }] }] })],
    ])('quando %s: 503 IA_INDISPONIVEL, nenhum crédito e nada gravado', async (_, resposta) => {
      const { personal, vinculo } = await cenario();
      ia.responder(resposta());

      const { body } = await gerar(personal, pedido(vinculo.id)).expect(503);

      expect(body).toEqual({ statusCode: 503, code: 'IA_INDISPONIVEL', message: expect.any(String) });
      expect(JSON.stringify(body)).not.toContain('fora do ar');
      expect(await saldo(personal)).toBe(creditos);
      expect(await usos(personal)).toEqual([expect.objectContaining({ estado: 'LIBERADO', motivoLiberacao: 'FALHA' })]);
      expect(await prisma.geracaoTreinoIa.count({ where: { personalId: personal.id } })).toBe(0);
    });

    it('sem provedor de IA configurado (o estado da aplicação fora dos testes) a geração falha sem consumir', async () => {
      const { personal, vinculo } = await cenario();
      await gerar(personal, pedido(vinculo.id)).expect(503);
      expect(await saldo(personal)).toBe(creditos);
    });
  });

  describe('cota e gates', () => {
    const recusado = async (conta: Conta, vinculoId: string, status: number, code?: string) => {
      const { body } = await gerar(conta, pedido(vinculoId)).expect(status);
      expect(body.code).toBe(code);
      expect(ia.pedidos).toHaveLength(0);
      return body;
    };

    it('sem saldo, recusa com COTA_IA_SEM_CREDITO sem chamar a IA', async () => {
      const { personal, vinculo } = await cenario();
      await consumirTudoMenos(personal, 0);
      await recusado(personal, vinculo.id, 403, 'COTA_IA_SEM_CREDITO');
      expect(await saldo(personal)).toBe(0);
    });

    it('personal do piloto que nunca assinou não tem cota: COTA_IA_SEM_ASSINATURA_VIGENTE', async () => {
      const personal = await personalCom(null);
      const vinculo = await vincular(personal);
      await recusado(personal, vinculo.id, 403, 'COTA_IA_SEM_ASSINATURA_VIGENTE');
    });

    it('no Prazo de tolerância o atendimento manual segue, mas a IA exige a assinatura vigente', async () => {
      const personal = await personalCom([em(-32), em(-2)]);
      const vinculo = await vincular(personal);
      await publicarFicha(personal, vinculo.id, 'Ficha manual na tolerância');
      await recusado(personal, vinculo.id, 403, 'COTA_IA_SEM_ASSINATURA_VIGENTE');
    });

    it('com a área profissional em Modo de consulta, recusa pelo gate do atendimento', async () => {
      const personal = await personalCom([em(-40), em(-10)]);
      const vinculo = await vincular(personal);
      await recusado(personal, vinculo.id, 403, 'ASSINATURA_EM_CONSULTA');
    });

    it('vínculo em Modo de consulta pela redução de capacidade não recebe geração', async () => {
      const { personal, vinculo } = await cenario();
      await prisma.vinculoEmConsulta.create({ data: { vinculoId: vinculo.id, personalId: personal.id } });
      await recusado(personal, vinculo.id, 403, 'VINCULO_EM_CONSULTA');
      expect(await saldo(personal)).toBe(creditos);
    });

    it('vínculo de outro personal, encerrado ou inexistente é 404 e não consome', async () => {
      const { personal, vinculo } = await cenario();
      const alheio = await cenario();
      await recusado(personal, alheio.vinculo.id, 404);
      await recusado(personal, randomUUID(), 404);
      await prisma.vinculoAcompanhamento.update({ where: { id: vinculo.id }, data: { encerradoEm: new Date() } });
      await recusado(personal, vinculo.id, 404);
      expect(await usos(personal)).toEqual([]);
      expect(await saldo(alheio.personal)).toBe(creditos);
    });

    it('o aluno não gera treino, e a recusa dele não revela nada da assinatura do personal', async () => {
      const personal = await personalCom([em(-40), em(-10)]);
      const vinculo = await vincular(personal);
      const body = await recusado(vinculo.aluno, vinculo.id, 403);
      expect(JSON.stringify(body)).not.toMatch(/assinatura|renov|venc|cota|cr[eé]dito/i);
    });

    it('sem sessão é 401', async () => {
      await http().post(`${api}${rota}`).send(pedido(randomUUID())).expect(401);
      await http().get(`${api}${rota}?vinculoId=${randomUUID()}`).expect(401);
    });

    it('com um crédito restante e vários pedidos DIFERENTES ao mesmo tempo, só um gera', async () => {
      const { personal, vinculo } = await cenario();
      await consumirTudoMenos(personal, 1);
      const devagar = () => new Promise<RespostaIa<PropostaTreinoGerada>>((resolver) => setTimeout(() => resolver(concluida()), 150));
      ia.responder(...Array.from({ length: 6 }, () => devagar));

      const respostas = await Promise.all(Array.from({ length: 6 }, () => gerar(personal, pedido(vinculo.id))));

      expect(respostas.map(({ status }) => status).sort()).toEqual([200, 403, 403, 403, 403, 403]);
      expect(respostas.filter(({ status }) => status === 403).every(({ body }) => body.code === 'COTA_IA_SEM_CREDITO')).toBe(true);
      expect(ia.pedidos).toHaveLength(1);
      expect(await saldo(personal)).toBe(0);
      expect(await prisma.geracaoTreinoIa.count({ where: { personalId: personal.id } })).toBe(1);
    });
  });

  describe('idempotência', () => {
    it('dois personais com o MESMO id ao mesmo tempo: quem conclui depois recebe 409, sem erro interno e sem crédito', async () => {
      const lento = await cenario();
      const rapido = await cenario();
      const id = randomUUID();
      ia.responder(async () => {
        await gerar(rapido.personal, pedido(rapido.vinculo.id, { id })).expect(200);
        return concluida();
      }, concluida());

      const { body } = await gerar(lento.personal, pedido(lento.vinculo.id, { id })).expect(409);

      expect(body.code).toBe('GERACAO_IA_ID_REUTILIZADO');
      expect(body).not.toHaveProperty('proposta');
      expect(await saldo(lento.personal)).toBe(creditos);
      expect(await usos(lento.personal)).toEqual([expect.objectContaining({ estado: 'LIBERADO', motivoLiberacao: 'FALHA' })]);
      expect(await saldo(rapido.personal)).toBe(creditos - 1);
    });

    it('repetir o MESMO pedido devolve a mesma proposta, sem chamar a IA de novo nem consumir outro crédito', async () => {
      const { personal, vinculo } = await cenario();
      ia.responder(concluida());
      const dados = pedido(vinculo.id, { orientacoes: 'Foco em peito' });

      const primeira = (await gerar(personal, dados).expect(200)).body;
      const segunda = (await gerar(personal, dados).expect(200)).body;

      expect(segunda).toEqual(primeira);
      expect(ia.pedidos).toHaveLength(1);
      expect(await saldo(personal)).toBe(creditos - 1);
    });

    it('o mesmo pedido enviado várias vezes ao mesmo tempo chama a IA uma vez e consome um crédito', async () => {
      const { personal, vinculo } = await cenario();
      ia.responder(() => new Promise((resolver) => setTimeout(() => resolver(concluida()), 200)));
      const dados = pedido(vinculo.id);

      const respostas = await Promise.all(Array.from({ length: 8 }, () => gerar(personal, dados)));

      const sucesso = respostas.filter(({ status }) => status === 200);
      const emAndamento = respostas.filter(({ status }) => status === 409);
      expect(sucesso.length).toBeGreaterThanOrEqual(1);
      expect(sucesso.length + emAndamento.length).toBe(8);
      expect(emAndamento.every(({ body }) => body.code === 'GERACAO_IA_EM_ANDAMENTO')).toBe(true);
      expect(new Set(sucesso.map(({ body }) => JSON.stringify(body))).size).toBe(1);
      expect(ia.pedidos).toHaveLength(1);
      expect(await saldo(personal)).toBe(creditos - 1);
      expect(await prisma.geracaoTreinoIa.count({ where: { id: dados.id } })).toBe(1);
      // Quem recebeu "em andamento" repete e recebe a mesma proposta, ainda com um só crédito.
      expect((await gerar(personal, dados).expect(200)).body).toEqual(sucesso[0].body);
      expect(await saldo(personal)).toBe(creditos - 1);
    });

    it('depois de uma falha, repetir o mesmo pedido tenta de novo e consome um só crédito', async () => {
      const { personal, vinculo } = await cenario();
      ia.responder(new Error('instável'), concluida());
      const dados = pedido(vinculo.id);
      await gerar(personal, dados).expect(503);
      await gerar(personal, dados).expect(200);
      expect(await saldo(personal)).toBe(creditos - 1);
      expect(await usos(personal)).toHaveLength(1);
    });

    it('o mesmo id com outro conteúdo, ou usado por outro personal, é 409 e não devolve a proposta gravada', async () => {
      const { personal, vinculo } = await cenario();
      const outro = await cenario();
      ia.responder(concluida());
      const dados = pedido(vinculo.id);
      await gerar(personal, dados).expect(200);

      const mudou = await gerar(personal, { ...dados, tipo: 'conjunto' }).expect(409);
      const alheio = await gerar(outro.personal, { ...dados, vinculoId: outro.vinculo.id }).expect(409);

      for (const { body } of [mudou, alheio]) {
        expect(body.code).toBe('GERACAO_IA_ID_REUTILIZADO');
        expect(body).not.toHaveProperty('proposta');
      }
      expect(ia.pedidos).toHaveLength(1);
      expect(await saldo(outro.personal)).toBe(creditos);
    });
  });

  describe('proposta só é entregue com o Crédito de IA confirmado', () => {
    const recentes = async (personal: Conta, vinculoId: string): Promise<string[]> =>
      (await get(personal, `${rota}?vinculoId=${vinculoId}`).expect(200)).body.map(({ id }: { id: string }) => id);
    const consumidos = (personal: Conta) => prisma.usoCotaProfissionalIa.count({ where: { userId: personal.id, estado: 'CONFIRMADO' } });
    const uso = (personal: Conta, chave: string) => prisma.usoCotaProfissionalIa.findUniqueOrThrow({
      where: { userId_chaveIdempotencia: { userId: personal.id, chaveIdempotencia: chave } },
    });
    const erros = () => jest.spyOn(console, 'error').mockImplementation(() => undefined);

    afterEach(() => jest.restoreAllMocks());

    it('cenário A: a conclusão morre depois de confirmar e antes de terminar; nada fica gravado, o GET não entrega e o crédito volta', async () => {
      const { personal, vinculo } = await cenario();
      erros();
      const cota = app.get(CotaProfissionalIaService);
      const confirmar = cota.confirmarVigente.bind(cota);
      jest.spyOn(cota, 'confirmarVigente').mockImplementationOnce(async (...argumentos) => {
        expect((await confirmar(...argumentos)).resultado).toBe('confirmada');
        throw new Error('processo interrompido na conclusão');
      });
      ia.responder(concluida(), concluida());
      const dados = pedido(vinculo.id);

      await gerar(personal, dados).expect(500);

      expect(await prisma.geracaoTreinoIa.count({ where: { id: dados.id } })).toBe(0);
      expect(await recentes(personal, vinculo.id)).toEqual([]);
      expect(await consumidos(personal)).toBe(0);
      expect(await saldo(personal)).toBe(creditos);
      // A nova tentativa do mesmo pedido gera de novo e consome exatamente um crédito.
      await gerar(personal, dados).expect(200);
      expect(await consumidos(personal)).toBe(1);
      expect(await recentes(personal, vinculo.id)).toEqual([dados.id]);
    });

    it('cenário B: a gravação da proposta falha; a confirmação é desfeita junto, a reserva é liberada e nada é entregue', async () => {
      const { personal, vinculo } = await cenario();
      erros();
      const dados = pedido(vinculo.id);
      // O vínculo some enquanto a IA responde: a chave estrangeira recusa a gravação da proposta.
      ia.responder(async () => {
        await prisma.vinculoAcompanhamento.delete({ where: { id: vinculo.id } });
        return concluida();
      });

      await gerar(personal, dados).expect(500);

      expect(await prisma.geracaoTreinoIa.count({ where: { id: dados.id } })).toBe(0);
      expect(await uso(personal, dados.id)).toMatchObject({ estado: 'LIBERADO', motivoLiberacao: 'FALHA', confirmadoEm: null });
      expect(await saldo(personal)).toBe(creditos);
    });

    it.each([
      ['reserva vencida (processo morto antes de confirmar)', { estado: 'RESERVADO' as const, confirmadoEm: null, expiraEm: em(-1) }],
      ['reserva liberada (falha depois de gravar)', { estado: 'LIBERADO' as const, confirmadoEm: null, liberadoEm: new Date(), motivoLiberacao: 'FALHA' as const }],
    ])('proposta gravada por versão anterior com %s não sai no GET nem na repetição, e não é confirmada', async (_, estado) => {
      const { personal, vinculo } = await cenario();
      erros();
      ia.responder(concluida(), concluida());
      const paga = pedido(vinculo.id);
      const orfa = pedido(vinculo.id);
      await gerar(personal, paga).expect(200);
      await gerar(personal, orfa).expect(200);
      await prisma.usoCotaProfissionalIa.update({
        where: { userId_chaveIdempotencia: { userId: personal.id, chaveIdempotencia: orfa.id } }, data: estado,
      });

      expect(await recentes(personal, vinculo.id)).toEqual([paga.id]);
      const { body } = await gerar(personal, orfa).expect(409);
      expect(body.code).toBe('GERACAO_IA_ID_REUTILIZADO');
      expect(body).not.toHaveProperty('proposta');
      expect((await uso(personal, orfa.id)).estado).toBe(estado.estado);
      expect(await consumidos(personal)).toBe(1);
      expect(ia.pedidos).toHaveLength(2);
    });

    it('reserva que vence enquanto a IA responde não é confirmada: com o crédito já usado por outro pedido, o consumo não passa da cota', async () => {
      const { personal, vinculo } = await cenario();
      await consumirTudoMenos(personal, 1);
      const lento = pedido(vinculo.id);
      const outro = pedido(vinculo.id);
      ia.responder(async () => {
        // A validade da reserva passa e outro pedido usa o crédito que ela segurava.
        await prisma.usoCotaProfissionalIa.update({
          where: { userId_chaveIdempotencia: { userId: personal.id, chaveIdempotencia: lento.id } }, data: { expiraEm: em(-1) },
        });
        await gerar(personal, outro).expect(200);
        return concluida();
      }, concluida());

      const { body } = await gerar(personal, lento).expect(503);

      expect(body.code).toBe('IA_INDISPONIVEL');
      expect(await consumidos(personal)).toBe(creditos);
      expect(await prisma.geracaoTreinoIa.count({ where: { id: lento.id } })).toBe(0);
      expect(await recentes(personal, vinculo.id)).toEqual([outro.id]);
      expect((await uso(personal, lento.id)).estado).toBe('LIBERADO');
      // A nova tentativa pede crédito como um pedido novo e encontra a cota esgotada.
      expect((await gerar(personal, lento).expect(403)).body.code).toBe('COTA_IA_SEM_CREDITO');
      expect(await consumidos(personal)).toBe(creditos);
    });

    it('reserva vencida com saldo: a nova tentativa do mesmo pedido retoma a reserva e consome um só crédito', async () => {
      const { personal, vinculo } = await cenario();
      const dados = pedido(vinculo.id);
      const { vigenciaInicio } = await prisma.assinaturaProfissional.findUniqueOrThrow({ where: { userId: personal.id } });
      // Como fica a reserva de um pedido cujo processo morreu há mais tempo que a validade.
      await prisma.usoCotaProfissionalIa.create({ data: {
        userId: personal.id, chaveIdempotencia: dados.id, operacao: 'GERACAO_TREINO', estado: 'RESERVADO',
        periodoInicio: vigenciaInicio!, reservadoEm: em(-1), expiraEm: em(-1),
      } });
      ia.responder(concluida());

      await gerar(personal, dados).expect(200);

      expect(await usos(personal)).toHaveLength(1);
      expect(await consumidos(personal)).toBe(1);
      expect(await saldo(personal)).toBe(creditos - 1);
    });

    it('reserva ainda válida de um pedido interrompido responde GERACAO_IA_EM_ANDAMENTO sem chamar a IA', async () => {
      const { personal, vinculo } = await cenario();
      const dados = pedido(vinculo.id);
      const { vigenciaInicio } = await prisma.assinaturaProfissional.findUniqueOrThrow({ where: { userId: personal.id } });
      await prisma.usoCotaProfissionalIa.create({ data: {
        userId: personal.id, chaveIdempotencia: dados.id, operacao: 'GERACAO_TREINO', estado: 'RESERVADO',
        periodoInicio: vigenciaInicio!, reservadoEm: new Date(), expiraEm: em(1),
      } });
      expect((await gerar(personal, dados).expect(409)).body.code).toBe('GERACAO_IA_EM_ANDAMENTO');
      expect(ia.pedidos).toHaveLength(0);
    });
  });

  describe('rodadas de perguntas', () => {
    const respostas = (quantas: number) => Array.from({ length: quantas }, (_, i) => ({ pergunta: `Pergunta ${i}?`, resposta: 'Resposta' }));

    it('aceita as respostas acumuladas até o limite e informa à IA quantas perguntas ainda cabem', async () => {
      const { personal, vinculo } = await cenario();
      ia.responder({ tipo: 'informacao-insuficiente', perguntas: ['Mais uma?'] }, concluida());

      const { body } = await gerar(personal, pedido(vinculo.id, { respostas: respostas(19) })).expect(200);
      expect(body).toMatchObject({ estado: 'perguntas', perguntas: ['Mais uma?'] });
      await gerar(personal, pedido(vinculo.id, { respostas: respostas(20) })).expect(200);

      expect(ia.pedidos.map(({ maximoPerguntas }) => maximoPerguntas)).toEqual([1, 0]);
      expect(await saldo(personal)).toBe(creditos - 1);
    });

    it('IA que pergunta além do que cabe é falha (503, sem crédito), nunca perguntas que o pedido seguinte não poderia levar', async () => {
      const { personal, vinculo } = await cenario();
      ia.responder({ tipo: 'informacao-insuficiente', perguntas: ['Uma?', 'Duas?'] });
      const { body } = await gerar(personal, pedido(vinculo.id, { respostas: respostas(19) })).expect(503);
      expect(body.code).toBe('IA_INDISPONIVEL');
      expect(await saldo(personal)).toBe(creditos);
    });

    it('mais respostas que o limite é 400 antes de qualquer reserva', async () => {
      const { personal, vinculo } = await cenario();
      await gerar(personal, pedido(vinculo.id, { respostas: respostas(21) })).expect(400);
      expect(await usos(personal)).toHaveLength(0);
      expect(ia.pedidos).toHaveLength(0);
    });

    it('perguntas repetidas pela IA chegam uma vez só', async () => {
      const { personal, vinculo } = await cenario();
      ia.responder({ tipo: 'informacao-insuficiente', perguntas: ['Quantos dias?', 'quantos  dias?', 'Quais equipamentos?'] });
      const { body } = await gerar(personal, pedido(vinculo.id)).expect(200);
      expect(body.perguntas).toEqual(['Quantos dias?', 'Quais equipamentos?']);
    });
  });

  describe('gerações recentes e regras do banco', () => {
    it('o personal reabre as três propostas mais recentes do vínculo; outro personal e o vínculo encerrado não', async () => {
      const { personal, vinculo } = await cenario();
      const outro = await cenario();
      ia.responder(concluida(), concluida(), concluida(), concluida());
      const ids: string[] = [];
      for (let i = 0; i < 4; i += 1) ids.push((await gerar(personal, pedido(vinculo.id)).expect(200)).body.id);

      const { body } = await get(personal, `${rota}?vinculoId=${vinculo.id}`).expect(200).expect('Cache-Control', 'no-store');

      expect(body.map(({ id }: { id: string }) => id)).toEqual([ids[3], ids[2], ids[1]]);
      expect(body[0]).toMatchObject({ estado: 'proposta', vinculoId: vinculo.id, proposta: { fichas: [{ nome: 'Treino A' }] } });
      await get(outro.personal, `${rota}?vinculoId=${vinculo.id}`).expect(404);
      await get(vinculo.aluno, `${rota}?vinculoId=${vinculo.id}`).expect(403);
      await prisma.vinculoAcompanhamento.update({ where: { id: vinculo.id }, data: { encerradoEm: new Date() } });
      await get(personal, `${rota}?vinculoId=${vinculo.id}`).expect(404);
    });

    it('o banco recusa geração apontando o vínculo de outro personal e uma segunda geração com o mesmo id', async () => {
      const { personal, vinculo } = await cenario();
      const outro = await cenario();
      const linha = (personalId: string, vinculoId: string, id: string = randomUUID()) => ({ id, personalId, vinculoId, tipo: 'ficha', impressao: 'x', proposta: {} });

      await expect(prisma.geracaoTreinoIa.create({ data: linha(personal.id, outro.vinculo.id) })).rejects.toMatchObject({ code: 'P2003' });
      const criada = await prisma.geracaoTreinoIa.create({ data: linha(personal.id, vinculo.id) });
      await expect(prisma.geracaoTreinoIa.create({ data: linha(personal.id, vinculo.id, criada.id) })).rejects.toMatchObject({ code: 'P2002' });
    });

    it('apagar a conta do personal apaga as gerações dela', async () => {
      const { personal, vinculo } = await cenario();
      ia.responder(concluida());
      await gerar(personal, pedido(vinculo.id)).expect(200);
      await prisma.user.delete({ where: { id: personal.id } });
      expect(await prisma.geracaoTreinoIa.count({ where: { personalId: personal.id } })).toBe(0);
    });
  });
});
