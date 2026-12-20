import type { AvaliarTreinoIa, PrescricaoRecebida, PropostaAlteracaoIa } from '@academia/contracts';
import { BadRequestException, ForbiddenException, type HttpException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import type { CotaProfissionalIaService } from '../cota-profissional-ia/cota-profissional-ia.service';
import type { ConteudoFicha } from '../prescricoes/prescricao-recomendacoes';
import { FichaMudouError, type PrescricoesService } from '../prescricoes/prescricoes.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { VinculoAcompanhamentoPolicy } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';

import { AvaliacaoTreinoIaService, conteudoComProposta } from './avaliacao-treino-ia.service';
import { catalogoParaIa, contextoComFichas } from './contexto-aluno-ia';
import type { ContextoAlunoIa, ExercicioDoCatalogoIa, PropostaAlteracaoGerada, RelatorioAvaliacaoGerado, RespostaIa } from './provedor-ia-treino';
import { ProvedorIaTreinoEmMemoria } from './provedor-ia-treino-em-memoria';

jest.mock('./contexto-aluno-ia');

const personal = 'personal-1';
const aluno = 'aluno-1';
const vinculoId = 'vinculo-1';
const contexto: ContextoAlunoIa = {
  fichas: [{ nome: 'Treino A', exercicios: [
    { exercicioId: 'supino', nome: 'Supino reto', tipo: 'reps_load', recomendacao: { series: 3, repeticoes: 10, cargaKg: 40 } },
    { exercicioId: 'prancha', nome: 'Prancha', tipo: 'hold' },
  ] }],
  historico: [], avaliacoes: [],
};
const catalogo: ExercicioDoCatalogoIa[] = [
  { id: 'supino', nome: 'Supino reto', tipo: 'reps_load', grupoMuscular: 'peito' },
  { id: 'prancha', nome: 'Prancha', tipo: 'hold', grupoMuscular: 'core' },
  { id: 'remada', nome: 'Remada curvada', tipo: 'reps_load', grupoMuscular: 'costas' },
];
const ajuste: PropostaAlteracaoGerada = { ficha: 0, tipo: 'ajustar', exercicioId: 'supino', series: 4, cargaKg: 45, justificativa: 'Carga estagnada.' };
const adicao: PropostaAlteracaoGerada = { ficha: 0, tipo: 'adicionar', novoExercicioId: 'remada', series: 3, justificativa: 'Falta volume de costas.' };
const relatorio = (propostas: PropostaAlteracaoGerada[] = [ajuste, adicao]): RespostaIa<RelatorioAvaliacaoGerado> => ({ tipo: 'concluida', resultado: {
  pontosFortes: ['Boa frequência.'], problemas: [{ categoria: 'progressao', descricao: 'Supino sem progressão.' }], propostas,
} });

type Estado = 'RESERVADO' | 'CONFIRMADO' | 'LIBERADO';

/** Cota falsa com a mesma máquina de estados da real (#134). */
class CotaFalsa {
  readonly usos = new Map<string, { estado: Estado; operacao: string; motivo?: string; vencida?: true }>();
  recusa: 'sem-assinatura-vigente' | 'sem-credito' | null = null;

  get consumidos() { return [...this.usos.values()].filter(({ estado }) => estado === 'CONFIRMADO').length; }

  async reservar({ chave, operacao }: { chave: string; operacao: string }) {
    const uso = this.usos.get(chave);
    if (uso && uso.operacao !== operacao) return { resultado: 'chave-de-outra-operacao' as const, operacaoGravada: uso.operacao };
    if (uso?.estado === 'CONFIRMADO') return { resultado: 'ja-concluida' as const };
    if (uso?.estado === 'RESERVADO') return { resultado: 'em-andamento' as const, expiraEm: new Date() };
    if (this.recusa) return { resultado: 'recusada' as const, motivo: this.recusa };
    this.usos.set(chave, { estado: 'RESERVADO', operacao });
    return { resultado: 'reservada' as const, expiraEm: new Date() };
  }

  confirmar = jest.fn(async () => { throw new Error('a avaliação não confirma fora da transação'); });

  confirmarVigente = jest.fn(async (_tx: unknown, _userId: string, chave: string) => {
    const uso = this.usos.get(chave);
    if (!uso) return { resultado: 'reserva-inexistente' as const };
    if (uso.estado === 'LIBERADO') return { resultado: 'reserva-liberada' as const };
    if (uso.estado === 'RESERVADO' && uso.vencida) return { resultado: 'reserva-vencida' as const };
    uso.estado = 'CONFIRMADO';
    return { resultado: 'confirmada' as const };
  });

  async consumido(_: string, chave: string, operacao: string) {
    const uso = this.usos.get(chave);
    return uso?.estado === 'CONFIRMADO' && uso.operacao === operacao;
  }

  async liberar(_: string, chave: string, motivo: string) {
    const uso = this.usos.get(chave);
    if (uso?.estado === 'RESERVADO') Object.assign(uso, { estado: 'LIBERADO', motivo });
    return { resultado: 'liberada' as const };
  }
}

interface Linha {
  id: string; personalId: string; vinculoId: string; impressao: string; relatorio: unknown; propostas: PropostaAlteracaoIa[];
  fichas: Record<string, number>; concluidaEm: Date;
}

const fichaInicial = (): PrescricaoRecebida => ({
  id: 'ficha-a', vinculoId, autor: { id: personal, nome: 'Personal' }, aluno: { id: aluno, nome: 'Aluno' }, nome: 'Treino A', versao: 3,
  publicadaEm: '2026-12-01T00:00:00.000Z',
  exercicios: [
    { id: 'supino', nome: 'Supino reto', tipo: 'reps_load', recomendacao: { series: 3, repeticoes: 10, cargaKg: 40 } },
    { id: 'prancha', nome: 'Prancha', tipo: 'hold', instrucoes: 'Quadril alinhado.' },
  ],
});

function criar(tempoLimite = 1_000) {
  const linhas = new Map<string, Linha>();
  const cota = new CotaFalsa();
  const ficha = fichaInicial();
  const publicados: ConteudoFicha[] = [];
  let relogio = 0;
  const recentes = (a: Linha, b: Linha) => b.concluidaEm.getTime() - a.concluidaEm.getTime();
  const avaliacaoTreinoIa = {
    findUnique: jest.fn(async ({ where }: { where: { id: string } }) => linhas.get(where.id) ?? null),
    findUniqueOrThrow: jest.fn(async ({ where }: { where: { id: string } }) => linhas.get(where.id)!),
    findMany: jest.fn(async ({ where }: { where: { id: { in: string[] } } }) => where.id.in.map((id) => linhas.get(id)!).sort(recentes)),
    create: jest.fn(async ({ data }: { data: Omit<Linha, 'concluidaEm'> }) => {
      if (linhas.has(data.id)) throw new Error('chave primária duplicada');
      const linha = { ...data, concluidaEm: new Date(Date.UTC(2026, 11, 20, 12, 0, relogio++)) };
      linhas.set(data.id, linha);
      return linha;
    }),
    update: jest.fn(async ({ where, data }: { where: { id: string }; data: Partial<Linha> }) => {
      const linha = { ...linhas.get(where.id)!, ...data };
      linhas.set(where.id, linha);
      return linha;
    }),
  };
  const paga = (linha: Linha, dono: string) => linha.personalId === dono && cota.usos.get(linha.id)?.estado === 'CONFIRMADO'
    && cota.usos.get(linha.id)?.operacao === 'AVALIACAO_TREINO';
  /** As duas consultas reais: a trava da decisão (por id) e a lista das recentes (por vínculo), ambas só com crédito CONFIRMADO. */
  const $queryRaw = jest.fn(async (sql: TemplateStringsArray, primeiro: string, dono: string, limite?: number) => {
    const todas = [...linhas.values()].filter((linha) => paga(linha, dono));
    if (sql.join('').includes('FOR UPDATE')) return todas.filter(({ id }) => id === primeiro).map(({ id }) => ({ id }));
    return todas.filter((linha) => linha.vinculoId === primeiro).sort(recentes).slice(0, limite).map(({ id }) => ({ id }));
  });
  const tx = { avaliacaoTreinoIa, $queryRaw };
  /** Transação falsa com desfazer: o que a operação gravou some se ela lançar. */
  const $transaction = jest.fn(async (operar: (cliente: unknown) => Promise<unknown>) => {
    const antes = {
      linhas: new Map(linhas), usos: new Map([...cota.usos].map(([chave, uso]) => [chave, { ...uso }])),
      ficha: structuredClone(ficha), publicados: publicados.length,
    };
    try {
      return await operar(tx);
    } catch (falha) {
      linhas.clear();
      antes.linhas.forEach((linha, id) => linhas.set(id, linha));
      cota.usos.clear();
      antes.usos.forEach((uso, chave) => cota.usos.set(chave, uso));
      Object.assign(ficha, antes.ficha);
      publicados.length = antes.publicados;
      throw falha;
    }
  });
  const vinculos = { exigirAcompanhamentoDoPersonal: jest.fn(async () => ({ personalId: personal, alunoId: aluno })) };
  /** Prescrições falsas: uma ficha só, com a mesma checagem de versão da real. */
  const prescricoes = {
    publicarVersaoNaTransacao: jest.fn(async (
      _tx: unknown, _personal: string, id: string, versaoBase: number, alterar: (vigente: PrescricaoRecebida) => ConteudoFicha,
    ) => {
      if (id !== ficha.id) throw new NotFoundException('Prescrição não encontrada.');
      if (ficha.versao !== versaoBase) throw new FichaMudouError();
      const conteudo = alterar(structuredClone(ficha));
      publicados.push(conteudo);
      ficha.versao += 1;
      ficha.exercicios = conteudo.exercicioIds.map((exercicioId) => ({ id: exercicioId, nome: exercicioId, tipo: 'reps_load' as const }));
      return structuredClone(ficha);
    }),
  };
  const provedor = new ProvedorIaTreinoEmMemoria();
  const service = new AvaliacaoTreinoIaService(
    { avaliacaoTreinoIa, $transaction } as unknown as PrismaService, vinculos as unknown as VinculoAcompanhamentoPolicy,
    cota as unknown as CotaProfissionalIaService, prescricoes as unknown as PrescricoesService, provedor, tempoLimite,
  );
  return { service, cota, provedor, vinculos, linhas, avaliacaoTreinoIa, prescricoes, ficha, publicados, tx };
}

let contador = 0;
const pedido = (extra: Partial<AvaliarTreinoIa> = {}): AvaliarTreinoIa => ({ id: `pedido-${++contador}`, vinculoId, ...extra });

async function recusa(promessa: Promise<unknown>): Promise<{ status: number; code?: string }> {
  const erro = await promessa.then(() => { throw new Error('deveria ter sido recusado'); }, (falha: HttpException) => falha);
  return { status: erro.getStatus(), code: (erro.getResponse() as { code?: string }).code };
}

/** Avaliação concluída com as duas propostas padrão. */
async function avaliada(propostas?: PropostaAlteracaoGerada[]) {
  const mundo = criar();
  mundo.provedor.responderAvaliacao(relatorio(propostas));
  const avaliacao = await mundo.service.avaliar(personal, pedido());
  if (avaliacao.estado !== 'relatorio') throw new Error('esperava relatório');
  return { ...mundo, avaliacao };
}

describe('AvaliacaoTreinoIaService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(contextoComFichas).mockResolvedValue({ contexto, fichas: [{ prescricaoId: 'ficha-a', versao: 3 }] });
    jest.mocked(catalogoParaIa).mockResolvedValue(catalogo);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  describe('avaliação concluída', () => {
    it('devolve o relatório em três partes, grava a avaliação com a versão de cada ficha e consome um crédito de AVALIACAO_TREINO', async () => {
      const { service, cota, provedor, linhas, prescricoes } = criar();
      provedor.responderAvaliacao(relatorio());
      const dados = pedido();

      const resultado = await service.avaliar(personal, dados);

      expect(resultado).toEqual({
        id: dados.id, vinculoId, estado: 'relatorio', concluidaEm: expect.any(String),
        pontosFortes: ['Boa frequência.'], problemas: [{ categoria: 'progressao', descricao: 'Supino sem progressão.' }],
        propostas: [
          {
            numero: 1, prescricaoId: 'ficha-a', nomeFicha: 'Treino A', tipo: 'ajustar', estado: 'pendente', justificativa: 'Carga estagnada.',
            exercicio: { id: 'supino', nome: 'Supino reto', tipo: 'reps_load' }, recomendacao: { series: 4, cargaKg: 45 },
          },
          {
            numero: 2, prescricaoId: 'ficha-a', nomeFicha: 'Treino A', tipo: 'adicionar', estado: 'pendente', justificativa: 'Falta volume de costas.',
            novoExercicio: { id: 'remada', nome: 'Remada curvada', tipo: 'reps_load' }, recomendacao: { series: 3 },
          },
        ],
      });
      expect(cota.usos.get(dados.id)).toEqual({ estado: 'CONFIRMADO', operacao: 'AVALIACAO_TREINO' });
      expect(linhas.get(dados.id)).toMatchObject({ personalId: personal, vinculoId, fichas: { 'ficha-a': 3 } });
      // Avaliar não altera nenhuma ficha.
      expect(prescricoes.publicarVersaoNaTransacao).not.toHaveBeenCalled();
    });

    it('exige o atendimento do vínculo e manda à IA só o contexto autorizado, as preferências, o catálogo e o que ainda cabe de perguntas', async () => {
      const { service, provedor, vinculos } = criar();
      provedor.responderAvaliacao(relatorio([]));
      const respostas = [{ pergunta: 'Qual o objetivo?', resposta: 'Hipertrofia' }];

      await service.avaliar(personal, pedido({ orientacoes: 'Olhe as costas', respostas }));

      expect(vinculos.exigirAcompanhamentoDoPersonal).toHaveBeenCalledWith(expect.anything(), personal, vinculoId, 'atendimento');
      expect(jest.mocked(contextoComFichas)).toHaveBeenCalledWith(expect.anything(), vinculoId, { personalId: personal, alunoId: aluno });
      expect(provedor.pedidosAvaliacao).toEqual([{ contexto, catalogo, maximoPerguntas: 19, preferencias: { orientacoes: 'Olhe as costas', respostas } }]);
      expect(provedor.pedidos).toEqual([]);
    });

    it('sem orientações nem respostas as preferências vão vazias', async () => {
      const { service, provedor } = criar();
      provedor.responderAvaliacao(relatorio([]));
      await service.avaliar(personal, pedido());
      expect(provedor.pedidosAvaliacao[0]).toMatchObject({ preferencias: { respostas: [] }, maximoPerguntas: 20 });
    });

    it('vínculo sem ficha vigente: AVALIACAO_IA_SEM_FICHA antes de reservar ou chamar a IA', async () => {
      const { service, cota, provedor } = criar();
      jest.mocked(contextoComFichas).mockResolvedValue({ contexto: { ...contexto, fichas: [] }, fichas: [] });
      expect(await recusa(service.avaliar(personal, pedido()))).toEqual({ status: 409, code: 'AVALIACAO_IA_SEM_FICHA' });
      expect(cota.usos.size).toBe(0);
      expect(provedor.pedidosAvaliacao).toHaveLength(0);
    });
  });

  describe('o que não consome crédito', () => {
    it('faltando informação essencial, devolve as perguntas sem repetição, não grava nada e libera a reserva', async () => {
      const { service, cota, provedor, linhas } = criar();
      provedor.responderAvaliacao({ tipo: 'informacao-insuficiente', perguntas: [' Qual o objetivo? ', 'qual o  OBJETIVO?'] });
      const dados = pedido();

      expect(await service.avaliar(personal, dados)).toEqual({ id: dados.id, estado: 'perguntas', perguntas: ['Qual o objetivo?'] });
      expect(cota.usos.get(dados.id)).toEqual({ estado: 'LIBERADO', operacao: 'AVALIACAO_TREINO', motivo: 'INFORMACAO_INSUFICIENTE' });
      expect(linhas.size).toBe(0);
    });

    it.each([
      ['a IA falha', new Error('provedor fora do ar')],
      ['a proposta aponta exercício fora da ficha', relatorio([{ ...ajuste, exercicioId: 'remada' }])],
      ['a proposta traz exercício fora do catálogo', relatorio([{ ...adicao, novoExercicioId: 'inventado' }])],
      ['o ajuste proposto é igual à recomendação atual', relatorio([{ ficha: 0, tipo: 'ajustar', exercicioId: 'supino', series: 3, repeticoes: 10, cargaKg: 40, justificativa: 'x' }])],
      ['a IA pergunta além do que o pedido comporta', { tipo: 'informacao-insuficiente' as const, perguntas: Array.from({ length: 10 }, (_item, i) => `Pergunta ${i}?`) }],
    ])('quando %s, responde IA_INDISPONIVEL, libera a reserva como falha e não grava', async (_, resposta) => {
      const { service, cota, provedor, linhas } = criar();
      provedor.responderAvaliacao(resposta);
      const dados = pedido({ respostas: Array.from({ length: 15 }, (_item, i) => ({ pergunta: `Anterior ${i}?`, resposta: 'x' })) });

      expect(await recusa(service.avaliar(personal, dados))).toEqual({ status: 503, code: 'IA_INDISPONIVEL' });
      expect(cota.usos.get(dados.id)).toEqual({ estado: 'LIBERADO', operacao: 'AVALIACAO_TREINO', motivo: 'FALHA' });
      expect(linhas.size).toBe(0);
    });

    it('sem provedor configurado (o padrão fora dos testes) a avaliação falha sem consumir', async () => {
      const { service, cota } = criar();
      expect(await recusa(service.avaliar(personal, pedido()))).toEqual({ status: 503, code: 'IA_INDISPONIVEL' });
      expect(cota.consumidos).toBe(0);
    });

    it('desiste da IA que não responde dentro do tempo limite e libera a reserva', async () => {
      const { service, cota, provedor } = criar(20);
      provedor.responderAvaliacao(() => new Promise(() => undefined));
      const dados = pedido();
      expect(await recusa(service.avaliar(personal, dados))).toEqual({ status: 503, code: 'IA_INDISPONIVEL' });
      expect(cota.usos.get(dados.id)?.estado).toBe('LIBERADO');
    });

    it('a mensagem de erro do provedor não chega ao personal', async () => {
      const { service, provedor } = criar();
      provedor.responderAvaliacao(new Error('detalhe interno do provedor'));
      const erro = await service.avaliar(personal, pedido()).catch((falha: HttpException) => falha) as HttpException;
      expect(JSON.stringify(erro.getResponse())).not.toContain('detalhe interno');
    });
  });

  describe('recusas antes de chamar a IA', () => {
    it.each([
      ['sem assinatura vigente', 'sem-assinatura-vigente' as const, 'COTA_IA_SEM_ASSINATURA_VIGENTE'],
      ['sem crédito', 'sem-credito' as const, 'COTA_IA_SEM_CREDITO'],
    ])('%s: 403 com o motivo e a IA não é chamada', async (_, motivo, code) => {
      const { service, cota, provedor } = criar();
      cota.recusa = motivo;
      expect(await recusa(service.avaliar(personal, pedido()))).toEqual({ status: 403, code });
      expect(provedor.pedidosAvaliacao).toHaveLength(0);
    });

    it('o gate do vínculo vem antes de tudo: sem vínculo ativo nem o contexto é lido', async () => {
      const { service, cota, vinculos } = criar();
      vinculos.exigirAcompanhamentoDoPersonal.mockRejectedValue(new NotFoundException('Vínculo ativo não encontrado.'));
      await expect(service.avaliar(personal, pedido())).rejects.toBeInstanceOf(NotFoundException);
      expect(cota.usos.size).toBe(0);
      expect(jest.mocked(contextoComFichas)).not.toHaveBeenCalled();
    });

    it('vínculo ou área profissional em Modo de consulta: o 403 do gate segue como veio', async () => {
      const { service, vinculos } = criar();
      vinculos.exigirAcompanhamentoDoPersonal.mockRejectedValue(new ForbiddenException({ statusCode: 403, code: 'VINCULO_EM_CONSULTA' }));
      expect(await recusa(service.avaliar(personal, pedido()))).toEqual({ status: 403, code: 'VINCULO_EM_CONSULTA' });
    });
  });

  describe('idempotência e crédito confirmado', () => {
    it('repetir o pedido concluído devolve o MESMO relatório, sem chamar a IA nem consumir outro crédito', async () => {
      const { service, cota, provedor } = criar();
      provedor.responderAvaliacao(relatorio());
      const dados = pedido();
      const primeira = await service.avaliar(personal, dados);

      expect(await service.avaliar(personal, dados)).toEqual(primeira);
      expect(provedor.pedidosAvaliacao).toHaveLength(1);
      expect(cota.consumidos).toBe(1);
    });

    it('pedido igual que chega enquanto o primeiro está na IA recebe AVALIACAO_IA_EM_ANDAMENTO', async () => {
      const { service, provedor } = criar();
      let responder!: (valor: RespostaIa<RelatorioAvaliacaoGerado>) => void;
      provedor.responderAvaliacao(() => new Promise((resolver) => { responder = resolver; }));
      const dados = pedido();
      const primeira = service.avaliar(personal, dados);
      await new Promise((resolver) => setImmediate(resolver));

      expect(await recusa(service.avaliar(personal, dados))).toEqual({ status: 409, code: 'AVALIACAO_IA_EM_ANDAMENTO' });
      responder(relatorio());
      expect((await primeira).estado).toBe('relatorio');
    });

    it('pedido igual que concluiu entre a leitura e a reserva: entrega o relatório dele sem chamar a IA', async () => {
      const { service, provedor, avaliacaoTreinoIa } = criar();
      provedor.responderAvaliacao(relatorio());
      const dados = pedido();
      const primeira = await service.avaliar(personal, dados);
      avaliacaoTreinoIa.findUnique.mockResolvedValueOnce(null);

      expect(await service.avaliar(personal, dados)).toEqual(primeira);
      expect(provedor.pedidosAvaliacao).toHaveLength(1);
    });

    it.each([
      ['o mesmo id com outro conteúdo', personal, { orientacoes: 'Outro pedido' }],
      ['o id de uma avaliação de OUTRO personal', 'outro-personal', {}],
    ])('%s é recusado, sem devolver o relatório gravado', async (_, quem, extra) => {
      const { service, provedor } = criar();
      provedor.responderAvaliacao(relatorio());
      const dados = pedido();
      await service.avaliar(personal, dados);
      expect(await recusa(service.avaliar(quem, { ...dados, ...extra }))).toEqual({ status: 409, code: 'AVALIACAO_IA_ID_REUTILIZADO' });
    });

    it.each([
      ['chave já usada por uma geração', 'GERACAO_TREINO'],
      ['crédito já consumido por esta chave sem relatório gravado', 'AVALIACAO_TREINO'],
    ])('%s é recusado sem chamar a IA', async (_, operacao) => {
      const { service, cota, provedor } = criar();
      const dados = pedido();
      cota.usos.set(dados.id, { estado: 'CONFIRMADO', operacao });
      expect(await recusa(service.avaliar(personal, dados))).toEqual({ status: 409, code: 'AVALIACAO_IA_ID_REUTILIZADO' });
      expect(provedor.pedidosAvaliacao).toHaveLength(0);
    });

    it.each(['RESERVADO', 'LIBERADO'] as const)('relatório gravado com o crédito %s não é entregue na repetição nem nas recentes, nem confirmado', async (estado) => {
      const { service, cota, avaliacao } = await avaliada();
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
      cota.usos.set(avaliacao.id, { estado, operacao: 'AVALIACAO_TREINO' });

      expect(await recusa(service.avaliar(personal, { id: avaliacao.id, vinculoId }))).toEqual({ status: 409, code: 'AVALIACAO_IA_ID_REUTILIZADO' });
      expect(await service.recentes(personal, vinculoId)).toEqual([]);
      expect(cota.usos.get(avaliacao.id)?.estado).toBe(estado);
    });

    it('o relatório é gravado na MESMA transação que confirma o crédito', async () => {
      const { service, cota, provedor, tx } = criar();
      provedor.responderAvaliacao(relatorio());
      await service.avaliar(personal, pedido());
      expect(cota.confirmarVigente.mock.calls[0][0]).toBe(tx);
      expect(cota.confirmar).not.toHaveBeenCalled();
    });

    it.each([
      ['a confirmação do crédito falha', (mundo: ReturnType<typeof criar>) => mundo.cota.confirmarVigente.mockRejectedValueOnce(new Error('banco fora'))],
      ['a gravação do relatório falha', (mundo: ReturnType<typeof criar>) => mundo.avaliacaoTreinoIa.create.mockRejectedValueOnce(new Error('banco fora'))],
    ])('se %s, nada fica gravado nem consumido e a reserva é devolvida', async (_, quebrar) => {
      const mundo = criar();
      mundo.provedor.responderAvaliacao(relatorio());
      quebrar(mundo);
      const dados = pedido();

      await expect(mundo.service.avaliar(personal, dados)).rejects.toThrow('banco fora');

      expect(mundo.linhas.size).toBe(0);
      expect(mundo.cota.consumidos).toBe(0);
      expect(mundo.cota.usos.get(dados.id)).toMatchObject({ estado: 'LIBERADO', motivo: 'FALHA' });
      expect(await mundo.service.recentes(personal, vinculoId)).toEqual([]);
    });

    it('reserva que venceu enquanto a IA respondia não é confirmada: falha sem consumir nem gravar', async () => {
      const { service, cota, provedor, linhas } = criar();
      const dados = pedido();
      provedor.responderAvaliacao(() => {
        cota.usos.get(dados.id)!.vencida = true;
        return relatorio();
      }, relatorio());

      expect(await recusa(service.avaliar(personal, dados))).toEqual({ status: 503, code: 'IA_INDISPONIVEL' });
      expect(cota.consumidos).toBe(0);
      expect(linhas.size).toBe(0);
      // A nova tentativa reserva de novo e conclui com um só crédito.
      expect((await service.avaliar(personal, dados)).estado).toBe('relatorio');
      expect(cota.consumidos).toBe(1);
    });

    it('outro personal conclui com o MESMO id enquanto a IA responde: AVALIACAO_IA_ID_REUTILIZADO em vez de erro interno, com a reserva devolvida', async () => {
      const { service, cota, provedor, avaliacaoTreinoIa } = criar();
      provedor.responderAvaliacao(relatorio());
      // O id é chave da tabela inteira; a reserva é por conta e não vê o pedido do outro personal.
      avaliacaoTreinoIa.create.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: 'teste' }));
      const dados = pedido();

      expect(await recusa(service.avaliar(personal, dados))).toEqual({ status: 409, code: 'AVALIACAO_IA_ID_REUTILIZADO' });
      expect(cota.usos.get(dados.id)).toMatchObject({ estado: 'LIBERADO', motivo: 'FALHA' });
      expect(cota.consumidos).toBe(0);
    });

    it('falha ao liberar depois de uma conclusão perdida não esconde o erro original', async () => {
      const { service, cota, provedor } = criar();
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
      provedor.responderAvaliacao(relatorio());
      cota.confirmarVigente.mockRejectedValueOnce(new Error('cota fora'));
      jest.spyOn(cota, 'liberar').mockRejectedValueOnce(new Error('liberar fora'));
      await expect(service.avaliar(personal, pedido())).rejects.toThrow('cota fora');
    });
  });

  describe('avaliações recentes', () => {
    it('lista as três concluídas mais recentes do vínculo do personal, exigindo acesso de consulta', async () => {
      const { service, provedor, vinculos } = criar();
      provedor.responderAvaliacao(relatorio(), relatorio(), relatorio(), relatorio());
      const ids: string[] = [];
      for (let i = 0; i < 4; i += 1) ids.push((await service.avaliar(personal, pedido())).id);

      const recentes = await service.recentes(personal, vinculoId);

      expect(recentes.map(({ id }) => id)).toEqual([ids[3], ids[2], ids[1]]);
      expect(recentes[0]).toMatchObject({ estado: 'relatorio', vinculoId, pontosFortes: ['Boa frequência.'] });
      expect(vinculos.exigirAcompanhamentoDoPersonal).toHaveBeenLastCalledWith(expect.anything(), personal, vinculoId, 'consulta');
    });
  });

  describe('decisão de cada proposta', () => {
    it('aprovar publica a versão da ficha só com aquela alteração, pela regra de prescrição, e registra a decisão', async () => {
      const { service, avaliacao, prescricoes, publicados, linhas, tx } = await avaliada();

      const resultado = await service.decidir(personal, avaliacao.id, 1, { decisao: 'aprovar' });

      expect(prescricoes.publicarVersaoNaTransacao).toHaveBeenCalledWith(tx, personal, 'ficha-a', 3, expect.any(Function));
      expect(publicados).toEqual([{
        nome: 'Treino A', exercicioIds: ['supino', 'prancha'],
        recomendacoes: [{ exercicioId: 'supino', series: 4, cargaKg: 45 }],
        detalhesExercicios: [{ exercicioId: 'prancha', instrucoes: 'Quadril alinhado.' }],
      }]);
      expect(resultado.propostas.map(({ estado }) => estado)).toEqual(['aprovada', 'pendente']);
      expect(resultado.propostas[0].decididaEm).toEqual(expect.any(String));
      expect(resultado.propostas[1]).not.toHaveProperty('decididaEm');
      // A versão esperada da ficha avança para a que esta avaliação publicou.
      expect(linhas.get(avaliacao.id)!.fichas).toEqual({ 'ficha-a': 4 });
    });

    it('rejeitar só registra a decisão: nenhuma versão é publicada e o gate é o de consulta', async () => {
      const { service, avaliacao, prescricoes, linhas, vinculos } = await avaliada();

      const resultado = await service.decidir(personal, avaliacao.id, 2, { decisao: 'rejeitar' });

      expect(resultado.propostas.map(({ estado }) => estado)).toEqual(['pendente', 'rejeitada']);
      expect(prescricoes.publicarVersaoNaTransacao).not.toHaveBeenCalled();
      expect(linhas.get(avaliacao.id)!.fichas).toEqual({ 'ficha-a': 3 });
      expect(vinculos.exigirAcompanhamentoDoPersonal).toHaveBeenLastCalledWith(expect.anything(), personal, vinculoId, 'consulta');
    });

    it('aprovar exige o atendimento do vínculo', async () => {
      const { service, avaliacao, vinculos } = await avaliada();
      await service.decidir(personal, avaliacao.id, 1, { decisao: 'aprovar' });
      expect(vinculos.exigirAcompanhamentoDoPersonal).toHaveBeenLastCalledWith(expect.anything(), personal, vinculoId, 'atendimento');
    });

    it('a segunda proposta da mesma ficha é aplicada sobre a versão que a primeira publicou', async () => {
      const { service, avaliacao, prescricoes, publicados } = await avaliada();
      await service.decidir(personal, avaliacao.id, 1, { decisao: 'aprovar' });
      await service.decidir(personal, avaliacao.id, 2, { decisao: 'aprovar' });

      expect(prescricoes.publicarVersaoNaTransacao.mock.calls.map((chamada) => chamada[3])).toEqual([3, 4]);
      expect(publicados[1].exercicioIds).toEqual(['supino', 'prancha', 'remada']);
    });

    it('ficha que mudou por fora depois da avaliação: FICHA_ALTERADA_DESDE_A_AVALIACAO e a proposta segue pendente', async () => {
      const { service, avaliacao, ficha, publicados, linhas } = await avaliada();
      ficha.versao = 4;

      expect(await recusa(service.decidir(personal, avaliacao.id, 1, { decisao: 'aprovar' }))).toEqual({ status: 409, code: 'FICHA_ALTERADA_DESDE_A_AVALIACAO' });
      expect(publicados).toEqual([]);
      expect(linhas.get(avaliacao.id)!.propostas[0].estado).toBe('pendente');
    });

    it.each([
      ['a ficha saiu do vínculo', new NotFoundException('Prescrição não encontrada.'), 'FICHA_ALTERADA_DESDE_A_AVALIACAO'],
      ['as regras de publicação recusam o exercício proposto', new BadRequestException('Selecione exercícios do catálogo.'), 'PROPOSTA_IA_NAO_APLICAVEL'],
    ])('quando %s, a aprovação responde %s', async (_, falha, code) => {
      const { service, avaliacao, prescricoes } = await avaliada();
      prescricoes.publicarVersaoNaTransacao.mockRejectedValueOnce(falha);
      expect(await recusa(service.decidir(personal, avaliacao.id, 1, { decisao: 'aprovar' }))).toEqual({ status: 409, code });
    });

    it('o 403 do gate e as falhas inesperadas da publicação seguem como vieram', async () => {
      const { service, avaliacao, prescricoes } = await avaliada();
      prescricoes.publicarVersaoNaTransacao.mockRejectedValueOnce(new ForbiddenException({ statusCode: 403, code: 'VINCULO_EM_CONSULTA' }));
      expect(await recusa(service.decidir(personal, avaliacao.id, 1, { decisao: 'aprovar' }))).toEqual({ status: 403, code: 'VINCULO_EM_CONSULTA' });
      prescricoes.publicarVersaoNaTransacao.mockRejectedValueOnce(new Error('banco fora'));
      await expect(service.decidir(personal, avaliacao.id, 1, { decisao: 'aprovar' })).rejects.toThrow('banco fora');
    });

    it('se o registro da decisão falha, a versão publicada é desfeita junto', async () => {
      const { service, avaliacao, avaliacaoTreinoIa, ficha, publicados } = await avaliada();
      avaliacaoTreinoIa.update.mockRejectedValueOnce(new Error('banco fora'));
      await expect(service.decidir(personal, avaliacao.id, 1, { decisao: 'aprovar' })).rejects.toThrow('banco fora');
      expect(ficha.versao).toBe(3);
      expect(publicados).toEqual([]);
    });

    it('repetir a mesma decisão devolve o estado atual sem publicar de novo; a contrária é PROPOSTA_IA_JA_DECIDIDA', async () => {
      const { service, avaliacao, prescricoes } = await avaliada();
      const primeira = await service.decidir(personal, avaliacao.id, 1, { decisao: 'aprovar' });

      expect(await service.decidir(personal, avaliacao.id, 1, { decisao: 'aprovar' })).toEqual(primeira);
      expect(prescricoes.publicarVersaoNaTransacao).toHaveBeenCalledTimes(1);
      expect(await recusa(service.decidir(personal, avaliacao.id, 1, { decisao: 'rejeitar' }))).toEqual({ status: 409, code: 'PROPOSTA_IA_JA_DECIDIDA' });
      await service.decidir(personal, avaliacao.id, 2, { decisao: 'rejeitar' });
      expect(await recusa(service.decidir(personal, avaliacao.id, 2, { decisao: 'aprovar' }))).toEqual({ status: 409, code: 'PROPOSTA_IA_JA_DECIDIDA' });
      expect(prescricoes.publicarVersaoNaTransacao).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['avaliação inexistente', personal, 'nao-existe', 1],
      ['avaliação de outro personal', 'outro-personal', undefined, 1],
      ['proposta inexistente', personal, undefined, 3],
    ])('%s: 404 sem publicar nada', async (_, quem, id, numero) => {
      const { service, avaliacao, prescricoes } = await avaliada();
      await expect(service.decidir(quem, id ?? avaliacao.id, numero, { decisao: 'aprovar' })).rejects.toBeInstanceOf(NotFoundException);
      expect(prescricoes.publicarVersaoNaTransacao).not.toHaveBeenCalled();
    });

    it('avaliação sem o crédito confirmado não aceita decisão', async () => {
      const { service, cota, avaliacao, prescricoes } = await avaliada();
      cota.usos.set(avaliacao.id, { estado: 'LIBERADO', operacao: 'AVALIACAO_TREINO' });
      await expect(service.decidir(personal, avaliacao.id, 1, { decisao: 'aprovar' })).rejects.toBeInstanceOf(NotFoundException);
      expect(prescricoes.publicarVersaoNaTransacao).not.toHaveBeenCalled();
    });

    it('vínculo que não está mais com o personal: o gate recusa antes de ler a proposta', async () => {
      const { service, avaliacao, vinculos, prescricoes } = await avaliada();
      vinculos.exigirAcompanhamentoDoPersonal.mockRejectedValue(new NotFoundException('Vínculo ativo não encontrado.'));
      await expect(service.decidir(personal, avaliacao.id, 1, { decisao: 'rejeitar' })).rejects.toBeInstanceOf(NotFoundException);
      expect(prescricoes.publicarVersaoNaTransacao).not.toHaveBeenCalled();
    });
  });
});

describe('conteudoComProposta', () => {
  const base = { numero: 1, prescricaoId: 'ficha-a', nomeFicha: 'Treino A', justificativa: 'x', estado: 'pendente' as const };
  const supino = { id: 'supino', nome: 'Supino reto', tipo: 'reps_load' as const };
  const remada = { id: 'remada', nome: 'Remada curvada', tipo: 'reps_load' as const };

  it('ajustar troca só a recomendação do exercício, mantendo a ordem e as instruções dos demais', () => {
    expect(conteudoComProposta(fichaInicial(), { ...base, tipo: 'ajustar', exercicio: supino, recomendacao: { series: 5 } })).toEqual({
      nome: 'Treino A', exercicioIds: ['supino', 'prancha'], recomendacoes: [{ exercicioId: 'supino', series: 5 }],
      detalhesExercicios: [{ exercicioId: 'prancha', instrucoes: 'Quadril alinhado.' }],
    });
  });

  it('substituir põe o exercício novo na mesma posição, com a recomendação proposta e sem herdar a do antigo', () => {
    expect(conteudoComProposta(fichaInicial(), { ...base, tipo: 'substituir', exercicio: supino, novoExercicio: remada })).toMatchObject({
      exercicioIds: ['remada', 'prancha'], recomendacoes: [],
    });
    expect(conteudoComProposta(fichaInicial(), { ...base, tipo: 'substituir', exercicio: supino, novoExercicio: remada, recomendacao: { series: 4 } }).recomendacoes)
      .toEqual([{ exercicioId: 'remada', series: 4 }]);
  });

  it('adicionar põe o exercício novo no fim', () => {
    expect(conteudoComProposta(fichaInicial(), { ...base, tipo: 'adicionar', novoExercicio: remada, recomendacao: { series: 3 } })).toMatchObject({
      exercicioIds: ['supino', 'prancha', 'remada'],
      recomendacoes: [{ exercicioId: 'supino', series: 3, repeticoes: 10, cargaKg: 40 }, { exercicioId: 'remada', series: 3 }],
    });
  });

  it('remover tira o exercício e a recomendação dele', () => {
    expect(conteudoComProposta(fichaInicial(), { ...base, tipo: 'remover', exercicio: supino })).toEqual({
      nome: 'Treino A', exercicioIds: ['prancha'], recomendacoes: [], detalhesExercicios: [{ exercicioId: 'prancha', instrucoes: 'Quadril alinhado.' }],
    });
  });

  it.each([
    ['o exercício alvo não está mais na ficha', { ...base, tipo: 'ajustar' as const, exercicio: remada, recomendacao: { series: 2 } }],
    ['o exercício novo já está na ficha', { ...base, tipo: 'adicionar' as const, novoExercicio: supino }],
  ])('se %s, a ficha mudou: nada é montado', (_, proposta) => {
    expect(() => conteudoComProposta(fichaInicial(), proposta)).toThrow(FichaMudouError);
  });
});
