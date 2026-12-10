import { createHash } from 'node:crypto';

import type { Avaliacao, AvaliacaoCompartilhada, CorrigirAvaliacao, FotoAvaliacao, PapelNoVinculo, RevisaoAvaliacao, SalvarAvaliacao } from '@academia/contracts';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Avaliacao as LinhaAvaliacao, Prisma } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';
import { VinculoAcompanhamentoPolicy } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';

const isolamento = { isolationLevel: 'ReadCommitted' } as const;
const ordem = [{ data: 'desc' }, { id: 'asc' }] satisfies Prisma.AvaliacaoOrderByWithRelationInput[];
export const LIMITE_FOTO_AVALIACAO = 20 * 1024 * 1024;

type MetadadoFoto = Pick<FotoAvaliacao, 'id' | 'tipo' | 'tamanho'>;
type FotoPersistida = Pick<FotoAvaliacao, 'id' | 'tamanho'> & { tipo: string };

function metadadoFoto(foto: FotoPersistida): MetadadoFoto {
  if (foto.tipo !== 'image/jpeg' && foto.tipo !== 'image/png') {
    throw new Error('Tipo de foto de avaliação inválido no armazenamento.');
  }
  return { id: foto.id, tipo: foto.tipo, tamanho: foto.tamanho };
}

function registro(linha: LinhaAvaliacao, fotos: MetadadoFoto[] = [], correcaoNaoVista?: boolean): Avaliacao {
  return {
    id: linha.id,
    vinculoId: linha.vinculoId,
    data: linha.data.toISOString().slice(0, 10),
    objetivos: linha.objetivos ?? undefined,
    experiencia: linha.experiencia ?? undefined,
    limitacoes: linha.limitacoes ?? undefined,
    observacoes: linha.observacoes ?? undefined,
    pesoKg: linha.pesoKg ?? undefined,
    alturaCm: linha.alturaCm ?? undefined,
    circunferencias: linha.circunferencias as unknown as SalvarAvaliacao['circunferencias'],
    testes: linha.testes as unknown as SalvarAvaliacao['testes'],
    publicadaEm: linha.publicadaEm?.toISOString() ?? null,
    revisao: linha.revisaoAtual,
    ...(correcaoNaoVista === undefined ? {} : { correcaoNaoVista }),
    fotos,
  };
}

function revisaoRegistro(linha: {
  revisao: number; data: Date; objetivos: string | null; experiencia: string | null; limitacoes: string | null;
  observacoes: string | null; pesoKg: number | null; alturaCm: number | null; circunferencias: unknown; testes: unknown;
  publicadaEm: Date; corrigidaEm: Date; fotosIds: unknown;
}, fotos: MetadadoFoto[]): RevisaoAvaliacao {
  const ids = Array.isArray(linha.fotosIds) ? new Set(linha.fotosIds.filter((id): id is string => typeof id === 'string')) : new Set<string>();
  return {
    revisao: linha.revisao,
    data: linha.data.toISOString().slice(0, 10),
    objetivos: linha.objetivos ?? undefined,
    experiencia: linha.experiencia ?? undefined,
    limitacoes: linha.limitacoes ?? undefined,
    observacoes: linha.observacoes ?? undefined,
    pesoKg: linha.pesoKg ?? undefined,
    alturaCm: linha.alturaCm ?? undefined,
    circunferencias: linha.circunferencias as SalvarAvaliacao['circunferencias'],
    testes: linha.testes as SalvarAvaliacao['testes'],
    publicadaEm: linha.publicadaEm.toISOString(),
    corrigidaEm: linha.corrigidaEm.toISOString(),
    fotos: fotos.filter(({ id }) => ids.has(id)),
  };
}

function tipoImagem(buffer: Buffer, declarado?: string): 'image/jpeg' | 'image/png' {
  let reconhecido: 'image/jpeg' | 'image/png' | undefined;
  if (buffer.length >= 33 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    reconhecido = imagemPngValida(buffer) ? 'image/png' : undefined;
  } else if (buffer.length >= 12 && buffer[0] === 0xff && buffer[1] === 0xd8) {
    reconhecido = imagemJpegValida(buffer) ? 'image/jpeg' : undefined;
  }
  if (!reconhecido || !declarado || declarado.toLowerCase() !== reconhecido) {
    throw new BadRequestException('Envie uma imagem JPEG ou PNG válida.');
  }
  return reconhecido;
}

function imagemPngValida(buffer: Buffer): boolean {
  if (buffer.readUInt32BE(8) !== 13 || buffer.toString('ascii', 12, 16) !== 'IHDR'
    || !buffer.readUInt32BE(16) || !buffer.readUInt32BE(20)) return false;
  let posicao = 8;
  let encontrouImagem = false;
  while (posicao + 12 <= buffer.length) {
    const tamanho = buffer.readUInt32BE(posicao);
    const tipo = buffer.toString('ascii', posicao + 4, posicao + 8);
    const fim = posicao + 12 + tamanho;
    if (fim > buffer.length) return false;
    if (tipo === 'IDAT') encontrouImagem = true;
    if (tipo === 'IEND') return tamanho === 0 && encontrouImagem && fim === buffer.length;
    posicao = fim;
  }
  return false;
}

function imagemJpegValida(buffer: Buffer): boolean {
  if (buffer[buffer.length - 2] !== 0xff || buffer[buffer.length - 1] !== 0xd9) return false;
  let posicao = 2;
  let encontrouQuadro = false;
  while (posicao + 4 <= buffer.length - 2) {
    if (buffer[posicao] !== 0xff) return false;
    while (buffer[posicao] === 0xff) posicao += 1;
    const marcador = buffer[posicao++];
    if (marcador === 0xda) return encontrouQuadro;
    if (marcador === 0xd8 || marcador === 0x01 || (marcador >= 0xd0 && marcador <= 0xd7)) continue;
    if (posicao + 2 > buffer.length) return false;
    const tamanho = buffer.readUInt16BE(posicao);
    if (tamanho < 2 || posicao + tamanho > buffer.length) return false;
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marcador)) {
      if (tamanho < 8 || !buffer.readUInt16BE(posicao + 3) || !buffer.readUInt16BE(posicao + 5)) return false;
      encontrouQuadro = true;
    }
    posicao += tamanho;
  }
  return false;
}

function camposRascunho(dados: SalvarAvaliacao) {
  return {
    data: new Date(dados.data),
    objetivos: dados.objetivos ?? null,
    experiencia: dados.experiencia ?? null,
    limitacoes: dados.limitacoes ?? null,
    observacoes: dados.observacoes ?? null,
    pesoKg: dados.pesoKg ?? null,
    alturaCm: dados.alturaCm ?? null,
    circunferencias: (dados.circunferencias ?? []).map(({ nome, valorCm }) => ({ nome, valorCm })),
    testes: (dados.testes ?? []).map(({ nome, resultado, unidade }) => ({ nome, resultado, unidade })),
  };
}

function assinaturaJson(valor: unknown): string {
  if (Array.isArray(valor)) return `[${valor.map(assinaturaJson).join(',')}]`;
  if (valor && typeof valor === 'object') {
    return `{${Object.entries(valor).sort(([a], [b]) => a.localeCompare(b)).map(([chave, item]) => `${JSON.stringify(chave)}:${assinaturaJson(item)}`).join(',')}}`;
  }
  return JSON.stringify(valor) ?? 'null';
}

async function obter(tx: Prisma.TransactionClient, vinculoId: string, id: string) {
  const avaliacao = await tx.avaliacao.findUnique({ where: { id, vinculoId } });
  if (!avaliacao) throw new NotFoundException('Avaliação não encontrada.');
  const fotos = await tx.fotoAvaliacao.findMany({
    where: { avaliacaoId: id }, select: { id: true, tipo: true, tamanho: true }, orderBy: { id: 'asc' },
  });
  return registro(avaliacao, fotos.map(metadadoFoto));
}

/**
 * Projeção de uma única revisão publicada, sem fotos nem histórico (#95). O chamador autoriza o
 * item na mesma transação. A revisão atual sai da linha viva; uma anterior, do snapshot gravado
 * na correção, lido na mesma instrução que confirma a revisão atual.
 */
export async function projetarRevisaoPublicada(tx: Prisma.TransactionClient, id: string, revisao: number): Promise<AvaliacaoCompartilhada | null> {
  const avaliacao = await tx.avaliacao.findFirst({ where: { id, publicadaEm: { not: null } } });
  if (!avaliacao?.publicadaEm) return null;
  const fonte = avaliacao.revisaoAtual === revisao
    ? { ...avaliacao, publicadaEm: avaliacao.publicadaEm }
    : await tx.revisaoAvaliacao.findUnique({ where: { avaliacaoId_revisao: { avaliacaoId: id, revisao } } });
  return fonte ? revisaoCompartilhada(id, revisao, fonte) : null;
}

type FonteRevisao = Pick<LinhaAvaliacao, 'data' | 'objetivos' | 'experiencia' | 'limitacoes' | 'observacoes' | 'pesoKg'
  | 'alturaCm' | 'circunferencias' | 'testes'> & { publicadaEm: Date };

const semNulo = <T>(valor: T | null): T | undefined => valor ?? undefined;

/** Mapeamento puro da linha viva ou do snapshot para o contrato compartilhado, sem fotos. */
function revisaoCompartilhada(id: string, revisao: number, fonte: FonteRevisao): AvaliacaoCompartilhada {
  return {
    id, revisao, data: fonte.data.toISOString().slice(0, 10),
    objetivos: semNulo(fonte.objetivos), experiencia: semNulo(fonte.experiencia),
    limitacoes: semNulo(fonte.limitacoes), observacoes: semNulo(fonte.observacoes),
    pesoKg: semNulo(fonte.pesoKg), alturaCm: semNulo(fonte.alturaCm),
    circunferencias: fonte.circunferencias as unknown as AvaliacaoCompartilhada['circunferencias'],
    testes: fonte.testes as unknown as AvaliacaoCompartilhada['testes'],
    publicadaEm: fonte.publicadaEm.toISOString(),
  };
}

@Injectable()
export class AvaliacoesService {
  constructor(private readonly prisma: PrismaService, private readonly vinculos: VinculoAcompanhamentoPolicy) {}

  async listar(contaId: string, vinculoId: string, papel: PapelNoVinculo): Promise<Avaliacao[]> {
    if (papel === 'aluno') {
      const vinculo = await this.prisma.vinculoAcompanhamento.findUnique({
        where: { id: vinculoId, alunoId: contaId },
        select: { avaliacoes: { where: { publicadaEm: { not: null } }, orderBy: ordem, include: {
          fotos: { select: { id: true, tipo: true, tamanho: true }, orderBy: { id: 'asc' } },
          leituras: { where: { contaId }, select: { vistoRevisao: true } },
        } } },
      });
      if (!vinculo) throw new NotFoundException('Vínculo não encontrado.');
      return vinculo.avaliacoes.map(({ fotos, leituras, ...avaliacao }) => registro(
        avaliacao, fotos.map(metadadoFoto), avaliacao.revisaoAtual > (leituras[0]?.vistoRevisao ?? 1),
      ));
    }
    return this.prisma.$transaction(async (tx) => {
      await this.vinculos.exigirAcompanhamentoDoPersonal(tx, contaId, vinculoId, 'consulta');
      const avaliacoes = await tx.avaliacao.findMany({ where: { vinculoId }, orderBy: ordem, include: {
        fotos: { select: { id: true, tipo: true, tamanho: true }, orderBy: { id: 'asc' } },
      } });
      return avaliacoes.map(({ fotos, ...avaliacao }) => registro(avaliacao, fotos.map(metadadoFoto)));
    }, isolamento);
  }

  corrigir(contaId: string, vinculoId: string, id: string, dados: CorrigirAvaliacao): Promise<Avaliacao> {
    return this.prisma.$transaction(async (tx) => {
      await this.vinculos.exigirAcompanhamentoDoPersonal(tx, contaId, vinculoId, 'atendimento');
      const bloqueio = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM avaliacoes WHERE id = ${id} AND vinculo_id = ${vinculoId} FOR UPDATE
      `;
      if (!bloqueio.length) throw new NotFoundException('Avaliação não encontrada.');
      const linha = await tx.avaliacao.findUniqueOrThrow({ where: { id, vinculoId } });
      if (!linha.publicadaEm) throw new ConflictException('Só é possível corrigir uma avaliação publicada.');

      const campos = {
        objetivos: dados.objetivos ?? null,
        experiencia: dados.experiencia ?? null,
        limitacoes: dados.limitacoes ?? null,
        observacoes: dados.observacoes ?? null,
        pesoKg: dados.pesoKg ?? null,
        alturaCm: dados.alturaCm ?? null,
        circunferencias: (dados.circunferencias ?? []).map(({ nome, valorCm }) => ({ nome, valorCm })),
        testes: (dados.testes ?? []).map(({ nome, resultado, unidade }) => ({ nome, resultado, unidade })),
      };
      const impressao = { revisaoBase: dados.revisaoBase, ...campos };
      const anteriorTentativa = await tx.revisaoAvaliacao.findUnique({
        where: { avaliacaoId_tentativaId: { avaliacaoId: id, tentativaId: dados.tentativaId } },
      });
      if (anteriorTentativa) {
        if (assinaturaJson(anteriorTentativa.impressao) !== assinaturaJson(impressao)) {
          throw new ConflictException('O identificador da tentativa já foi usado com outros dados.');
        }
        return this.projecaoRevisao(tx, id, vinculoId, anteriorTentativa.revisaoResultante);
      }
      if (linha.revisaoAtual !== dados.revisaoBase) throw new ConflictException('A avaliação foi corrigida por outra sessão. Recarregue os dados.');
      const fotos = await tx.fotoAvaliacao.findMany({ where: { avaliacaoId: id }, select: { id: true }, orderBy: { id: 'asc' } });
      const corrigidaEm = new Date();
      await tx.revisaoAvaliacao.create({ data: {
        avaliacaoId: id, revisao: linha.revisaoAtual, revisaoResultante: linha.revisaoAtual + 1,
        tentativaId: dados.tentativaId, impressao: impressao as object,
        data: linha.data, objetivos: linha.objetivos, experiencia: linha.experiencia, limitacoes: linha.limitacoes,
        observacoes: linha.observacoes, pesoKg: linha.pesoKg, alturaCm: linha.alturaCm,
        circunferencias: linha.circunferencias as object, testes: linha.testes as object,
        fotosIds: fotos.map(({ id: fotoId }) => fotoId), publicadaEm: linha.publicadaEm, corrigidaEm,
      } });
      await tx.avaliacao.update({ where: { id }, data: { ...campos, revisaoAtual: linha.revisaoAtual + 1 } });
      return obter(tx, vinculoId, id);
    }, isolamento);
  }

  async historico(contaId: string, vinculoId: string, id: string, papel: PapelNoVinculo): Promise<RevisaoAvaliacao[]> {
    return this.prisma.$transaction(async (tx) => {
      if (papel === 'personal') await this.vinculos.exigirAcompanhamentoDoPersonal(tx, contaId, vinculoId, 'consulta');
      const avaliacao = await tx.avaliacao.findFirst({ where: { id, vinculoId, ...(papel === 'aluno' ? { publicadaEm: { not: null }, vinculo: { alunoId: contaId } } : {}) } });
      if (!avaliacao) throw new NotFoundException('Avaliação não encontrada.');
      const [snapshots, fotos] = await Promise.all([
        tx.revisaoAvaliacao.findMany({ where: { avaliacaoId: id }, orderBy: { revisao: 'desc' } }),
        tx.fotoAvaliacao.findMany({ where: { avaliacaoId: id }, select: { id: true, tipo: true, tamanho: true }, orderBy: { id: 'asc' } }),
      ]);
      return snapshots.map((snapshot) => revisaoRegistro(snapshot, fotos.map(metadadoFoto)));
    }, isolamento);
  }

  marcarVista(contaId: string, vinculoId: string, id: string, revisao: number): Promise<{ revisao: number }> {
    return this.prisma.$transaction(async (tx) => {
      const avaliacao = await tx.avaliacao.findFirst({ where: { id, vinculoId, publicadaEm: { not: null }, vinculo: { alunoId: contaId } }, select: { revisaoAtual: true } });
      if (!avaliacao) throw new NotFoundException('Avaliação não encontrada.');
      if (avaliacao.revisaoAtual !== revisao) throw new ConflictException('Há uma correção mais recente. Recarregue a avaliação.');
      await tx.$executeRaw`
        INSERT INTO leituras_avaliacao (avaliacao_id, conta_id, visto_revisao)
        VALUES (${id}, ${contaId}, ${revisao})
        ON CONFLICT (avaliacao_id, conta_id) DO UPDATE
        SET visto_revisao = GREATEST(leituras_avaliacao.visto_revisao, EXCLUDED.visto_revisao)
      `;
      return { revisao };
    }, isolamento);
  }

  private async projecaoRevisao(tx: Prisma.TransactionClient, id: string, vinculoId: string, revisao: number) {
    const atual = await tx.avaliacao.findUniqueOrThrow({ where: { id, vinculoId }, include: {
      fotos: { select: { id: true, tipo: true, tamanho: true }, orderBy: { id: 'asc' } },
    } });
    if (atual.revisaoAtual === revisao) return registro(atual, atual.fotos.map(metadadoFoto));
    const snapshot = await tx.revisaoAvaliacao.findFirst({ where: { avaliacaoId: id, revisao }, include: { avaliacao: true } });
    if (!snapshot) throw new ConflictException('A revisão desta tentativa não está disponível.');
    const leitura = await tx.fotoAvaliacao.findMany({ where: { avaliacaoId: id }, select: { id: true, tipo: true, tamanho: true }, orderBy: { id: 'asc' } });
    return {
      ...registro(snapshot.avaliacao), revisao: snapshot.revisao,
      objetivos: snapshot.objetivos ?? undefined, experiencia: snapshot.experiencia ?? undefined,
      limitacoes: snapshot.limitacoes ?? undefined, observacoes: snapshot.observacoes ?? undefined,
      pesoKg: snapshot.pesoKg ?? undefined, alturaCm: snapshot.alturaCm ?? undefined,
      circunferencias: snapshot.circunferencias as unknown as SalvarAvaliacao['circunferencias'],
      testes: snapshot.testes as unknown as SalvarAvaliacao['testes'],
      fotos: leitura.filter((foto) => (snapshot.fotosIds as string[]).includes(foto.id)).map(metadadoFoto),
    };
  }

  salvar(contaId: string, vinculoId: string, id: string, dados: SalvarAvaliacao): Promise<Avaliacao> {
    return this.prisma.$transaction(async (tx) => {
      await this.vinculos.exigirAcompanhamentoDoPersonal(tx, contaId, vinculoId, 'atendimento');
      const campos = camposRascunho(dados);
      const insercao = await tx.avaliacao.createMany({ data: { id, vinculoId, ...campos }, skipDuplicates: true });
      if (!insercao.count) {
        await tx.avaliacao.updateMany({ where: { id, vinculoId, publicadaEm: null }, data: campos });
      }
      const avaliacao = await obter(tx, vinculoId, id);
      if (avaliacao.publicadaEm) throw new ConflictException('A avaliação já foi publicada.');
      return avaliacao;
    }, isolamento);
  }

  publicar(contaId: string, vinculoId: string, id: string): Promise<Avaliacao> {
    return this.prisma.$transaction(async (tx) => {
      await this.vinculos.exigirAcompanhamentoDoPersonal(tx, contaId, vinculoId, 'atendimento');
      await tx.avaliacao.updateMany({ where: { id, vinculoId, publicadaEm: null }, data: { publicadaEm: new Date() } });
      return obter(tx, vinculoId, id);
    }, isolamento);
  }

  async anexarFoto(contaId: string, vinculoId: string, id: string,
    arquivo?: { buffer: Buffer; mimetype?: string }): Promise<Pick<FotoAvaliacao, 'id'>> {
    return this.prisma.$transaction(async (tx) => {
      await this.vinculos.exigirAcompanhamentoDoPersonal(tx, contaId, vinculoId, 'atendimento');
      if (!arquivo?.buffer.length || arquivo.buffer.length > LIMITE_FOTO_AVALIACAO) {
        throw new BadRequestException('Envie uma foto de até 20 MiB.');
      }
      const tipo = tipoImagem(arquivo.buffer, arquivo.mimetype);
      const hash = createHash('sha256').update(arquivo.buffer).digest('hex');
      const [avaliacao] = await tx.$queryRaw<{ id: string; publicadaEm: Date | null }[]>`
        SELECT id, publicada_em AS "publicadaEm"
        FROM avaliacoes
        WHERE id = ${id} AND vinculo_id = ${vinculoId}
        FOR UPDATE
      `;
      if (!avaliacao) throw new NotFoundException('Avaliação não encontrada.');
      if (avaliacao.publicadaEm) throw new ConflictException('A avaliação já foi publicada.');
      const chave = { avaliacaoId: id, hash };
      await tx.fotoAvaliacao.createMany({
        data: { ...chave, tipo, tamanho: arquivo.buffer.length, conteudo: arquivo.buffer },
        skipDuplicates: true,
      });
      const foto = await tx.fotoAvaliacao.findUniqueOrThrow({
        where: { avaliacaoId_hash: chave }, select: { id: true },
      });
      return foto;
    }, isolamento);
  }

  abrirFoto(contaId: string, vinculoId: string, papel: PapelNoVinculo, id: string, fotoId: string) {
    return this.prisma.$transaction(async (tx) => {
      if (papel === 'personal') {
        await this.vinculos.exigirAcompanhamentoDoPersonal(tx, contaId, vinculoId, 'consulta');
      } else {
        const vinculo = await tx.vinculoAcompanhamento.findFirst({
          where: { id: vinculoId, alunoId: contaId }, select: { id: true },
        });
        if (!vinculo) throw new NotFoundException('Vínculo não encontrado.');
      }
      const foto = await tx.fotoAvaliacao.findFirst({
        where: {
          id: fotoId,
          avaliacaoId: id,
          avaliacao: { vinculoId, ...(papel === 'aluno' ? { publicadaEm: { not: null } } : {}) },
        },
        select: { tipo: true, tamanho: true, conteudo: true },
      });
      if (!foto) throw new NotFoundException('Foto da avaliação não encontrada.');
      return foto;
    }, isolamento);
  }
}
