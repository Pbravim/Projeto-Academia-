import { randomUUID } from 'node:crypto';

import type {
  AvaliacaoCompartilhada, EstadoItemCompartilhado, FotoAvaliacao, ItemCompartilhado, PaginaItensCompartilhados,
  PaginaItensCompartilhaveis, TipoItemCompartilhavel,
} from '@academia/contracts';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { exigirAcompanhamentoAtivoParaAluno } from '../assinatura-profissional/acompanhamento-somente-leitura';
import { projetarRevisaoPublicada } from '../avaliacoes/avaliacoes.service';
import { poseGravada } from '../avaliacoes/composicao-avaliacao';
import { lerPartesFoto } from '../avaliacoes/partes-foto';
import { PrismaService } from '../prisma/prisma.service';

import { VinculoAcompanhamentoPolicy } from './vinculo-acompanhamento.policy';

const quantidadePorPagina = 20;
const isolamento = { isolationLevel: 'ReadCommitted' } as const;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const dataIso = /^\d{4}-\d{2}-\d{2}$/;
const instanteIso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const naoEncontrado = 'Item compartilhável não encontrado.';

type Formato = FotoAvaliacao['tipo'];
interface CursorOpcoes { data: string; id: string }
interface CursorItens { em: string; tipo: TipoItemCompartilhavel; id: string }
interface Origem { avaliacaoId: string; vinculoOrigemId: string }

function formato(tipo: string): Formato {
  if (tipo !== 'image/jpeg' && tipo !== 'image/png') throw new Error('Tipo de foto de avaliação inválido no armazenamento.');
  return tipo;
}

function codificar(cursor: CursorOpcoes | CursorItens) {
  return Buffer.from(JSON.stringify(cursor)).toString('base64url');
}

function decodificar<T>(valor: string | undefined, valido: (cursor: Record<string, unknown>) => boolean): T | null {
  if (valor === undefined || valor === '') return null;
  if (valor.length > 512) throw new BadRequestException('Cursor inválido.');
  try {
    const cursor = JSON.parse(Buffer.from(valor, 'base64url').toString('utf8')) as Record<string, unknown>;
    if (!cursor || typeof cursor !== 'object' || !valido(cursor)) throw new Error('Formato inválido');
    return cursor as T;
  } catch {
    throw new BadRequestException('Cursor inválido.');
  }
}

const cursorOpcoes = (valor?: string) => decodificar<CursorOpcoes>(valor, (c) =>
  typeof c.data === 'string' && dataIso.test(c.data) && !Number.isNaN(Date.parse(c.data)) && typeof c.id === 'string' && uuid.test(c.id));

const cursorItens = (valor?: string) => decodificar<CursorItens>(valor, (c) =>
  typeof c.em === 'string' && instanteIso.test(c.em) && !Number.isNaN(Date.parse(c.em))
  && (c.tipo === 'avaliacao' || c.tipo === 'foto') && typeof c.id === 'string' && uuid.test(c.id));

interface LinhaItem {
  tipo: TipoItemCompartilhavel; id: string; concedidoEm: Date; data: Date | null; revisao: number | null;
  formato: string | null; tamanho: number | null; pose: string | null; avaliacaoId: string | null;
}

function itemDto(linha: LinhaItem): ItemCompartilhado {
  const pose = poseGravada(linha.pose);
  return {
    tipo: linha.tipo, id: linha.id, concedidoEm: linha.concedidoEm.toISOString(),
    data: linha.data ? linha.data.toISOString().slice(0, 10) : null,
    revisao: linha.revisao, formato: linha.formato === null ? null : formato(linha.formato), tamanho: linha.tamanho,
    ...(pose ? { pose } : {}), ...(linha.avaliacaoId ? { avaliacaoId: linha.avaliacaoId } : {}),
  };
}

/**
 * Concessões por item (#95), independentes da concessão de período (#94). Mutações do aluno travam o
 * vínculo destinatário (FOR NO KEY UPDATE) antes de tocar as concessões, como na #94 e no encerramento;
 * a leitura do personal passa pelo gate de consulta (FOR SHARE no mesmo vínculo) e repete a autorização
 * do item antes de selecionar o payload ou os bytes, na mesma transação.
 */
@Injectable()
export class CompartilhamentoItensService {
  constructor(private readonly prisma: PrismaService, private readonly vinculos: VinculoAcompanhamentoPolicy) {}

  listarOpcoes(alunoId: string, vinculoId: string, cursorTexto?: string): Promise<PaginaItensCompartilhaveis> {
    const cursor = cursorOpcoes(cursorTexto);
    return this.prisma.$transaction(async (tx) => {
      await this.exigirDestinoDoAluno(tx, alunoId, vinculoId);
      const concessaoVigente = { where: { vinculoId, revogadoEm: null } };
      const base: Prisma.AvaliacaoWhereInput = { publicadaEm: { not: null }, vinculo: { alunoId } };
      const dataCursor = cursor ? new Date(`${cursor.data}T00:00:00.000Z`) : null;
      const linhas = await tx.avaliacao.findMany({
        where: cursor ? { ...base, OR: [{ data: { lt: dataCursor! } }, { data: dataCursor!, id: { gt: cursor.id } }] } : base,
        orderBy: [{ data: 'desc' }, { id: 'asc' }],
        take: quantidadePorPagina + 1,
        select: {
          id: true, data: true, revisaoAtual: true,
          compartilhamentos: { ...concessaoVigente, select: { revisao: true } },
          fotos: { orderBy: { id: 'asc' }, select: {
            id: true, tipo: true, tamanho: true, compartilhamentos: { ...concessaoVigente, select: { id: true } },
          } },
        },
      });
      const pagina = linhas.slice(0, quantidadePorPagina);
      const ultima = pagina[pagina.length - 1];
      return {
        itens: pagina.map((linha) => ({
          id: linha.id,
          data: linha.data.toISOString().slice(0, 10),
          revisaoAtual: linha.revisaoAtual,
          revisaoCompartilhada: linha.compartilhamentos[0]?.revisao ?? null,
          fotos: linha.fotos.map((foto) => ({
            id: foto.id, tipo: formato(foto.tipo), tamanho: foto.tamanho, compartilhada: foto.compartilhamentos.length > 0,
          })),
        })),
        proximoCursor: linhas.length > quantidadePorPagina && ultima
          ? codificar({ data: ultima.data.toISOString().slice(0, 10), id: ultima.id }) : null,
      };
    }, isolamento);
  }

  conceder(alunoId: string, vinculoId: string, tipo: TipoItemCompartilhavel, id: string, revisao?: number): Promise<EstadoItemCompartilhado> {
    if (tipo === 'avaliacao' && revisao === undefined) throw new BadRequestException('Informe a revisão publicada que deseja compartilhar.');
    if (tipo === 'foto' && revisao !== undefined) throw new BadRequestException('Fotos não têm revisão.');
    return this.prisma.$transaction(async (tx) => {
      await this.exigirDestinoDoAluno(tx, alunoId, vinculoId);
      // Conceder é conteúdo novo para o personal: recusado no Modo de consulta (#294). Listar e revogar seguem abertos.
      await exigirAcompanhamentoAtivoParaAluno(tx, vinculoId);
      const agora = new Date();
      // Reconceder um item vigente é idempotente; depois de revogar, é uma autorização nova (nova data).
      if (tipo === 'foto') {
        const origem = await this.fotoDoAluno(tx, alunoId, id);
        const atual = await tx.compartilhamentoFoto.findUnique({ where: { vinculoId_fotoId: { vinculoId, fotoId: id } } });
        if (!atual) {
          await tx.compartilhamentoFoto.create({ data: { id: randomUUID(), vinculoId, alunoId, ...origem, fotoId: id, concedidoEm: agora } });
        } else if (atual.revogadoEm) {
          await tx.compartilhamentoFoto.update({ where: { id: atual.id }, data: { revogadoEm: null, concedidoEm: agora } });
        }
        return { tipo, id, compartilhado: true, revisao: null };
      }
      const avaliacao = await this.avaliacaoDoAluno(tx, alunoId, id);
      if (avaliacao.revisaoAtual !== revisao) {
        throw new ConflictException('A avaliação tem outra revisão publicada. Recarregue as opções antes de confirmar.');
      }
      const atual = await tx.compartilhamentoAvaliacao.findUnique({ where: { vinculoId_avaliacaoId: { vinculoId, avaliacaoId: id } } });
      if (!atual) {
        await tx.compartilhamentoAvaliacao.create({ data: {
          id: randomUUID(), vinculoId, alunoId, vinculoOrigemId: avaliacao.vinculoOrigemId, avaliacaoId: id, revisao, concedidoEm: agora,
        } });
      } else if (atual.revogadoEm || atual.revisao !== revisao) {
        await tx.compartilhamentoAvaliacao.update({ where: { id: atual.id }, data: { revisao, revogadoEm: null, concedidoEm: agora } });
      }
      return { tipo, id, compartilhado: true, revisao };
    }, isolamento);
  }

  revogar(alunoId: string, vinculoId: string, tipo: TipoItemCompartilhavel, id: string): Promise<EstadoItemCompartilhado> {
    return this.prisma.$transaction(async (tx) => {
      await this.exigirDestinoDoAluno(tx, alunoId, vinculoId);
      const agora = new Date();
      if (tipo === 'foto') {
        await this.fotoDoAluno(tx, alunoId, id);
        await tx.compartilhamentoFoto.updateMany({ where: { vinculoId, fotoId: id, revogadoEm: null }, data: { revogadoEm: agora } });
      } else {
        await this.avaliacaoDoAluno(tx, alunoId, id);
        await tx.compartilhamentoAvaliacao.updateMany({ where: { vinculoId, avaliacaoId: id, revogadoEm: null }, data: { revogadoEm: agora } });
      }
      return { tipo, id, compartilhado: false, revisao: null };
    }, isolamento);
  }

  listarCompartilhados(personalId: string, vinculoId: string, cursorTexto?: string): Promise<PaginaItensCompartilhados> {
    const cursor = cursorItens(cursorTexto);
    return this.prisma.$transaction(async (tx) => {
      const { alunoId } = await this.vinculos.exigirAcompanhamentoDoPersonal(tx, personalId, vinculoId, 'consulta');
      // A foto leva a data e a pose; o id da avaliação dela, só se a avaliação também estiver concedida a este vínculo.
      const linhas = await tx.$queryRaw<LinhaItem[]>`
        SELECT * FROM (
          SELECT 'avaliacao' AS tipo, c.avaliacao_id AS id, c.concedido_em AS "concedidoEm", a.data AS data,
                 c.revisao AS revisao, NULL::text AS formato, NULL::int AS tamanho, NULL::text AS pose, NULL::text AS "avaliacaoId"
          FROM compartilhamentos_avaliacoes c
          JOIN avaliacoes a ON a.id = c.avaliacao_id AND a.vinculo_id = c.vinculo_origem_id AND a.publicada_em IS NOT NULL
          WHERE c.vinculo_id = ${vinculoId} AND c.aluno_id = ${alunoId} AND c.revogado_em IS NULL
          UNION ALL
          SELECT 'foto', c.foto_id, c.concedido_em, a.data, NULL::int, f.tipo, f.tamanho, f.pose, ca.avaliacao_id
          FROM compartilhamentos_fotos c
          JOIN fotos_avaliacao f ON f.id = c.foto_id AND f.avaliacao_id = c.avaliacao_id
          JOIN avaliacoes a ON a.id = c.avaliacao_id AND a.vinculo_id = c.vinculo_origem_id AND a.publicada_em IS NOT NULL
          LEFT JOIN compartilhamentos_avaliacoes ca ON ca.vinculo_id = c.vinculo_id AND ca.aluno_id = c.aluno_id
            AND ca.avaliacao_id = c.avaliacao_id AND ca.vinculo_origem_id = c.vinculo_origem_id AND ca.revogado_em IS NULL
          WHERE c.vinculo_id = ${vinculoId} AND c.aluno_id = ${alunoId} AND c.revogado_em IS NULL
        ) itens
        WHERE ${cursor === null}
           OR ("concedidoEm", tipo, id) < (${cursor?.em ?? null}::timestamptz, ${cursor?.tipo ?? null}::text, ${cursor?.id ?? null}::text)
        ORDER BY "concedidoEm" DESC, tipo DESC, id DESC
        LIMIT ${quantidadePorPagina + 1}`;
      const pagina = linhas.slice(0, quantidadePorPagina);
      const ultima = pagina[pagina.length - 1];
      return {
        itens: pagina.map(itemDto),
        proximoCursor: linhas.length > quantidadePorPagina && ultima
          ? codificar({ em: ultima.concedidoEm.toISOString(), tipo: ultima.tipo, id: ultima.id }) : null,
      };
    }, isolamento);
  }

  lerAvaliacao(personalId: string, vinculoId: string, avaliacaoId: string): Promise<AvaliacaoCompartilhada> {
    return this.prisma.$transaction(async (tx) => {
      const { alunoId } = await this.vinculos.exigirAcompanhamentoDoPersonal(tx, personalId, vinculoId, 'consulta');
      const concessao = await tx.compartilhamentoAvaliacao.findFirst({
        where: { vinculoId, alunoId, avaliacaoId, revogadoEm: null }, select: { revisao: true },
      });
      if (!concessao) throw new NotFoundException(naoEncontrado);
      const avaliacao = await projetarRevisaoPublicada(tx, avaliacaoId, concessao.revisao);
      if (!avaliacao) throw new NotFoundException(naoEncontrado);
      return avaliacao;
    }, isolamento);
  }

  abrirFoto(personalId: string, vinculoId: string, fotoId: string): Promise<{ tipo: Formato; tamanho: number; conteudo: Uint8Array }> {
    return this.prisma.$transaction(async (tx) => {
      const { alunoId } = await this.vinculos.exigirAcompanhamentoDoPersonal(tx, personalId, vinculoId, 'consulta');
      const concessao = await tx.compartilhamentoFoto.findFirst({
        where: { vinculoId, alunoId, fotoId, revogadoEm: null }, select: { avaliacaoId: true },
      });
      if (!concessao) throw new NotFoundException(naoEncontrado);
      const foto = await tx.fotoAvaliacao.findFirst({
        where: { id: fotoId, avaliacaoId: concessao.avaliacaoId, avaliacao: { publicadaEm: { not: null } } },
        select: { id: true, tipo: true, tamanho: true, hash: true },
      });
      if (!foto) throw new NotFoundException(naoEncontrado);
      const tipo = formato(foto.tipo);
      return { tipo, tamanho: foto.tamanho, conteudo: await lerPartesFoto(tx, foto, naoEncontrado) };
    }, isolamento);
  }

  private async exigirDestinoDoAluno(tx: Prisma.TransactionClient, alunoId: string, vinculoId: string) {
    const [vinculo] = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM vinculos_acompanhamento WHERE id = ${vinculoId} AND aluno_id = ${alunoId} AND encerrado_em IS NULL FOR NO KEY UPDATE`;
    if (!vinculo) throw new NotFoundException('Vínculo ativo não encontrado.');
  }

  /** Cadeia avaliação publicada → vínculo de origem (ativo ou encerrado) → aluno. */
  private async avaliacaoDoAluno(tx: Prisma.TransactionClient, alunoId: string, id: string) {
    const avaliacao = await tx.avaliacao.findFirst({
      where: { id, publicadaEm: { not: null }, vinculo: { alunoId } }, select: { vinculoId: true, revisaoAtual: true },
    });
    if (!avaliacao) throw new NotFoundException(naoEncontrado);
    return { vinculoOrigemId: avaliacao.vinculoId, revisaoAtual: avaliacao.revisaoAtual };
  }

  /** Cadeia foto → avaliação publicada → vínculo de origem → aluno. */
  private async fotoDoAluno(tx: Prisma.TransactionClient, alunoId: string, id: string): Promise<Origem> {
    const foto = await tx.fotoAvaliacao.findFirst({
      where: { id, avaliacao: { publicadaEm: { not: null }, vinculo: { alunoId } } },
      select: { avaliacaoId: true, avaliacao: { select: { vinculoId: true } } },
    });
    if (!foto) throw new NotFoundException(naoEncontrado);
    return { avaliacaoId: foto.avaliacaoId, vinculoOrigemId: foto.avaliacao.vinculoId };
  }
}
