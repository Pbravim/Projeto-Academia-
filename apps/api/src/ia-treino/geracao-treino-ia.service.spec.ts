import type { GerarTreinoIa } from '@academia/contracts';
import { ForbiddenException, type HttpException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import type { CotaProfissionalIaService } from '../cota-profissional-ia/cota-profissional-ia.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { VinculoAcompanhamentoPolicy } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';

import { catalogoParaIa, contextoDoAluno } from './contexto-aluno-ia';
import { comTempoLimite, GeracaoTreinoIaService } from './geracao-treino-ia.service';
import type { ContextoAlunoIa, ExercicioDoCatalogoIa, PropostaTreinoGerada } from './provedor-ia-treino';
import { ProvedorIaTreinoEmMemoria } from './provedor-ia-treino-em-memoria';

jest.mock('./contexto-aluno-ia');

const personal = 'personal-1';
const aluno = 'aluno-1';
const vinculoId = 'vinculo-1';
const contexto: ContextoAlunoIa = {
  fichas: [{ nome: 'Ficha atual', exercicios: [{ exercicioId: 'supino', nome: 'Supino reto', tipo: 'reps_load' }] }],
  historico: [], avaliacoes: [{ data: '2026-12-01', objetivos: 'Hipertrofia', circunferencias: [], testes: [] }],
};
const catalogo: ExercicioDoCatalogoIa[] = [
  { id: 'supino', nome: 'Supino reto', tipo: 'reps_load', grupoMuscular: 'peito' },
  { id: 'prancha', nome: 'Prancha', tipo: 'hold', grupoMuscular: 'core' },
];
const gerada: PropostaTreinoGerada = { resumo: 'Peito e core.', fichas: [{ nome: 'Treino A', exercicios: [{ exercicioId: 'supino', series: 3, repeticoes: 10 }] }] };
const proposta = { tipo: 'concluida' as const, resultado: gerada };

type Estado = 'RESERVADO' | 'CONFIRMADO' | 'LIBERADO';

/** Cota falsa com a mesma máquina de estados da real (#134), sem validade de reserva. */
class CotaFalsa {
  readonly usos = new Map<string, { estado: Estado; operacao: string; motivo?: string; vencida?: true }>();
  recusa: 'sem-assinatura-vigente' | 'sem-credito' | null = null;
  saldo = 60;

  get consumidos() { return [...this.usos.values()].filter(({ estado }) => estado === 'CONFIRMADO').length; }

  async reservar({ chave, operacao }: { chave: string; operacao: string }) {
    const uso = this.usos.get(chave);
    if (uso && uso.operacao !== operacao) return { resultado: 'chave-de-outra-operacao' as const, operacaoGravada: uso.operacao };
    if (uso?.estado === 'CONFIRMADO') return { resultado: 'ja-concluida' as const };
    if (uso?.estado === 'RESERVADO') return { resultado: 'em-andamento' as const, expiraEm: new Date() };
    if (this.recusa) return { resultado: 'recusada' as const, motivo: this.recusa };
    const ocupados = [...this.usos.values()].filter(({ estado }) => estado !== 'LIBERADO').length;
    if (ocupados >= this.saldo) return { resultado: 'recusada' as const, motivo: 'sem-credito' as const };
    this.usos.set(chave, { estado: 'RESERVADO', operacao });
    return { resultado: 'reservada' as const, expiraEm: new Date() };
  }

  /** A confirmação tardia de `confirmar` não é usada pela geração: chamá-la reprova o teste. */
  confirmar = jest.fn(async () => { throw new Error('a geração não confirma fora da transação'); });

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

interface Linha { id: string; personalId: string; vinculoId: string; tipo: string; impressao: string; proposta: unknown; concluidaEm: Date }

function criar(tempoLimite = 1_000) {
  const linhas = new Map<string, Linha>();
  const cota = new CotaFalsa();
  let relogio = 0;
  const recentes = (a: Linha, b: Linha) => b.concluidaEm.getTime() - a.concluidaEm.getTime();
  const geracaoTreinoIa = {
    findUnique: jest.fn(async ({ where }: { where: { id: string } }) => linhas.get(where.id) ?? null),
    findMany: jest.fn(async ({ where }: { where: { id: { in: string[] } } }) => where.id.in.map((id) => linhas.get(id)!).sort(recentes)),
    create: jest.fn(async ({ data }: { data: Omit<Linha, 'concluidaEm'> }) => {
      if (linhas.has(data.id)) throw new Error('chave primária duplicada');
      const linha = { ...data, concluidaEm: new Date(Date.UTC(2026, 11, 20, 12, 0, relogio++)) };
      linhas.set(data.id, linha);
      return linha;
    }),
  };
  /** A junção da consulta real: gerações do vínculo com o crédito CONFIRMADO, as mais recentes primeiro. */
  const $queryRaw = jest.fn(async (_sql: TemplateStringsArray, vinculo: string, dono: string, limite: number) => [...linhas.values()]
    .filter((linha) => linha.vinculoId === vinculo && linha.personalId === dono && cota.usos.get(linha.id)?.estado === 'CONFIRMADO')
    .sort(recentes).slice(0, limite).map(({ id }) => ({ id })));
  /** Transação falsa com desfazer: o que a operação gravou some se ela lançar. */
  const $transaction = jest.fn(async (operar: (tx: unknown) => Promise<unknown>) => {
    const antes = { linhas: new Map(linhas), usos: new Map([...cota.usos].map(([chave, uso]) => [chave, { ...uso }])) };
    try {
      return await operar({ geracaoTreinoIa, $queryRaw });
    } catch (falha) {
      linhas.clear();
      antes.linhas.forEach((linha, id) => linhas.set(id, linha));
      cota.usos.clear();
      antes.usos.forEach((uso, chave) => cota.usos.set(chave, uso));
      throw falha;
    }
  });
  const prisma = { geracaoTreinoIa, $transaction };
  const vinculos = { exigirAcompanhamentoDoPersonal: jest.fn(async () => ({ personalId: personal, alunoId: aluno })) };
  const provedor = new ProvedorIaTreinoEmMemoria();
  const service = new GeracaoTreinoIaService(
    prisma as unknown as PrismaService, vinculos as unknown as VinculoAcompanhamentoPolicy,
    cota as unknown as CotaProfissionalIaService, provedor, tempoLimite,
  );
  return { service, cota, provedor, vinculos, linhas, geracaoTreinoIa };
}

let contador = 0;
const pedido = (extra: Partial<GerarTreinoIa> = {}): GerarTreinoIa => ({ id: `pedido-${++contador}`, vinculoId, tipo: 'ficha', ...extra });

async function recusa(promessa: Promise<unknown>): Promise<{ status: number; code?: string }> {
  const erro = await promessa.then(() => { throw new Error('deveria ter sido recusado'); }, (falha: HttpException) => falha);
  return { status: erro.getStatus(), code: (erro.getResponse() as { code?: string }).code };
}

describe('GeracaoTreinoIaService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(contextoDoAluno).mockResolvedValue(contexto);
    jest.mocked(catalogoParaIa).mockResolvedValue(catalogo);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  describe('geração concluída', () => {
    it('devolve a proposta para revisão, grava a geração e consome um crédito', async () => {
      const { service, cota, provedor, linhas } = criar();
      provedor.responder(proposta);
      const dados = pedido();

      const resultado = await service.gerar(personal, dados);

      expect(resultado).toEqual({
        id: dados.id, vinculoId, tipo: 'ficha', estado: 'proposta', concluidaEm: expect.any(String),
        proposta: { resumo: 'Peito e core.', fichas: [{ nome: 'Treino A', exercicios: [
          { id: 'supino', nome: 'Supino reto', tipo: 'reps_load', recomendacao: { series: 3, repeticoes: 10 } },
        ] }] },
      });
      expect(cota.usos.get(dados.id)).toEqual({ estado: 'CONFIRMADO', operacao: 'GERACAO_TREINO' });
      expect(cota.consumidos).toBe(1);
      expect(linhas.get(dados.id)).toMatchObject({ personalId: personal, vinculoId, tipo: 'ficha' });
    });

    it('exige o atendimento do vínculo antes de montar o pedido e manda à IA só o contexto autorizado, as preferências e o catálogo', async () => {
      const { service, provedor, vinculos } = criar();
      provedor.responder(proposta);
      const respostas = [{ pergunta: 'Quantos dias?', resposta: 'Três' }];

      await service.gerar(personal, pedido({ tipo: 'ficha', disponibilidadeDias: 3, duracaoSessaoMinutos: 50, equipamentos: 'Halteres', orientacoes: 'Sem impacto', respostas }));

      expect(vinculos.exigirAcompanhamentoDoPersonal).toHaveBeenCalledWith(expect.anything(), personal, vinculoId, 'atendimento');
      expect(jest.mocked(contextoDoAluno)).toHaveBeenCalledWith(expect.anything(), vinculoId, { personalId: personal, alunoId: aluno });
      expect(provedor.pedidos).toEqual([{
        tipo: 'ficha', contexto, catalogo, maximoPerguntas: 19,
        preferencias: { disponibilidadeDias: 3, duracaoSessaoMinutos: 50, equipamentos: 'Halteres', orientacoes: 'Sem impacto', respostas },
      }]);
    });

    it('o que o personal não informou vai ausente, para a IA perguntar', async () => {
      const { service, provedor } = criar();
      provedor.responder(proposta);
      await service.gerar(personal, pedido());
      expect(provedor.pedidos[0].preferencias).toEqual({ respostas: [] });
    });

    it('o conjunto devolve as fichas e o plano semanal', async () => {
      const { service, provedor } = criar();
      const dias = ['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom'] as const;
      provedor.responder({ tipo: 'concluida', resultado: {
        fichas: [gerada.fichas[0], { nome: 'Treino B', exercicios: [{ exercicioId: 'prancha', duracaoSegundos: 40 }] }],
        plano: dias.map((dia, posicao) => ({ dia, ficha: posicao < 2 ? posicao : null })),
      } });
      const resultado = await service.gerar(personal, pedido({ tipo: 'conjunto' }));
      expect(resultado).toMatchObject({ estado: 'proposta', tipo: 'conjunto', proposta: {
        fichas: [{ nome: 'Treino A' }, { nome: 'Treino B' }],
        plano: [{ dia: 'seg', ficha: 0 }, { dia: 'ter', ficha: 1 }, { dia: 'qua', ficha: null }, { dia: 'qui', ficha: null },
          { dia: 'sex', ficha: null }, { dia: 'sab', ficha: null }, { dia: 'dom', ficha: null }],
      } });
    });
  });

  describe('o que não consome crédito', () => {
    it('faltando informação essencial, devolve as perguntas da IA, não grava nada e libera a reserva', async () => {
      const { service, cota, provedor, linhas } = criar();
      provedor.responder({ tipo: 'informacao-insuficiente', perguntas: [' Quantos dias por semana? '] });
      const dados = pedido();

      expect(await service.gerar(personal, dados)).toEqual({ id: dados.id, estado: 'perguntas', perguntas: ['Quantos dias por semana?'] });
      expect(cota.usos.get(dados.id)).toEqual({ estado: 'LIBERADO', operacao: 'GERACAO_TREINO', motivo: 'INFORMACAO_INSUFICIENTE' });
      expect(cota.consumidos).toBe(0);
      expect(linhas.size).toBe(0);
    });

    it('depois das perguntas, o pedido novo com as respostas gera e consome um só crédito', async () => {
      const { service, cota, provedor } = criar();
      provedor.responder({ tipo: 'informacao-insuficiente', perguntas: ['Quais equipamentos?'] }, proposta);
      await service.gerar(personal, pedido());
      const resultado = await service.gerar(personal, pedido({ respostas: [{ pergunta: 'Quais equipamentos?', resposta: 'Halteres' }] }));
      expect(resultado.estado).toBe('proposta');
      expect(provedor.pedidos[1].preferencias.respostas).toEqual([{ pergunta: 'Quais equipamentos?', resposta: 'Halteres' }]);
      expect(cota.consumidos).toBe(1);
    });

    it.each([
      ['a IA falha', new Error('provedor fora do ar')],
      ['a IA devolve exercício fora do catálogo', { tipo: 'concluida' as const, resultado: { fichas: [{ nome: 'A', exercicios: [{ exercicioId: 'inventado' }] }] } }],
      ['a IA devolve perguntas vazias', { tipo: 'informacao-insuficiente' as const, perguntas: [] }],
    ])('quando %s, responde IA_INDISPONIVEL, libera a reserva como falha e não grava', async (_, resposta) => {
      const { service, cota, provedor, linhas } = criar();
      provedor.responder(resposta);
      const dados = pedido();

      expect(await recusa(service.gerar(personal, dados))).toEqual({ status: 503, code: 'IA_INDISPONIVEL' });
      expect(cota.usos.get(dados.id)).toEqual({ estado: 'LIBERADO', operacao: 'GERACAO_TREINO', motivo: 'FALHA' });
      expect(linhas.size).toBe(0);
    });

    it('sem provedor configurado (o padrão fora dos testes) a geração falha sem consumir', async () => {
      const { service, cota } = criar();
      expect(await recusa(service.gerar(personal, pedido()))).toEqual({ status: 503, code: 'IA_INDISPONIVEL' });
      expect(cota.consumidos).toBe(0);
    });

    it('desiste da IA que não responde dentro do tempo limite e libera a reserva', async () => {
      const { service, cota, provedor } = criar(20);
      provedor.responder(() => new Promise(() => undefined));
      const dados = pedido();
      expect(await recusa(service.gerar(personal, dados))).toEqual({ status: 503, code: 'IA_INDISPONIVEL' });
      expect(cota.usos.get(dados.id)?.estado).toBe('LIBERADO');
    });

    it('a mensagem de erro do provedor não chega ao personal', async () => {
      const { service, provedor } = criar();
      provedor.responder(new Error('detalhe interno do provedor'));
      const erro = await service.gerar(personal, pedido()).catch((falha: HttpException) => falha) as HttpException;
      expect(JSON.stringify(erro.getResponse())).not.toContain('detalhe interno');
    });

    it('depois de uma falha, repetir o MESMO pedido tenta de novo e consome um só crédito', async () => {
      const { service, cota, provedor } = criar();
      provedor.responder(new Error('instável'), proposta);
      const dados = pedido();
      await recusa(service.gerar(personal, dados));
      expect((await service.gerar(personal, dados)).estado).toBe('proposta');
      expect(cota.consumidos).toBe(1);
    });
  });

  describe('recusas antes de chamar a IA', () => {
    it.each([
      ['sem assinatura vigente', 'sem-assinatura-vigente' as const, 'COTA_IA_SEM_ASSINATURA_VIGENTE'],
      ['sem crédito', 'sem-credito' as const, 'COTA_IA_SEM_CREDITO'],
    ])('%s: 403 com o motivo e a IA não é chamada', async (_, motivo, code) => {
      const { service, cota, provedor } = criar();
      cota.recusa = motivo;
      expect(await recusa(service.gerar(personal, pedido()))).toEqual({ status: 403, code });
      expect(provedor.pedidos).toHaveLength(0);
    });

    it('o gate do vínculo vem antes da cota: sem vínculo ativo nem a reserva é tentada', async () => {
      const { service, cota, provedor, vinculos } = criar();
      vinculos.exigirAcompanhamentoDoPersonal.mockRejectedValue(new NotFoundException('Vínculo ativo não encontrado.'));
      await expect(service.gerar(personal, pedido())).rejects.toBeInstanceOf(NotFoundException);
      expect(cota.usos.size).toBe(0);
      expect(provedor.pedidos).toHaveLength(0);
      expect(jest.mocked(contextoDoAluno)).not.toHaveBeenCalled();
    });

    it('vínculo ou área profissional em Modo de consulta: o 403 do gate segue como veio', async () => {
      const { service, vinculos } = criar();
      vinculos.exigirAcompanhamentoDoPersonal.mockRejectedValue(new ForbiddenException({ statusCode: 403, code: 'VINCULO_EM_CONSULTA' }));
      expect(await recusa(service.gerar(personal, pedido()))).toEqual({ status: 403, code: 'VINCULO_EM_CONSULTA' });
    });
  });

  describe('idempotência', () => {
    it('repetir o pedido concluído devolve a MESMA proposta, sem chamar a IA nem consumir outro crédito', async () => {
      const { service, cota, provedor } = criar();
      provedor.responder(proposta);
      const dados = pedido();
      const primeira = await service.gerar(personal, dados);

      expect(await service.gerar(personal, dados)).toEqual(primeira);
      expect(provedor.pedidos).toHaveLength(1);
      expect(cota.consumidos).toBe(1);
    });

    it('pedido igual que chega enquanto o primeiro está na IA recebe GERACAO_IA_EM_ANDAMENTO', async () => {
      const { service, cota, provedor } = criar();
      let responder!: (valor: typeof proposta) => void;
      provedor.responder(() => new Promise((resolver) => { responder = resolver; }));
      const dados = pedido();
      const primeira = service.gerar(personal, dados);
      await new Promise((resolver) => setImmediate(resolver));

      expect(await recusa(service.gerar(personal, dados))).toEqual({ status: 409, code: 'GERACAO_IA_EM_ANDAMENTO' });
      responder(proposta);
      expect((await primeira).estado).toBe('proposta');
      expect(cota.consumidos).toBe(1);
    });

    it('o mesmo id com outro conteúdo é recusado, sem devolver a proposta antiga', async () => {
      const { service, provedor } = criar();
      provedor.responder(proposta);
      const dados = pedido();
      await service.gerar(personal, dados);
      expect(await recusa(service.gerar(personal, { ...dados, orientacoes: 'Outro pedido' }))).toEqual({ status: 409, code: 'GERACAO_IA_ID_REUTILIZADO' });
    });

    it('o id de uma geração de OUTRO personal é recusado, sem devolver a proposta dele', async () => {
      const { service, provedor } = criar();
      provedor.responder(proposta);
      const dados = pedido();
      await service.gerar(personal, dados);
      expect(await recusa(service.gerar('outro-personal', dados))).toEqual({ status: 409, code: 'GERACAO_IA_ID_REUTILIZADO' });
    });

    it('chave já usada por outra operação de IA é recusada', async () => {
      const { service, cota, provedor } = criar();
      const dados = pedido();
      cota.usos.set(dados.id, { estado: 'CONFIRMADO', operacao: 'AVALIACAO_TREINO' });
      expect(await recusa(service.gerar(personal, dados))).toEqual({ status: 409, code: 'GERACAO_IA_ID_REUTILIZADO' });
      expect(provedor.pedidos).toHaveLength(0);
    });

    it('crédito já consumido por esta chave sem proposta gravada é recusado em vez de gerar de graça', async () => {
      const { service, cota, provedor } = criar();
      const dados = pedido();
      cota.usos.set(dados.id, { estado: 'CONFIRMADO', operacao: 'GERACAO_TREINO' });
      expect(await recusa(service.gerar(personal, dados))).toEqual({ status: 409, code: 'GERACAO_IA_ID_REUTILIZADO' });
      expect(provedor.pedidos).toHaveLength(0);
    });

    it.each(['RESERVADO', 'LIBERADO'] as const)('proposta gravada com o crédito %s não é entregue nem confirmada na repetição', async (estado) => {
      const { service, cota, provedor } = criar();
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
      provedor.responder(proposta);
      const dados = pedido();
      await service.gerar(personal, dados);
      cota.usos.set(dados.id, { estado, operacao: 'GERACAO_TREINO' });

      expect(await recusa(service.gerar(personal, dados))).toEqual({ status: 409, code: 'GERACAO_IA_ID_REUTILIZADO' });
      expect(cota.usos.get(dados.id)?.estado).toBe(estado);
      expect(cota.consumidos).toBe(0);
      expect(provedor.pedidos).toHaveLength(1);
    });

    it('pedido igual que concluiu entre a leitura e a reserva: entrega a proposta dele sem chamar a IA', async () => {
      const { service, cota, provedor, geracaoTreinoIa } = criar();
      provedor.responder(proposta);
      const dados = pedido();
      const primeira = await service.gerar(personal, dados);
      geracaoTreinoIa.findUnique.mockResolvedValueOnce(null);

      expect(await service.gerar(personal, dados)).toEqual(primeira);
      expect(provedor.pedidos).toHaveLength(1);
      expect(cota.consumidos).toBe(1);
    });

    it('se a gravação da proposta falha, a confirmação é desfeita junto e o crédito é devolvido', async () => {
      const { service, cota, provedor, geracaoTreinoIa, linhas } = criar();
      provedor.responder(proposta);
      geracaoTreinoIa.create.mockRejectedValueOnce(new Error('banco fora'));
      const dados = pedido();
      await expect(service.gerar(personal, dados)).rejects.toThrow('banco fora');
      expect(cota.usos.get(dados.id)).toMatchObject({ estado: 'LIBERADO', motivo: 'FALHA' });
      expect(cota.consumidos).toBe(0);
      expect(linhas.size).toBe(0);
    });

    it('se a confirmação do crédito falha, nenhuma proposta fica gravada para ser entregue depois', async () => {
      const { service, cota, provedor, linhas } = criar();
      provedor.responder(proposta);
      cota.confirmarVigente.mockRejectedValueOnce(new Error('cota fora'));
      const dados = pedido();
      await expect(service.gerar(personal, dados)).rejects.toThrow('cota fora');
      expect(linhas.size).toBe(0);
      expect(cota.consumidos).toBe(0);
      expect(await service.recentes(personal, vinculoId)).toEqual([]);
    });

    it('a proposta é gravada na MESMA transação que confirma o crédito', async () => {
      const { service, cota, provedor, geracaoTreinoIa } = criar();
      provedor.responder(proposta);
      await service.gerar(personal, pedido());
      const [tx] = cota.confirmarVigente.mock.calls[0];
      expect((tx as { geracaoTreinoIa: unknown }).geracaoTreinoIa).toBe(geracaoTreinoIa);
      expect(cota.confirmar).not.toHaveBeenCalled();
    });

    it('reserva que venceu enquanto a IA respondia não é confirmada: falha sem consumir nem gravar, e a nova tentativa reserva de novo', async () => {
      const { service, cota, provedor, linhas } = criar();
      const dados = pedido();
      provedor.responder(() => {
        cota.usos.get(dados.id)!.vencida = true;
        return proposta;
      }, proposta);

      expect(await recusa(service.gerar(personal, dados))).toEqual({ status: 503, code: 'IA_INDISPONIVEL' });
      expect(cota.consumidos).toBe(0);
      expect(linhas.size).toBe(0);
      expect(cota.usos.get(dados.id)).toMatchObject({ estado: 'LIBERADO', motivo: 'FALHA' });

      expect((await service.gerar(personal, dados)).estado).toBe('proposta');
      expect(cota.consumidos).toBe(1);
    });

    it('reserva vencida com o saldo já usado por outros pedidos: a nova tentativa é recusada, sem passar da cota', async () => {
      const { service, cota, provedor } = criar();
      cota.saldo = 1;
      const dados = pedido();
      provedor.responder(() => {
        cota.usos.get(dados.id)!.vencida = true;
        return proposta;
      });
      await recusa(service.gerar(personal, dados));
      cota.usos.set('outro-pedido', { estado: 'CONFIRMADO', operacao: 'GERACAO_TREINO' });

      expect(await recusa(service.gerar(personal, dados))).toEqual({ status: 403, code: 'COTA_IA_SEM_CREDITO' });
      expect(cota.consumidos).toBe(1);
    });

    it('outro personal conclui com o MESMO id enquanto a IA responde: GERACAO_IA_ID_REUTILIZADO em vez de erro interno, com a reserva devolvida', async () => {
      const { service, cota, provedor, geracaoTreinoIa } = criar();
      provedor.responder(proposta);
      // O id é chave da tabela inteira; a reserva é por conta e não vê o pedido do outro personal.
      geracaoTreinoIa.create.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: 'teste' }));
      const dados = pedido();

      expect(await recusa(service.gerar(personal, dados))).toEqual({ status: 409, code: 'GERACAO_IA_ID_REUTILIZADO' });
      expect(cota.usos.get(dados.id)).toMatchObject({ estado: 'LIBERADO', motivo: 'FALHA' });
      expect(cota.consumidos).toBe(0);
    });

    it('falha ao liberar depois de uma conclusão perdida não esconde o erro original', async () => {
      const { service, cota, provedor } = criar();
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
      provedor.responder(proposta);
      cota.confirmarVigente.mockRejectedValueOnce(new Error('cota fora'));
      jest.spyOn(cota, 'liberar').mockRejectedValueOnce(new Error('liberar fora'));
      await expect(service.gerar(personal, pedido())).rejects.toThrow('cota fora');
    });
  });

  describe('limite de perguntas', () => {
    const respostas = (quantas: number) => Array.from({ length: quantas }, (_, i) => ({ pergunta: `Pergunta ${i}?`, resposta: 'x' }));

    it.each([[0, 20], [12, 8], [20, 0]])('com %i respostas acumuladas a IA ainda pode fazer %i perguntas', async (quantas, maximo) => {
      const { service, provedor } = criar();
      provedor.responder(proposta);
      await service.gerar(personal, pedido({ respostas: respostas(quantas) }));
      expect(provedor.pedidos[0].maximoPerguntas).toBe(maximo);
    });

    it('perguntas que cabem no pedido voltam ao personal', async () => {
      const { service, provedor } = criar();
      provedor.responder({ tipo: 'informacao-insuficiente', perguntas: ['A?', 'B?'] });
      expect(await service.gerar(personal, pedido({ respostas: respostas(18) }))).toMatchObject({ estado: 'perguntas', perguntas: ['A?', 'B?'] });
    });

    it('IA que pergunta além do que o pedido comporta falhou: 503, sem consumir, em vez de perguntas impossíveis de responder', async () => {
      const { service, cota, provedor } = criar();
      provedor.responder({ tipo: 'informacao-insuficiente', perguntas: ['A?', 'B?', 'C?'] });
      const dados = pedido({ respostas: respostas(18) });
      expect(await recusa(service.gerar(personal, dados))).toEqual({ status: 503, code: 'IA_INDISPONIVEL' });
      expect(cota.usos.get(dados.id)).toMatchObject({ estado: 'LIBERADO', motivo: 'FALHA' });
    });

    it('perguntas repetidas pela IA chegam uma vez só', async () => {
      const { service, provedor } = criar();
      provedor.responder({ tipo: 'informacao-insuficiente', perguntas: ['Quantos dias?', ' quantos  DIAS? ', 'Quais equipamentos?'] });
      expect(await service.gerar(personal, pedido())).toMatchObject({ perguntas: ['Quantos dias?', 'Quais equipamentos?'] });
    });
  });

  describe('gerações recentes', () => {
    it('lista as três concluídas mais recentes do vínculo do personal, exigindo acesso de consulta', async () => {
      const { service, provedor, vinculos } = criar();
      provedor.responder(proposta, proposta, proposta, proposta);
      const ids: string[] = [];
      for (let i = 0; i < 4; i += 1) ids.push((await service.gerar(personal, pedido())).id);

      const recentes = await service.recentes(personal, vinculoId);

      expect(recentes.map(({ id }) => id)).toEqual([ids[3], ids[2], ids[1]]);
      expect(recentes[0]).toMatchObject({ estado: 'proposta', vinculoId, proposta: { fichas: [{ nome: 'Treino A' }] } });
      expect(vinculos.exigirAcompanhamentoDoPersonal).toHaveBeenLastCalledWith(expect.anything(), personal, vinculoId, 'consulta');
    });

    it.each(['RESERVADO', 'LIBERADO'] as const)('proposta com o crédito %s não aparece, e a vaga vai para a paga seguinte', async (estado) => {
      const { service, cota, provedor } = criar();
      provedor.responder(proposta, proposta, proposta, proposta);
      const ids: string[] = [];
      for (let i = 0; i < 4; i += 1) ids.push((await service.gerar(personal, pedido())).id);
      cota.usos.set(ids[3], { estado, operacao: 'GERACAO_TREINO' });

      expect((await service.recentes(personal, vinculoId)).map(({ id }) => id)).toEqual([ids[2], ids[1], ids[0]]);
    });
  });
});

describe('comTempoLimite', () => {
  it('devolve o resultado que chega a tempo', async () => {
    await expect(comTempoLimite(Promise.resolve('ok'), 50)).resolves.toBe('ok');
  });

  it('repassa a falha que chega a tempo', async () => {
    await expect(comTempoLimite(Promise.reject(new Error('falhou')), 50)).rejects.toThrow('falhou');
  });

  it('rejeita quando o tempo acaba', async () => {
    await expect(comTempoLimite(new Promise(() => undefined), 10)).rejects.toThrow('10 ms');
  });
});
