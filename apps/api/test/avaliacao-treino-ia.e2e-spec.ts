import { randomUUID } from 'node:crypto';

import type { AvaliacaoTreinoIaConcluida, AvaliarTreinoIa, PrescricaoRecebida } from '@academia/contracts';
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
import type { PropostaAlteracaoGerada, RelatorioAvaliacaoGerado, RespostaIa } from '../src/ia-treino/provedor-ia-treino';
import { ProvedorIaTreinoEmMemoria } from '../src/ia-treino/provedor-ia-treino-em-memoria';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildValidationPipe } from '../src/validation';

process.env.JWT_ACCESS_SECRET = randomUUID().repeat(2);
process.env.DATABASE_URL ||= 'postgresql://academia:academia@localhost:5433/academia_db';

const api = '/api/v1';
const rota = '/ia/treinos/avaliacoes';
// Curto: a parte local do e-mail (prefixo + UUID) precisa caber em 64 caracteres.
const prefixo = `aia-${randomUUID().slice(0, 8)}`;
const DIA = 24 * 60 * 60 * 1_000;
const em = (dias: number) => new Date(Date.now() + dias * DIA);
const creditos = COTA_PROFISSIONAL_IA.creditosPorPeriodo;
interface Conta { id: string; email: string; nome: string; token: string }

describe('Avaliação de treino com IA (PostgreSQL)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let assinatura: AssinaturaProfissionalService;
  let ia: ProvedorIaTreinoEmMemoria;
  const supino = `${prefixo}-supino`;
  const prancha = `${prefixo}-prancha`;
  const remada = `${prefixo}-remada`;
  const agachamento = `${prefixo}-agachamento`;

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

  /** Publica uma ficha pela rota de prescrição. O padrão tem supino (com recomendação e instruções) e prancha. */
  async function publicarFicha(personal: Conta, vinculoId: string, nome = 'Treino A', exercicioIds = [supino, prancha]): Promise<PrescricaoRecebida> {
    return (await post(personal, '/prescricoes', {
      id: randomUUID(), vinculoId, nome, exercicioIds,
      recomendacoes: exercicioIds.includes(supino) ? [{ exercicioId: supino, series: 3, repeticoes: 10, cargaKg: 40 }] : [],
    }).expect(200)).body;
  }

  /** Personal com assinatura, um aluno vinculado e uma ficha publicada. */
  async function cenario() {
    const personal = await personalCom();
    const vinculo = await vincular(personal);
    const ficha = await publicarFicha(personal, vinculo.id);
    return { personal, vinculo, ficha };
  }

  async function consumirTudoMenos(personal: Conta, sobra: number) {
    const agora = new Date();
    const { vigenciaInicio } = await prisma.assinaturaProfissional.findUniqueOrThrow({ where: { userId: personal.id } });
    await prisma.usoCotaProfissionalIa.createMany({ data: Array.from({ length: creditos - sobra }, () => ({
      userId: personal.id, chaveIdempotencia: randomUUID(), operacao: 'AVALIACAO_TREINO' as const, estado: 'CONFIRMADO' as const,
      periodoInicio: vigenciaInicio!, reservadoEm: agora, expiraEm: agora, confirmadoEm: agora,
    })) });
  }

  const pedido = (vinculoId: string, extra: Partial<AvaliarTreinoIa> = {}): AvaliarTreinoIa => ({ id: randomUUID(), vinculoId, ...extra });
  const avaliar = (conta: Conta, dados: AvaliarTreinoIa) => post(conta, rota, dados);
  const decidir = (conta: Conta, id: string, numero: number, decisao: 'aprovar' | 'rejeitar') => post(conta, `${rota}/${id}/propostas/${numero}/decisao`, { decisao });
  const recentes = async (conta: Conta, vinculoId: string): Promise<AvaliacaoTreinoIaConcluida[]> => (await get(conta, `${rota}?vinculoId=${vinculoId}`).expect(200)).body;
  const saldo = async (conta: Conta): Promise<number> => (await get(conta, '/assinatura-profissional/cota-ia').expect(200)).body.saldo;
  const usos = (conta: Conta) => prisma.usoCotaProfissionalIa.findMany({ where: { userId: conta.id } });
  const consumidos = (conta: Conta) => prisma.usoCotaProfissionalIa.count({ where: { userId: conta.id, estado: 'CONFIRMADO' } });
  const fichaAtual = async (conta: Conta, id: string): Promise<PrescricaoRecebida> => (await get(conta, `/prescricoes/${id}`).expect(200)).body;
  const versoes = (id: string) => prisma.versaoPrescricao.count({ where: { prescricaoId: id } });

  const ajuste: PropostaAlteracaoGerada = { ficha: 0, tipo: 'ajustar', exercicioId: supino, series: 4, repeticoes: 8, cargaKg: 45, justificativa: 'Carga estagnada há três sessões.' };
  const adicao: PropostaAlteracaoGerada = { ficha: 0, tipo: 'adicionar', novoExercicioId: remada, series: 3, repeticoes: 12, justificativa: 'Falta volume de costas.' };
  const relatorio = (propostas: PropostaAlteracaoGerada[] = [ajuste, adicao]): RespostaIa<RelatorioAvaliacaoGerado> => ({ tipo: 'concluida', resultado: {
    pontosFortes: ['Boa frequência semanal.'],
    problemas: [
      { categoria: 'volume', descricao: 'Pouco volume de costas.' }, { categoria: 'progressao', descricao: 'Supino sem progressão.' },
      { categoria: 'aderencia', descricao: 'Duas sessões perdidas no mês.' },
    ],
    propostas,
  } });

  /** Avaliação concluída com as propostas dadas; devolve o relatório entregue ao personal. */
  async function avaliada(propostas?: PropostaAlteracaoGerada[]) {
    const base = await cenario();
    ia.responderAvaliacao(relatorio(propostas));
    const { body } = await avaliar(base.personal, pedido(base.vinculo.id)).expect(200);
    return { ...base, avaliacao: body as AvaliacaoTreinoIaConcluida };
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
      { id: remada, name: `${prefixo} Remada curvada`, trackingType: 'reps_load' },
      { id: agachamento, name: `${prefixo} Agachamento livre`, trackingType: 'reps_load' },
    ].map((exercicio) => ({
      ...exercicio, normalizedName: exercicio.name.toLowerCase(), groupMuscle: 'peito', category: 'forca', isCustom: false,
      createdAt: agora, updatedAt: agora,
    })) });
  });

  beforeEach(() => ia.limpar());
  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    await prisma?.user.deleteMany({ where: { email: { startsWith: prefixo } } });
    await prisma?.exercise.deleteMany({ where: { id: { startsWith: prefixo } } });
    await app?.close();
  });

  describe('avaliação concluída', () => {
    it('devolve o relatório em três partes, consome UM Crédito de IA e não altera nenhuma ficha', async () => {
      const { personal, vinculo, ficha } = await cenario();
      ia.responderAvaliacao(relatorio());
      const dados = pedido(vinculo.id, { orientacoes: 'Olhe o volume de costas' });

      const { body } = await avaliar(personal, dados).expect(200).expect('Cache-Control', 'no-store');

      expect(body).toEqual({
        id: dados.id, vinculoId: vinculo.id, estado: 'relatorio', concluidaEm: expect.any(String),
        pontosFortes: ['Boa frequência semanal.'],
        problemas: [
          { categoria: 'volume', descricao: 'Pouco volume de costas.' }, { categoria: 'progressao', descricao: 'Supino sem progressão.' },
          { categoria: 'aderencia', descricao: 'Duas sessões perdidas no mês.' },
        ],
        propostas: [
          {
            numero: 1, prescricaoId: ficha.id, nomeFicha: 'Treino A', tipo: 'ajustar', estado: 'pendente', justificativa: 'Carga estagnada há três sessões.',
            exercicio: { id: supino, nome: `${prefixo} Supino reto`, tipo: 'reps_load' }, recomendacao: { series: 4, repeticoes: 8, cargaKg: 45 },
          },
          {
            numero: 2, prescricaoId: ficha.id, nomeFicha: 'Treino A', tipo: 'adicionar', estado: 'pendente', justificativa: 'Falta volume de costas.',
            novoExercicio: { id: remada, nome: `${prefixo} Remada curvada`, tipo: 'reps_load' }, recomendacao: { series: 3, repeticoes: 12 },
          },
        ],
      });
      expect(await saldo(personal)).toBe(creditos - 1);
      expect(await usos(personal)).toEqual([expect.objectContaining({ chaveIdempotencia: dados.id, operacao: 'AVALIACAO_TREINO', estado: 'CONFIRMADO' })]);
      // Nada mudou para o aluno: a ficha segue na versão 1, igual à publicada.
      expect(await versoes(ficha.id)).toBe(1);
      expect((await get(vinculo.aluno, '/prescricoes').expect(200)).body).toEqual([expect.objectContaining({ id: ficha.id, versao: 1, exercicios: ficha.exercicios })]);
    });

    it('relatório sem proposta de alteração também é uma avaliação concluída', async () => {
      const { personal, vinculo } = await cenario();
      ia.responderAvaliacao(relatorio([]));
      const { body } = await avaliar(personal, pedido(vinculo.id)).expect(200);
      expect(body.propostas).toEqual([]);
      expect(await saldo(personal)).toBe(creditos - 1);
    });

    it('vínculo sem ficha vigente não tem o que avaliar: 409 sem reservar crédito nem chamar a IA', async () => {
      const personal = await personalCom();
      const vinculo = await vincular(personal);
      const retirada = await publicarFicha(personal, vinculo.id);
      await post(personal, `/prescricoes/${retirada.id}/retirar`).expect(200);

      const { body } = await avaliar(personal, pedido(vinculo.id)).expect(409);

      expect(body.code).toBe('AVALIACAO_IA_SEM_FICHA');
      expect(await usos(personal)).toHaveLength(0);
      expect(ia.pedidosAvaliacao).toHaveLength(0);
    });
  });

  describe('dados enviados à IA', () => {
    it('manda só o que é deste vínculo: ficha, histórico e avaliação publicada; nada de outro aluno, de outro personal, de rascunho, de foto, de anexo ou da identidade do aluno', async () => {
      const personal = await personalCom();
      const vinculo = await vincular(personal);
      const ficha = await publicarFicha(personal, vinculo.id, 'FICHA-DO-VINCULO', [supino]);
      const sessao = (fichaDaSessao: PrescricaoRecebida, cargaKg: number) => prisma.sessaoPrescrita.create({ data: {
        id: randomUUID(), prescricaoId: fichaDaSessao.id, versao: fichaDaSessao.versao, iniciadaEm: em(-2), concluidaEm: em(-2),
        registros: { create: [{ exercicioId: supino, ordem: 0, repeticoes: 10, cargaKg }] },
      } });
      const avaliacaoFisica = (vinculoId: string, objetivos: string, publicada = true) => prisma.avaliacao.create({ data: {
        id: randomUUID(), vinculoId, data: new Date('2026-12-01'), objetivos, experiencia: 'Intermediário', pesoKg: 81, publicadaEm: publicada ? new Date() : null,
      } });
      await sessao(ficha, 47.5);
      const publicada = await avaliacaoFisica(vinculo.id, 'OBJETIVO-DO-VINCULO');
      await avaliacaoFisica(vinculo.id, 'RASCUNHO-PRIVADO', false);
      const foto = await prisma.fotoAvaliacao.create({ data: {
        avaliacaoId: publicada.id, tipo: 'image/jpeg', tamanho: 9, hash: 'HASH-DA-FOTO', partes: { create: [{ ordem: 0, conteudo: Buffer.from('BYTES-FOTO') }] },
      } });
      await prisma.conversaAcompanhamento.create({ data: {
        vinculoId: vinculo.id, vinculoAtualId: vinculo.id, alunoId: vinculo.aluno.id, iniciadoEm: em(-10),
        mensagens: { create: [{ autor: 'aluno', tentativaId: randomUUID(), texto: 'MENSAGEM-DO-CHAT', anexo: { create: {
          tipo: 'application/pdf', tamanho: 9, hash: 'a'.repeat(64), partes: { create: [{ ordem: 0, conteudo: Buffer.from('BYTES-ANEXO') }] },
        } } }] },
      } });
      // Outro aluno do MESMO personal.
      const outroAluno = await vincular(personal);
      await sessao(await publicarFicha(personal, outroAluno.id, 'FICHA-DE-OUTRO-ALUNO', [supino]), 99);
      await avaliacaoFisica(outroAluno.id, 'OBJETIVO-DE-OUTRO-ALUNO');
      // O MESMO aluno com OUTRO personal, sem compartilhar nada com este vínculo.
      const outroPersonal = await personalCom();
      const outroVinculo = await vincular(outroPersonal, vinculo.aluno);
      await sessao(await publicarFicha(outroPersonal, outroVinculo.id, 'FICHA-DE-OUTRO-PERSONAL', [supino]), 123);
      await avaliacaoFisica(outroVinculo.id, 'OBJETIVO-COM-OUTRO-PERSONAL');
      ia.responderAvaliacao(relatorio([]));

      await avaliar(personal, pedido(vinculo.id, { orientacoes: 'Sem impacto', respostas: [{ pergunta: 'Qual o objetivo?', resposta: 'Hipertrofia' }] })).expect(200);

      const [recebido] = ia.pedidosAvaliacao;
      expect(recebido.contexto.fichas).toEqual([{ nome: 'FICHA-DO-VINCULO', exercicios: [
        { exercicioId: supino, nome: `${prefixo} Supino reto`, tipo: 'reps_load', recomendacao: { series: 3, repeticoes: 10, cargaKg: 40 } },
      ] }]);
      expect(recebido.contexto.historico).toEqual([{
        concluidaEm: expect.any(String), nomeFicha: 'FICHA-DO-VINCULO', exercicios: [{ exercicioId: supino, nome: `${prefixo} Supino reto` }],
        registros: [{ exercicioId: supino, repeticoes: 10, cargaKg: 47.5 }],
      }]);
      expect(recebido.contexto.avaliacoes).toEqual([{
        data: '2026-12-01', objetivos: 'OBJETIVO-DO-VINCULO', experiencia: 'Intermediário', pesoKg: 81, circunferencias: [], testes: [],
      }]);
      expect(recebido.preferencias).toEqual({ orientacoes: 'Sem impacto', respostas: [{ pergunta: 'Qual o objetivo?', resposta: 'Hipertrofia' }] });
      expect(recebido.maximoPerguntas).toBe(19);
      expect(recebido.catalogo).toEqual(expect.arrayContaining([expect.objectContaining({ id: remada, tipo: 'reps_load' })]));

      const enviado = JSON.stringify(recebido);
      for (const proibido of [
        'OUTRO-ALUNO', 'OUTRO-PERSONAL', 'RASCUNHO-PRIVADO', 'MENSAGEM-DO-CHAT', 'BYTES', 'HASH-DA-FOTO', foto.id, publicada.id, ficha.id,
        vinculo.aluno.id, vinculo.aluno.email, vinculo.aluno.nome, vinculo.id, personal.id,
      ]) expect(enviado).not.toContain(proibido);
      expect(enviado).not.toMatch(/foto|anexo|image\//i);
    });

    it('ficha retirada não é avaliada nem pode receber proposta', async () => {
      const { personal, vinculo } = await cenario();
      const retirada = await publicarFicha(personal, vinculo.id, 'FICHA-RETIRADA');
      await post(personal, `/prescricoes/${retirada.id}/retirar`).expect(200);
      ia.responderAvaliacao(relatorio([{ ...ajuste, ficha: 1 }]));

      await avaliar(personal, pedido(vinculo.id)).expect(503);

      expect(ia.pedidosAvaliacao[0].contexto.fichas.map(({ nome }) => nome)).toEqual(['Treino A']);
      expect(await saldo(personal)).toBe(creditos);
    });
  });

  describe('o que não consome crédito', () => {
    it('faltando informação essencial, a IA pergunta em vez de avaliar: nenhum crédito, nenhuma avaliação gravada', async () => {
      const { personal, vinculo } = await cenario();
      ia.responderAvaliacao({ tipo: 'informacao-insuficiente', perguntas: ['Qual o objetivo do aluno?', 'qual o  objetivo do aluno?'] }, relatorio());
      const dados = pedido(vinculo.id);

      const { body } = await avaliar(personal, dados).expect(200);

      expect(body).toEqual({ id: dados.id, estado: 'perguntas', perguntas: ['Qual o objetivo do aluno?'] });
      expect(await saldo(personal)).toBe(creditos);
      expect(await usos(personal)).toEqual([expect.objectContaining({ estado: 'LIBERADO', motivoLiberacao: 'INFORMACAO_INSUFICIENTE' })]);
      expect(await prisma.avaliacaoTreinoIa.count({ where: { personalId: personal.id } })).toBe(0);
      // Com a resposta, o pedido novo avalia e consome um só crédito.
      await avaliar(personal, pedido(vinculo.id, { respostas: [{ pergunta: 'Qual o objetivo do aluno?', resposta: 'Hipertrofia' }] })).expect(200);
      expect(await saldo(personal)).toBe(creditos - 1);
    });

    it.each([
      ['a IA falha', () => new Error('provedor fora do ar')],
      ['a proposta aponta exercício que não está na ficha', () => relatorio([{ ...ajuste, exercicioId: agachamento }])],
      ['a proposta traz exercício fora do catálogo do personal', () => relatorio([{ ...adicao, novoExercicioId: 'inventado' }])],
      ['a proposta aponta ficha que não existe', () => relatorio([{ ...ajuste, ficha: 3 }])],
      ['o ajuste proposto é igual à recomendação atual da ficha', () => relatorio([{ ficha: 0, tipo: 'ajustar', exercicioId: supino, series: 3, repeticoes: 10, cargaKg: 40, justificativa: 'x' }])],
      ['duas propostas tocam o mesmo exercício', () => relatorio([ajuste, { ficha: 0, tipo: 'remover', exercicioId: supino, justificativa: 'x' }])],
      ['a justificativa passa do limite de tamanho', () => relatorio([{ ...ajuste, justificativa: 'a'.repeat(501) }])],
      ['o relatório vem vazio', (): RespostaIa<RelatorioAvaliacaoGerado> => ({ tipo: 'concluida', resultado: { pontosFortes: [], problemas: [], propostas: [] } })],
    ])('quando %s, responde IA_INDISPONIVEL sem consumir crédito nem gravar', async (_, resposta) => {
      const { personal, vinculo } = await cenario();
      ia.responderAvaliacao(resposta());

      const { body } = await avaliar(personal, pedido(vinculo.id)).expect(503);

      expect(body.code).toBe('IA_INDISPONIVEL');
      expect(JSON.stringify(body)).not.toContain('provedor fora do ar');
      expect(await saldo(personal)).toBe(creditos);
      expect(await usos(personal)).toEqual([expect.objectContaining({ estado: 'LIBERADO', motivoLiberacao: 'FALHA' })]);
      expect(await prisma.avaliacaoTreinoIa.count({ where: { personalId: personal.id } })).toBe(0);
    });

    it('sem provedor configurado (o padrão fora dos testes) a avaliação falha sem consumir', async () => {
      const { personal, vinculo } = await cenario();
      expect((await avaliar(personal, pedido(vinculo.id)).expect(503)).body.code).toBe('IA_INDISPONIVEL');
      expect(await saldo(personal)).toBe(creditos);
    });

    it('IA que pergunta além do que o pedido comporta é falha; mais respostas que o limite é 400 sem reserva', async () => {
      const { personal, vinculo } = await cenario();
      const respostas = (quantas: number) => Array.from({ length: quantas }, (_, i) => ({ pergunta: `Pergunta ${i}?`, resposta: 'Resposta' }));
      ia.responderAvaliacao({ tipo: 'informacao-insuficiente', perguntas: ['Uma?', 'Duas?'] });

      await avaliar(personal, pedido(vinculo.id, { respostas: respostas(19) })).expect(503);
      await avaliar(personal, pedido(vinculo.id, { respostas: respostas(21) })).expect(400);

      expect(ia.pedidosAvaliacao.map(({ maximoPerguntas }) => maximoPerguntas)).toEqual([1]);
      expect(await saldo(personal)).toBe(creditos);
    });
  });

  describe('cota e gates', () => {
    const recusado = async (conta: Conta, vinculoId: string, status: number, code?: string) => {
      const { body } = await avaliar(conta, pedido(vinculoId)).expect(status);
      expect(body.code).toBe(code);
      expect(ia.pedidosAvaliacao).toHaveLength(0);
      return body;
    };

    it('sem saldo, recusa com COTA_IA_SEM_CREDITO sem chamar a IA', async () => {
      const { personal, vinculo } = await cenario();
      await consumirTudoMenos(personal, 0);
      await recusado(personal, vinculo.id, 403, 'COTA_IA_SEM_CREDITO');
      expect(await saldo(personal)).toBe(0);
    });

    it('a cota é a mesma da geração: o último crédito gasto numa avaliação recusa a geração seguinte', async () => {
      const { personal, vinculo } = await cenario();
      await consumirTudoMenos(personal, 1);
      ia.responderAvaliacao(relatorio());
      await avaliar(personal, pedido(vinculo.id)).expect(200);
      const { body } = await post(personal, '/ia/treinos/geracoes', { id: randomUUID(), vinculoId: vinculo.id, tipo: 'ficha' }).expect(403);
      expect(body.code).toBe('COTA_IA_SEM_CREDITO');
    });

    it('personal do piloto que nunca assinou não tem cota: COTA_IA_SEM_ASSINATURA_VIGENTE', async () => {
      const personal = await personalCom(null);
      const vinculo = await vincular(personal);
      await publicarFicha(personal, vinculo.id);
      await recusado(personal, vinculo.id, 403, 'COTA_IA_SEM_ASSINATURA_VIGENTE');
    });

    it('no Prazo de tolerância o atendimento manual segue, mas a IA exige a assinatura vigente', async () => {
      const personal = await personalCom([em(-32), em(-2)]);
      const vinculo = await vincular(personal);
      await publicarFicha(personal, vinculo.id, 'Ficha manual na tolerância');
      await recusado(personal, vinculo.id, 403, 'COTA_IA_SEM_ASSINATURA_VIGENTE');
    });

    it('área profissional em Modo de consulta (assinatura vencida além da tolerância): ASSINATURA_EM_CONSULTA', async () => {
      const { personal, vinculo } = await cenario();
      const inicio = em(-60);
      await prisma.assinaturaProfissional.update({ where: { userId: personal.id }, data: { vigenciaInicio: inicio, vigenciaFim: em(-30) } });
      await recusado(personal, vinculo.id, 403, 'ASSINATURA_EM_CONSULTA');
      expect(await usos(personal)).toHaveLength(0);
    });

    it('vínculo em Modo de consulta pela redução de capacidade: VINCULO_EM_CONSULTA, e os demais alunos seguem', async () => {
      const { personal, vinculo } = await cenario();
      const outro = await vincular(personal);
      await publicarFicha(personal, outro.id);
      await prisma.vinculoEmConsulta.create({ data: { vinculoId: vinculo.id, personalId: personal.id } });
      await recusado(personal, vinculo.id, 403, 'VINCULO_EM_CONSULTA');
      ia.responderAvaliacao(relatorio([]));
      await avaliar(personal, pedido(outro.id)).expect(200);
    });

    it('vínculo de outro personal, encerrado ou inexistente: 404 igual, sem reserva', async () => {
      const { personal, vinculo } = await cenario();
      const outro = await cenario();
      await recusado(personal, outro.vinculo.id, 404);
      await recusado(personal, randomUUID(), 404);
      await prisma.vinculoAcompanhamento.update({ where: { id: vinculo.id }, data: { encerradoEm: new Date() } });
      await recusado(personal, vinculo.id, 404);
      expect(await usos(personal)).toHaveLength(0);
    });

    it('o aluno não avalia nem lê avaliações, e a recusa não fala da assinatura do personal', async () => {
      const { personal, vinculo, avaliacao } = await avaliada();
      await prisma.assinaturaProfissional.update({ where: { userId: personal.id }, data: { vigenciaInicio: em(-60), vigenciaFim: em(-30) } });

      const respostas = [
        await avaliar(vinculo.aluno, pedido(vinculo.id)),
        await get(vinculo.aluno, `${rota}?vinculoId=${vinculo.id}`),
        await decidir(vinculo.aluno, avaliacao.id, 1, 'aprovar'),
      ];

      for (const { status, body } of respostas) {
        expect([403, 404]).toContain(status);
        expect(JSON.stringify(body)).not.toMatch(/assinatura|cota|cr[eé]dito|consulta/i);
      }
      expect(ia.pedidosAvaliacao).toHaveLength(1);
    });

    it('sem sessão: 401 nas três rotas', async () => {
      await http().post(`${api}${rota}`).send(pedido(randomUUID())).expect(401);
      await http().get(`${api}${rota}?vinculoId=${randomUUID()}`).expect(401);
      await http().post(`${api}${rota}/${randomUUID()}/propostas/1/decisao`).send({ decisao: 'aprovar' }).expect(401);
    });
  });

  describe('idempotência e concorrência', () => {
    it('dois personais com o MESMO id ao mesmo tempo: quem conclui depois recebe 409, sem erro interno e sem crédito', async () => {
      const lento = await cenario();
      const rapido = await cenario();
      const id = randomUUID();
      ia.responderAvaliacao(async () => {
        await avaliar(rapido.personal, pedido(rapido.vinculo.id, { id })).expect(200);
        return relatorio();
      }, relatorio());

      const { body } = await avaliar(lento.personal, pedido(lento.vinculo.id, { id })).expect(409);

      expect(body.code).toBe('AVALIACAO_IA_ID_REUTILIZADO');
      expect(body).not.toHaveProperty('pontosFortes');
      expect(await saldo(lento.personal)).toBe(creditos);
      expect(await usos(lento.personal)).toEqual([expect.objectContaining({ estado: 'LIBERADO', motivoLiberacao: 'FALHA' })]);
      expect(await recentes(lento.personal, lento.vinculo.id)).toEqual([]);
      expect(await saldo(rapido.personal)).toBe(creditos - 1);
      expect((await recentes(rapido.personal, rapido.vinculo.id)).map((item) => item.id)).toEqual([id]);
    });

    it('repetir o MESMO pedido devolve o mesmo relatório, sem chamar a IA de novo nem consumir outro crédito', async () => {
      const { personal, vinculo } = await cenario();
      ia.responderAvaliacao(relatorio());
      const dados = pedido(vinculo.id, { orientacoes: 'Foco em costas' });

      const primeira = (await avaliar(personal, dados).expect(200)).body;
      const segunda = (await avaliar(personal, dados).expect(200)).body;

      expect(segunda).toEqual(primeira);
      expect(ia.pedidosAvaliacao).toHaveLength(1);
      expect(await saldo(personal)).toBe(creditos - 1);
    });

    it('o mesmo pedido enviado várias vezes ao mesmo tempo chama a IA uma vez e consome um crédito', async () => {
      const { personal, vinculo } = await cenario();
      ia.responderAvaliacao(() => new Promise((resolver) => setTimeout(() => resolver(relatorio()), 200)));
      const dados = pedido(vinculo.id);

      const respostas = await Promise.all(Array.from({ length: 8 }, () => avaliar(personal, dados)));

      const sucesso = respostas.filter(({ status }) => status === 200);
      const emAndamento = respostas.filter(({ status }) => status === 409);
      expect(sucesso.length).toBeGreaterThanOrEqual(1);
      expect(sucesso.length + emAndamento.length).toBe(8);
      expect(emAndamento.every(({ body }) => body.code === 'AVALIACAO_IA_EM_ANDAMENTO')).toBe(true);
      expect(new Set(sucesso.map(({ body }) => JSON.stringify(body))).size).toBe(1);
      expect(ia.pedidosAvaliacao).toHaveLength(1);
      expect(await saldo(personal)).toBe(creditos - 1);
    });

    it('com um crédito, vários pedidos distintos ao mesmo tempo: só um conclui e o consumo não passa da cota', async () => {
      const { personal, vinculo } = await cenario();
      await consumirTudoMenos(personal, 1);
      ia.responderAvaliacao(...Array.from({ length: 6 }, () => relatorio()));

      const respostas = await Promise.all(Array.from({ length: 6 }, () => avaliar(personal, pedido(vinculo.id))));

      expect(respostas.filter(({ status }) => status === 200)).toHaveLength(1);
      expect(respostas.filter(({ status, body }) => status === 403 && body.code === 'COTA_IA_SEM_CREDITO')).toHaveLength(5);
      expect(await consumidos(personal)).toBe(creditos);
    });

    it('depois de uma falha, repetir o mesmo pedido tenta de novo e consome um só crédito', async () => {
      const { personal, vinculo } = await cenario();
      ia.responderAvaliacao(new Error('instável'), relatorio());
      const dados = pedido(vinculo.id);
      await avaliar(personal, dados).expect(503);
      await avaliar(personal, dados).expect(200);
      expect(await saldo(personal)).toBe(creditos - 1);
      expect(await usos(personal)).toHaveLength(1);
    });

    it('o mesmo id com outro conteúdo, de outro personal ou já usado por uma geração é 409 e não devolve relatório', async () => {
      const { personal, vinculo } = await cenario();
      const outro = await cenario();
      ia.responderAvaliacao(relatorio());
      ia.responder({ tipo: 'concluida', resultado: { fichas: [{ nome: 'Gerada', exercicios: [{ exercicioId: supino }] }] } });
      const dados = pedido(vinculo.id);
      await avaliar(personal, dados).expect(200);
      const geracao = { id: randomUUID(), vinculoId: vinculo.id, tipo: 'ficha' };
      await post(personal, '/ia/treinos/geracoes', geracao).expect(200);

      const recusas = [
        await avaliar(personal, { ...dados, orientacoes: 'Outro pedido' }).expect(409),
        await avaliar(outro.personal, { ...dados, vinculoId: outro.vinculo.id }).expect(409),
        await avaliar(personal, pedido(vinculo.id, { id: geracao.id })).expect(409),
      ];

      for (const { body } of recusas) {
        expect(body.code).toBe('AVALIACAO_IA_ID_REUTILIZADO');
        expect(body).not.toHaveProperty('pontosFortes');
      }
      expect(ia.pedidosAvaliacao).toHaveLength(1);
      expect(await saldo(outro.personal)).toBe(creditos);
    });
  });

  describe('relatório só é entregue com o Crédito de IA confirmado', () => {
    const erros = () => jest.spyOn(console, 'error').mockImplementation(() => undefined);

    it('a conclusão morre depois de confirmar e antes de terminar: nada fica gravado, o GET não entrega e o crédito volta', async () => {
      const { personal, vinculo } = await cenario();
      erros();
      const cota = app.get(CotaProfissionalIaService);
      const confirmar = cota.confirmarVigente.bind(cota);
      jest.spyOn(cota, 'confirmarVigente').mockImplementationOnce(async (...argumentos) => {
        expect((await confirmar(...argumentos)).resultado).toBe('confirmada');
        throw new Error('processo interrompido na conclusão');
      });
      ia.responderAvaliacao(relatorio(), relatorio());
      const dados = pedido(vinculo.id);

      await avaliar(personal, dados).expect(500);

      expect(await prisma.avaliacaoTreinoIa.count({ where: { id: dados.id } })).toBe(0);
      expect(await recentes(personal, vinculo.id)).toEqual([]);
      expect(await saldo(personal)).toBe(creditos);
      await avaliar(personal, dados).expect(200);
      expect(await consumidos(personal)).toBe(1);
    });

    it.each([
      ['reserva vencida', { estado: 'RESERVADO' as const, confirmadoEm: null, expiraEm: em(-1) }],
      ['reserva liberada', { estado: 'LIBERADO' as const, confirmadoEm: null, liberadoEm: new Date(), motivoLiberacao: 'FALHA' as const }],
    ])('relatório gravado com %s não sai no GET nem na repetição, e nenhuma proposta dele pode ser decidida', async (_, estado) => {
      const { personal, vinculo, ficha, avaliacao } = await avaliada();
      erros();
      await prisma.usoCotaProfissionalIa.update({
        where: { userId_chaveIdempotencia: { userId: personal.id, chaveIdempotencia: avaliacao.id } }, data: estado,
      });

      expect(await recentes(personal, vinculo.id)).toEqual([]);
      expect((await avaliar(personal, { id: avaliacao.id, vinculoId: vinculo.id }).expect(409)).body.code).toBe('AVALIACAO_IA_ID_REUTILIZADO');
      await decidir(personal, avaliacao.id, 1, 'aprovar').expect(404);
      expect(await versoes(ficha.id)).toBe(1);
      expect(await consumidos(personal)).toBe(0);
    });

    it('reserva que vence enquanto a IA responde não é confirmada: com o crédito já usado por outro pedido, o consumo não passa da cota', async () => {
      const { personal, vinculo } = await cenario();
      await consumirTudoMenos(personal, 1);
      const lento = pedido(vinculo.id);
      const outro = pedido(vinculo.id);
      ia.responderAvaliacao(async () => {
        await prisma.usoCotaProfissionalIa.update({
          where: { userId_chaveIdempotencia: { userId: personal.id, chaveIdempotencia: lento.id } }, data: { expiraEm: em(-1) },
        });
        await avaliar(personal, outro).expect(200);
        return relatorio();
      }, relatorio());

      const { body } = await avaliar(personal, lento).expect(503);

      expect(body.code).toBe('IA_INDISPONIVEL');
      expect(await consumidos(personal)).toBe(creditos);
      expect((await recentes(personal, vinculo.id)).map(({ id }) => id)).toEqual([outro.id]);
      expect((await avaliar(personal, lento).expect(403)).body.code).toBe('COTA_IA_SEM_CREDITO');
    });
  });

  describe('decisão do personal sobre cada proposta', () => {
    it('aprovar UMA proposta publica nova versão da ficha só com aquela alteração, com a autoria do personal', async () => {
      const { personal, vinculo, ficha, avaliacao } = await avaliada();

      const { body } = await decidir(personal, avaliacao.id, 1, 'aprovar').expect(200).expect('Cache-Control', 'no-store');

      expect(body.propostas.map(({ numero, estado }: { numero: number; estado: string }) => [numero, estado])).toEqual([[1, 'aprovada'], [2, 'pendente']]);
      expect(body.propostas[0].decididaEm).toEqual(expect.any(String));
      const atual = await fichaAtual(vinculo.aluno, ficha.id);
      expect(atual).toMatchObject({ id: ficha.id, versao: 2, nome: 'Treino A', autor: { id: personal.id, nome: 'Profissional CREF' } });
      // Só o supino mudou; a prancha ficou como estava e a remada da proposta 2 não entrou.
      expect(atual.exercicios).toEqual([
        { id: supino, nome: `${prefixo} Supino reto`, tipo: 'reps_load', recomendacao: { series: 4, repeticoes: 8, cargaKg: 45 } },
        { id: prancha, nome: `${prefixo} Prancha`, tipo: 'hold' },
      ]);
      // A aprovação não gasta crédito.
      expect(await saldo(personal)).toBe(creditos - 1);
    });

    it('rejeitar não altera nada: a ficha fica na mesma versão e a decisão fica registrada', async () => {
      const { personal, vinculo, ficha, avaliacao } = await avaliada();

      const { body } = await decidir(personal, avaliacao.id, 2, 'rejeitar').expect(200);

      expect(body.propostas.map(({ estado }: { estado: string }) => estado)).toEqual(['pendente', 'rejeitada']);
      expect(await versoes(ficha.id)).toBe(1);
      expect(await fichaAtual(vinculo.aluno, ficha.id)).toMatchObject({ versao: 1, exercicios: ficha.exercicios });
      expect((await recentes(personal, vinculo.id))[0].propostas[1].estado).toBe('rejeitada');
    });

    it('cada tipo de proposta aplicado em sequência compõe sobre a anterior, preservando ordem, recomendações e instruções', async () => {
      const personal = await personalCom();
      const vinculo = await vincular(personal);
      const ficha: PrescricaoRecebida = (await post(personal, '/prescricoes', {
        id: randomUUID(), vinculoId: vinculo.id, nome: 'Treino A', exercicioIds: [supino, prancha, agachamento],
        recomendacoes: [{ exercicioId: supino, series: 3, repeticoes: 10, cargaKg: 40 }, { exercicioId: prancha, series: 2, duracaoSegundos: 30 }],
        detalhesExercicios: [{ exercicioId: prancha, instrucoes: 'Quadril alinhado.' }],
      }).expect(200)).body;
      ia.responderAvaliacao(relatorio([
        { ficha: 0, tipo: 'substituir', exercicioId: supino, novoExercicioId: remada, series: 4, repeticoes: 8, justificativa: 'Equilibrar empurrar e puxar.' },
        { ficha: 0, tipo: 'remover', exercicioId: agachamento, justificativa: 'Dor relatada no joelho.' },
      ]));
      const { body: avaliacao } = await avaliar(personal, pedido(vinculo.id)).expect(200);

      await decidir(personal, avaliacao.id, 1, 'aprovar').expect(200);
      await decidir(personal, avaliacao.id, 2, 'aprovar').expect(200);

      const atual = await fichaAtual(personal, ficha.id);
      expect(atual.versao).toBe(3);
      expect(atual.exercicios).toEqual([
        { id: remada, nome: `${prefixo} Remada curvada`, tipo: 'reps_load', recomendacao: { series: 4, repeticoes: 8 } },
        { id: prancha, nome: `${prefixo} Prancha`, tipo: 'hold', recomendacao: { series: 2, duracaoSegundos: 30 }, instrucoes: 'Quadril alinhado.' },
      ]);
    });

    it('propostas de fichas diferentes: aprovar a de uma não toca a outra', async () => {
      const { personal, vinculo, ficha } = await cenario();
      const outra = await publicarFicha(personal, vinculo.id, 'Treino B', [prancha]);
      const posicao = (id: string) => [ficha.id, outra.id].sort().indexOf(id);
      ia.responderAvaliacao(relatorio([
        { ...ajuste, ficha: posicao(ficha.id) },
        { ficha: posicao(outra.id), tipo: 'adicionar', novoExercicioId: remada, justificativa: 'Falta puxada.' },
      ]));
      const { body: avaliacao } = await avaliar(personal, pedido(vinculo.id)).expect(200);
      expect(avaliacao.propostas.map(({ prescricaoId, nomeFicha }: { prescricaoId: string; nomeFicha: string }) => [prescricaoId, nomeFicha]))
        .toEqual([[ficha.id, 'Treino A'], [outra.id, 'Treino B']]);

      await decidir(personal, avaliacao.id, 2, 'aprovar').expect(200);

      expect(await versoes(ficha.id)).toBe(1);
      expect((await fichaAtual(personal, outra.id)).exercicios.map(({ id }) => id)).toEqual([prancha, remada]);
    });

    it('ficha alterada pelo personal depois da avaliação: a proposta é recusada com erro tipado e nada é sobrescrito', async () => {
      const { personal, ficha, avaliacao } = await avaliada();
      await post(personal, `/prescricoes/${ficha.id}/versoes`, { versaoBase: 1, nome: 'Treino A editado à mão', exercicioIds: [prancha] }).expect(200);

      const { body } = await decidir(personal, avaliacao.id, 1, 'aprovar').expect(409);

      expect(body.code).toBe('FICHA_ALTERADA_DESDE_A_AVALIACAO');
      const atual = await fichaAtual(personal, ficha.id);
      expect(atual).toMatchObject({ versao: 2, nome: 'Treino A editado à mão' });
      expect(atual.exercicios.map(({ id }) => id)).toEqual([prancha]);
      // A proposta segue pendente: o personal ainda pode rejeitá-la.
      expect((await decidir(personal, avaliacao.id, 1, 'rejeitar').expect(200)).body.propostas[0].estado).toBe('rejeitada');
    });

    it('ficha retirada depois da avaliação: a proposta é recusada do mesmo jeito', async () => {
      const { personal, ficha, avaliacao } = await avaliada();
      await post(personal, `/prescricoes/${ficha.id}/retirar`).expect(200);
      expect((await decidir(personal, avaliacao.id, 1, 'aprovar').expect(409)).body.code).toBe('FICHA_ALTERADA_DESDE_A_AVALIACAO');
      expect(await versoes(ficha.id)).toBe(1);
    });

    it('exercício proposto que saiu do catálogo do personal: PROPOSTA_IA_NAO_APLICAVEL, sem alterar a ficha', async () => {
      const personal = await personalCom();
      const vinculo = await vincular(personal);
      const ficha = await publicarFicha(personal, vinculo.id);
      const agora = new Date().toISOString();
      const proprio = await prisma.exercise.create({ data: {
        id: `${prefixo}-${randomUUID()}`, name: 'Exercício próprio', normalizedName: 'exercício próprio', trackingType: 'reps_only',
        groupMuscle: 'costas', category: 'forca', isCustom: true, userId: personal.id, createdAt: agora, updatedAt: agora,
      } });
      ia.responderAvaliacao(relatorio([{ ficha: 0, tipo: 'adicionar', novoExercicioId: proprio.id, justificativa: 'Variação.' }]));
      const { body: avaliacao } = await avaliar(personal, pedido(vinculo.id)).expect(200);
      await prisma.exercise.delete({ where: { id: proprio.id } });

      expect((await decidir(personal, avaliacao.id, 1, 'aprovar').expect(409)).body.code).toBe('PROPOSTA_IA_NAO_APLICAVEL');
      expect(await versoes(ficha.id)).toBe(1);
      expect((await recentes(personal, vinculo.id))[0].propostas[0].estado).toBe('pendente');
    });

    it('repetir a mesma decisão não publica outra versão; a decisão contrária é PROPOSTA_IA_JA_DECIDIDA', async () => {
      const { personal, ficha, avaliacao } = await avaliada();
      const primeira = (await decidir(personal, avaliacao.id, 1, 'aprovar').expect(200)).body;

      expect((await decidir(personal, avaliacao.id, 1, 'aprovar').expect(200)).body).toEqual(primeira);
      expect(await versoes(ficha.id)).toBe(2);
      expect((await decidir(personal, avaliacao.id, 1, 'rejeitar').expect(409)).body.code).toBe('PROPOSTA_IA_JA_DECIDIDA');
      await decidir(personal, avaliacao.id, 2, 'rejeitar').expect(200);
      expect((await decidir(personal, avaliacao.id, 2, 'aprovar').expect(409)).body.code).toBe('PROPOSTA_IA_JA_DECIDIDA');
      expect(await versoes(ficha.id)).toBe(2);
    });

    it('a mesma aprovação enviada várias vezes ao mesmo tempo publica uma versão só', async () => {
      const { personal, ficha, avaliacao } = await avaliada();
      const respostas = await Promise.all(Array.from({ length: 6 }, () => decidir(personal, avaliacao.id, 1, 'aprovar')));
      expect(respostas.map(({ status }) => status)).toEqual(Array(6).fill(200));
      expect(await versoes(ficha.id)).toBe(2);
    });

    it('duas propostas da mesma ficha aprovadas ao mesmo tempo entram as duas, uma versão cada', async () => {
      const { personal, ficha, avaliacao } = await avaliada();

      const respostas = await Promise.all([decidir(personal, avaliacao.id, 1, 'aprovar'), decidir(personal, avaliacao.id, 2, 'aprovar')]);

      expect(respostas.map(({ status }) => status)).toEqual([200, 200]);
      const atual = await fichaAtual(personal, ficha.id);
      expect(atual.versao).toBe(3);
      expect(atual.exercicios).toEqual([
        { id: supino, nome: `${prefixo} Supino reto`, tipo: 'reps_load', recomendacao: { series: 4, repeticoes: 8, cargaKg: 45 } },
        { id: prancha, nome: `${prefixo} Prancha`, tipo: 'hold' },
        { id: remada, nome: `${prefixo} Remada curvada`, tipo: 'reps_load', recomendacao: { series: 3, repeticoes: 12 } },
      ]);
      expect((await recentes(personal, ficha.vinculoId))[0].propostas.map(({ estado }) => estado)).toEqual(['aprovada', 'aprovada']);
    });

    it('só o personal dono decide: outro personal e avaliação ou proposta inexistente recebem 404, sem alterar nada', async () => {
      const { personal, ficha, avaliacao } = await avaliada();
      const outro = await cenario();

      await decidir(outro.personal, avaliacao.id, 1, 'aprovar').expect(404);
      await decidir(personal, randomUUID(), 1, 'aprovar').expect(404);
      await decidir(personal, avaliacao.id, 3, 'aprovar').expect(404);
      await decidir(personal, avaliacao.id, 0, 'aprovar').expect(400);
      await post(personal, `${rota}/${avaliacao.id}/propostas/1/decisao`, { decisao: 'talvez' }).expect(400);

      expect(await versoes(ficha.id)).toBe(1);
    });

    it('com o vínculo em Modo de consulta o personal ainda lê o relatório e rejeita, mas não aprova', async () => {
      const { personal, vinculo, ficha, avaliacao } = await avaliada();
      await prisma.vinculoEmConsulta.create({ data: { vinculoId: vinculo.id, personalId: personal.id } });

      expect((await decidir(personal, avaliacao.id, 1, 'aprovar').expect(403)).body.code).toBe('VINCULO_EM_CONSULTA');
      expect(await versoes(ficha.id)).toBe(1);
      expect(await recentes(personal, vinculo.id)).toHaveLength(1);
      await decidir(personal, avaliacao.id, 1, 'rejeitar').expect(200);
    });

    it('vínculo encerrado: nem ler nem decidir', async () => {
      const { personal, vinculo, ficha, avaliacao } = await avaliada();
      await prisma.vinculoAcompanhamento.update({ where: { id: vinculo.id }, data: { encerradoEm: new Date() } });
      await get(personal, `${rota}?vinculoId=${vinculo.id}`).expect(404);
      await decidir(personal, avaliacao.id, 1, 'aprovar').expect(404);
      await decidir(personal, avaliacao.id, 1, 'rejeitar').expect(404);
      expect(await versoes(ficha.id)).toBe(1);
    });
  });

  describe('avaliações recentes e regras do banco', () => {
    it('o personal reabre as três avaliações mais recentes do vínculo; outro personal não', async () => {
      const { personal, vinculo } = await cenario();
      const outro = await cenario();
      ia.responderAvaliacao(relatorio(), relatorio(), relatorio(), relatorio());
      const ids: string[] = [];
      for (let i = 0; i < 4; i += 1) ids.push((await avaliar(personal, pedido(vinculo.id)).expect(200)).body.id);

      const { body } = await get(personal, `${rota}?vinculoId=${vinculo.id}`).expect(200).expect('Cache-Control', 'no-store');

      expect(body.map(({ id }: { id: string }) => id)).toEqual([ids[3], ids[2], ids[1]]);
      expect(body[0]).toMatchObject({ estado: 'relatorio', vinculoId: vinculo.id, pontosFortes: ['Boa frequência semanal.'] });
      await get(outro.personal, `${rota}?vinculoId=${vinculo.id}`).expect(404);
    });

    it('o banco recusa avaliação apontando o vínculo de outro personal e uma segunda com o mesmo id', async () => {
      const { personal, vinculo } = await cenario();
      const outro = await cenario();
      const linha = (personalId: string, vinculoId: string, id: string = randomUUID()) => ({ id, personalId, vinculoId, impressao: 'x', relatorio: {}, propostas: [], fichas: {} });

      await expect(prisma.avaliacaoTreinoIa.create({ data: linha(personal.id, outro.vinculo.id) })).rejects.toMatchObject({ code: 'P2003' });
      const criada = await prisma.avaliacaoTreinoIa.create({ data: linha(personal.id, vinculo.id) });
      await expect(prisma.avaliacaoTreinoIa.create({ data: linha(personal.id, vinculo.id, criada.id) })).rejects.toMatchObject({ code: 'P2002' });
    });

    it('apagar a conta do personal apaga as avaliações dela', async () => {
      const { personal } = await avaliada();
      await prisma.user.delete({ where: { id: personal.id } });
      expect(await prisma.avaliacaoTreinoIa.count({ where: { personalId: personal.id } })).toBe(0);
    });
  });
});
