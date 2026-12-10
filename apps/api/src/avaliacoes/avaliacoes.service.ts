import { createHash } from 'node:crypto';

import type { Avaliacao, FotoAvaliacao, PapelNoVinculo, SalvarAvaliacao } from '@academia/contracts';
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

function registro(linha: LinhaAvaliacao, fotos: MetadadoFoto[] = []): Avaliacao {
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
    fotos,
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

async function obter(tx: Prisma.TransactionClient, vinculoId: string, id: string) {
  const avaliacao = await tx.avaliacao.findUnique({ where: { id, vinculoId } });
  if (!avaliacao) throw new NotFoundException('Avaliação não encontrada.');
  const fotos = await tx.fotoAvaliacao.findMany({
    where: { avaliacaoId: id }, select: { id: true, tipo: true, tamanho: true }, orderBy: { id: 'asc' },
  });
  return registro(avaliacao, fotos.map(metadadoFoto));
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
        } } },
      });
      if (!vinculo) throw new NotFoundException('Vínculo não encontrado.');
      return vinculo.avaliacoes.map(({ fotos, ...avaliacao }) => registro(avaliacao, fotos.map(metadadoFoto)));
    }
    return this.prisma.$transaction(async (tx) => {
      await this.vinculos.exigirAcompanhamentoDoPersonal(tx, contaId, vinculoId, 'consulta');
      const avaliacoes = await tx.avaliacao.findMany({ where: { vinculoId }, orderBy: ordem, include: {
        fotos: { select: { id: true, tipo: true, tamanho: true }, orderBy: { id: 'asc' } },
      } });
      return avaliacoes.map(({ fotos, ...avaliacao }) => registro(avaliacao, fotos.map(metadadoFoto)));
    }, isolamento);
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
