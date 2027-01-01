import { randomUUID } from 'node:crypto';

import type {
  ConfiguracaoCompartilhamentoSessoes, ConfiguracaoRetornoSessoes, PaginaSessoesCompartilhadas, SessaoCompartilhada,
} from '@academia/contracts';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { exigirAcompanhamentoAtivoParaAluno } from '../assinatura-profissional/acompanhamento-somente-leitura';
import { PrismaService } from '../prisma/prisma.service';

import { ConfiguracaoCompartilhamentoDto } from './compartilhamento-sessoes.dto';
import { configuracaoRetorno, selecaoRetorno } from './retorno-sessoes';
import { VinculoAcompanhamentoPolicy } from './vinculo-acompanhamento.policy';

const quantidadePorPagina = 20;
const dataIso = /^\d{4}-\d{2}-\d{2}$/;

interface Concessao {
  id: string;
  vinculoId: string;
  inicio: Date;
  fim: Date;
  fuso: string;
  inicioUtc: Date;
  fimUtc: Date;
  revogadoEm: Date | null;
}
/** `escopo` combina as concessões vigentes (período e retorno); qualquer troca invalida o cursor. */
interface Cursor { escopo: string; sessaoId: string; ordem?: OrdemDasSessoes }

/** `antigas` (padrão): da mais antiga para a mais nova. `recentes`: da mais nova para a mais antiga. */
export const ordensDasSessoes = ['antigas', 'recentes'] as const;
export type OrdemDasSessoes = (typeof ordensDasSessoes)[number];
const uuid = /^[0-9a-f-]{36}$/i;
const escopoValido = /^(?:[0-9a-f-]{36}|-)\.(?:[0-9a-f-]{36}|-)$/i;
interface Marcador { id: string; concluidaEm: Date }
interface FontesVigentes { periodo: Concessao | null; retorno: { id: string } | null }

function diaValido(dia: string) {
  if (!dataIso.test(dia)) return false;
  const [ano, mes, diaDoMes] = dia.split('-').map(Number);
  const data = new Date(0);
  data.setUTCFullYear(ano, mes - 1, diaDoMes);
  data.setUTCHours(0, 0, 0, 0);
  return data.getUTCFullYear() === ano && data.getUTCMonth() === mes - 1 && data.getUTCDate() === diaDoMes;
}

function diaNoFuso(instant: number, fuso: string) {
  const partes = new Intl.DateTimeFormat('en-CA', { timeZone: fuso, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(instant);
  const valor = Object.fromEntries(partes.map(({ type, value }) => [type, value]));
  return `${String(valor.year).padStart(4, '0')}-${valor.month}-${valor.day}`;
}

// Procura o primeiro instante cujo dia civil nesse fuso seja o dia informado.
// Isso também trata transições que deslocam a meia-noite e dias de 23/25 horas.
function inicioDoDia(dia: string, fuso: string): Date {
  const [ano, mes, diaDoMes] = dia.split('-').map(Number);
  const base = new Date(0);
  base.setUTCFullYear(ano, mes - 1, diaDoMes);
  base.setUTCHours(0, 0, 0, 0);
  const centro = base.getTime();
  let baixo = centro - 36 * 60 * 60 * 1000;
  let alto = centro + 36 * 60 * 60 * 1000;
  while (alto - baixo > 1) {
    const meio = Math.floor((baixo + alto) / 2);
    if (diaNoFuso(meio, fuso) < dia) baixo = meio;
    else alto = meio;
  }
  if (diaNoFuso(alto, fuso) !== dia) throw new BadRequestException('O dia não existe no fuso informado.');
  return new Date(alto);
}

function validarPeriodo(dados: ConfiguracaoCompartilhamentoDto) {
  if (!diaValido(dados.inicio) || !diaValido(dados.fim) || dados.inicio > dados.fim) {
    throw new BadRequestException('Informe dias civis válidos e um fim igual ou posterior ao início.');
  }
  if (!dados.fuso.trim()) throw new BadRequestException('Informe o fuso horário IANA.');
  try {
    new Intl.DateTimeFormat('en', { timeZone: dados.fuso }).format(0);
  } catch {
    throw new BadRequestException('Informe um fuso horário IANA válido.');
  }
  return { inicio: inicioDoDia(dados.inicio, dados.fuso), fim: inicioDoDia(proximoDia(dados.fim), dados.fuso) };
}

function proximoDia(dia: string) {
  const data = new Date(`${dia}T00:00:00.000Z`);
  data.setUTCDate(data.getUTCDate() + 1);
  return `${String(data.getUTCFullYear()).padStart(4, '0')}-${String(data.getUTCMonth() + 1).padStart(2, '0')}-${String(data.getUTCDate()).padStart(2, '0')}`;
}

function configuracao(concessao: Concessao): ConfiguracaoCompartilhamentoSessoes {
  return {
    inicio: concessao.inicio.toISOString().slice(0, 10),
    fim: concessao.fim.toISOString().slice(0, 10),
    fuso: concessao.fuso,
    revogadoEm: concessao.revogadoEm?.toISOString() ?? null,
  };
}

function codificarCursor(cursor: Cursor) {
  return Buffer.from(JSON.stringify(cursor)).toString('base64url');
}

function decodificarCursor(valor?: string): Cursor | null {
  if (!valor) return null;
  if (valor.length > 512) throw new BadRequestException('Cursor inválido.');
  try {
    const cursor = escopoLegado(JSON.parse(Buffer.from(valor, 'base64url').toString('utf8')) as Partial<Cursor & { concessaoId: string }>);
    if (typeof cursor.escopo !== 'string' || typeof cursor.sessaoId !== 'string' ||
      !escopoValido.test(cursor.escopo) || !uuid.test(cursor.sessaoId) ||
      (cursor.ordem !== undefined && cursor.ordem !== 'recentes')) {
      throw new Error('Formato inválido');
    }
    return cursor as Cursor;
  } catch {
    throw new BadRequestException('Cursor inválido.');
  }
}

/**
 * Cursores emitidos antes da #96 (`{ concessaoId, sessaoId }`) só cobriam o período: equivalem ao escopo
 * `<concessaoId>.-`, que continua válido enquanto não houver retorno vigente. Evita o 400 durante o deploy.
 */
function escopoLegado(cursor: Partial<Cursor & { concessaoId: string }>): Partial<Cursor> {
  if (cursor.escopo !== undefined || typeof cursor.concessaoId !== 'string' || !uuid.test(cursor.concessaoId)) return cursor;
  return { escopo: `${cursor.concessaoId}.-`, sessaoId: cursor.sessaoId };
}

export function fontesVigentes(concessao: Concessao | null, retorno: { id: string; revogadoEm: Date | null } | null): FontesVigentes {
  return {
    periodo: concessao && !concessao.revogadoEm ? concessao : null,
    retorno: retorno && !retorno.revogadoEm ? retorno : null,
  };
}

function escopoDoCursor({ periodo, retorno }: FontesVigentes) {
  return `${periodo?.id ?? '-'}.${retorno?.id ?? '-'}`;
}

/** Une só as fontes autorizadas deste vínculo; uma sessão nas duas aparece uma vez. */
export function sessoesAutorizadas({ periodo, retorno }: FontesVigentes, alunoId: string): Prisma.SessaoPrescritaWhereInput {
  const fontes: Prisma.SessaoPrescritaWhereInput[] = [];
  if (periodo) {
    fontes.push({
      concluidaEm: { gte: periodo.inicioUtc, lt: periodo.fimUtc },
      ficha: { prescricao: { vinculo: { alunoId } } },
    });
  }
  if (retorno) fontes.push({ retornos: { some: { retornoId: retorno.id } } });
  return { concluidaEm: { not: null }, OR: fontes };
}

function depoisDoMarcador(
  base: Prisma.SessaoPrescritaWhereInput, marcador: Marcador | null, ordem: OrdemDasSessoes,
): Prisma.SessaoPrescritaWhereInput {
  if (!marcador) return base;
  const adiante = ordem === 'recentes' ? 'lt' : 'gt';
  return { AND: [base, { OR: [
    { concluidaEm: { [adiante]: marcador.concluidaEm } },
    { concluidaEm: marcador.concluidaEm, id: { [adiante]: marcador.id } },
  ] }] };
}

function paginar(rows: Sessao[], escopo: string, ordem: OrdemDasSessoes) {
  const pagina = rows.slice(0, quantidadePorPagina);
  const temMais = rows.length > quantidadePorPagina && pagina.length > 0;
  return {
    sessoes: pagina.map(sessaoDto),
    proximoCursor: temMais ? codificarCursor({ escopo, sessaoId: pagina[pagina.length - 1].id, ...(ordem === 'recentes' && { ordem }) }) : null,
  };
}

const selecaoSessao = {
  id: true,
  concluidaEm: true,
  ficha: {
    select: {
      nome: true,
      prescricao: { select: { vinculoId: true, vinculo: { select: { alunoId: true } } } },
      exercicios: { orderBy: { ordem: 'asc' as const }, select: { exercicioId: true, nome: true } },
    },
  },
  registros: { orderBy: [{ ordem: 'asc' as const }, { exercicioId: 'asc' as const }], select: {
    exercicioId: true, repeticoes: true, cargaKg: true, duracaoSegundos: true,
  } },
} satisfies Prisma.SessaoPrescritaSelect;

type Sessao = Prisma.SessaoPrescritaGetPayload<{ select: typeof selecaoSessao }>;

function sessaoDto(sessao: Sessao): SessaoCompartilhada {
  return {
    id: sessao.id,
    concluidaEm: sessao.concluidaEm!.toISOString(),
    nomeFicha: sessao.ficha.nome,
    exercicios: sessao.ficha.exercicios,
    registros: sessao.registros,
  };
}

@Injectable()
export class CompartilhamentoSessoesService {
  constructor(private readonly prisma: PrismaService, private readonly vinculos: VinculoAcompanhamentoPolicy) {}

  async consultarAluno(alunoId: string, vinculoId: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.exigirVinculoDoAluno(tx, alunoId, vinculoId);
      const concessao = await tx.compartilhamentoSessoes.findUnique({ where: { vinculoId } });
      return concessao ? configuracao(concessao) : null;
    }, { isolationLevel: 'ReadCommitted' });
  }

  async conceder(alunoId: string, vinculoId: string, dados: ConfiguracaoCompartilhamentoDto) {
    const limites = validarPeriodo(dados);
    return this.prisma.$transaction(async (tx) => {
      await this.exigirVinculoDoAluno(tx, alunoId, vinculoId);
      // Conceder é conteúdo novo para o personal: recusado no Modo de consulta (#150). Consultar e revogar seguem abertos.
      await exigirAcompanhamentoAtivoParaAluno(tx, vinculoId);
      const existente = await tx.compartilhamentoSessoes.findUnique({ where: { vinculoId } });
      const concessao = existente
        ? await tx.compartilhamentoSessoes.update({ where: { vinculoId }, data: {
          id: randomUUID(), inicio: new Date(`${dados.inicio}T00:00:00.000Z`), fim: new Date(`${dados.fim}T00:00:00.000Z`),
          fuso: dados.fuso, inicioUtc: limites.inicio, fimUtc: limites.fim, revogadoEm: null,
        } })
        : await tx.compartilhamentoSessoes.create({ data: {
          id: randomUUID(), vinculoId, inicio: new Date(`${dados.inicio}T00:00:00.000Z`), fim: new Date(`${dados.fim}T00:00:00.000Z`),
          fuso: dados.fuso, inicioUtc: limites.inicio, fimUtc: limites.fim,
        } });
      return configuracao(concessao);
    }, { isolationLevel: 'ReadCommitted' });
  }

  async revogar(alunoId: string, vinculoId: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.exigirVinculoDoAluno(tx, alunoId, vinculoId);
      const atual = await tx.compartilhamentoSessoes.findUnique({ where: { vinculoId } });
      if (!atual || atual.revogadoEm) return atual ? configuracao(atual) : null;
      return configuracao(await tx.compartilhamentoSessoes.update({ where: { vinculoId }, data: { revogadoEm: new Date() } }));
    }, { isolationLevel: 'ReadCommitted' });
  }

  async consultarRetornoAluno(alunoId: string, vinculoId: string): Promise<ConfiguracaoRetornoSessoes | null> {
    return this.prisma.$transaction(async (tx) => {
      await this.exigirVinculoDoAluno(tx, alunoId, vinculoId);
      const retorno = await tx.retornoSessoes.findUnique({ where: { vinculoId }, select: selecaoRetorno });
      return retorno ? configuracaoRetorno(retorno) : null;
    }, { isolationLevel: 'ReadCommitted' });
  }

  /** Revoga a autorização de retorno deste vínculo; não há reconcessão fora de um novo aceite. */
  async revogarRetorno(alunoId: string, vinculoId: string): Promise<ConfiguracaoRetornoSessoes | null> {
    return this.prisma.$transaction(async (tx) => {
      await this.exigirVinculoDoAluno(tx, alunoId, vinculoId);
      const atual = await tx.retornoSessoes.findUnique({ where: { vinculoId }, select: selecaoRetorno });
      if (!atual || atual.revogadoEm) return atual ? configuracaoRetorno(atual) : null;
      return configuracaoRetorno(await tx.retornoSessoes.update({
        where: { vinculoId }, data: { revogadoEm: new Date() }, select: selecaoRetorno,
      }));
    }, { isolationLevel: 'ReadCommitted' });
  }

  listar(
    personalId: string, vinculoId: string, cursorTexto?: string, ordem: OrdemDasSessoes = 'antigas',
  ): Promise<PaginaSessoesCompartilhadas> {
    return this.prisma.$transaction(async (tx) => {
      const par = await this.vinculos.exigirAcompanhamentoDoPersonal(tx, personalId, vinculoId, 'consulta');
      const concessao = await tx.compartilhamentoSessoes.findUnique({ where: { vinculoId } });
      const retorno = await tx.retornoSessoes.findUnique({ where: { vinculoId }, select: selecaoRetorno });
      const resumo = { periodo: concessao ? configuracao(concessao) : null, retorno: retorno ? configuracaoRetorno(retorno) : null };
      const vigentes = fontesVigentes(concessao, retorno);
      if (!vigentes.periodo && !vigentes.retorno) return { autorizado: false, ...resumo, sessoes: [], proximoCursor: null };

      const escopo = escopoDoCursor(vigentes);
      const base = sessoesAutorizadas(vigentes, par.alunoId);
      const marcador = await this.marcadorDoCursor(tx, base, escopo, ordem, cursorTexto);
      const rows = await tx.sessaoPrescrita.findMany({
        where: depoisDoMarcador(base, marcador, ordem),
        orderBy: ordem === 'recentes' ? [{ concluidaEm: 'desc' }, { id: 'desc' }] : [{ concluidaEm: 'asc' }, { id: 'asc' }],
        take: quantidadePorPagina + 1, select: selecaoSessao,
      });
      return { autorizado: true, ...resumo, ...paginar(rows, escopo, ordem) };
    }, { isolationLevel: 'ReadCommitted' });
  }

  /** Resolve o cursor dentro do escopo vigente; fora dele (ou sessão fora das fontes) responde 400. */
  private async marcadorDoCursor(
    tx: Prisma.TransactionClient, base: Prisma.SessaoPrescritaWhereInput, escopo: string, ordem: OrdemDasSessoes, cursorTexto?: string,
  ): Promise<Marcador | null> {
    const cursor = decodificarCursor(cursorTexto);
    if (!cursor) return null;
    if (cursor.escopo !== escopo) throw new BadRequestException('Cursor fora do escopo da autorização atual.');
    // O cursor só continua a leitura na ordem em que foi emitido.
    if ((cursor.ordem ?? 'antigas') !== ordem) throw new BadRequestException('Cursor inválido.');
    const marcador = await tx.sessaoPrescrita.findFirst({ where: { ...base, id: cursor.sessaoId }, select: { id: true, concluidaEm: true } });
    if (!marcador?.concluidaEm) throw new BadRequestException('Cursor fora do escopo da autorização atual.');
    return marcador as Marcador;
  }

  private async exigirVinculoDoAluno(tx: Prisma.TransactionClient, alunoId: string, vinculoId: string) {
    const [vinculo] = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM vinculos_acompanhamento WHERE id = ${vinculoId} AND aluno_id = ${alunoId} AND encerrado_em IS NULL FOR NO KEY UPDATE`;
    if (!vinculo) throw new NotFoundException('Vínculo ativo não encontrado.');
  }
}
