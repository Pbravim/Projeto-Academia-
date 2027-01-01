import { createHash } from 'node:crypto';

import type { Avaliacao, AvaliacaoCompartilhada, ComposicaoAvaliacao, CorrigirAvaliacao, FotoAvaliacao, PapelNoVinculo, RevisaoAvaliacao, SalvarAvaliacao } from '@academia/contracts';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { type Avaliacao as LinhaAvaliacao, Prisma } from '@prisma/client';

import { reconhecerImagem, type TipoImagem } from '../arquivos/assinatura-arquivo';
import { PrismaService } from '../prisma/prisma.service';
import { VinculoAcompanhamentoPolicy } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';

import {
  composicaoGravada, composicaoNormalizada, gorduraDaAvaliacao, gorduraGravada, idadeNaData, poseGravada, POSES_FOTO_AVALIACAO,
} from './composicao-avaliacao';
import { gravarPartesFoto, lerPartesFoto } from './partes-foto';

const isolamento = { isolationLevel: 'ReadCommitted' } as const;
const ordem = [{ data: 'desc' }, { id: 'asc' }] satisfies Prisma.AvaliacaoOrderByWithRelationInput[];
export const LIMITE_FOTO_AVALIACAO = 20 * 1024 * 1024;
export const MENSAGEM_RASCUNHO_MUDOU = 'O rascunho mudou em outro aparelho. Atualize antes de continuar.';

type MetadadoFoto = Pick<FotoAvaliacao, 'id' | 'tipo' | 'tamanho' | 'pose'>;
type FotoPersistida = Pick<FotoAvaliacao, 'id' | 'tamanho'> & { tipo: string; pose?: string | null };

/**
 * Dobras, sexo e nascimento como vão para o banco, com o % de gordura calculado na data da
 * avaliação. Composição ausente do pedido não mexe no que está gravado (app anterior à P4, que
 * não conhece o campo); composição vazia (`{}`) apaga.
 */
function camposDaComposicao(composicao: ComposicaoAvaliacao | undefined, data: string) {
  if (composicao === undefined) return {};
  const normalizada = composicaoNormalizada(composicao);
  if (normalizada?.nascimento && idadeNaData(normalizada.nascimento, data) === null) {
    throw new BadRequestException('A data de nascimento não é compatível com a data da avaliação.');
  }
  const gordura = gorduraDaAvaliacao(normalizada, data);
  return {
    composicao: normalizada ? normalizada as object : Prisma.DbNull,
    gordura: gordura ? gordura as object : Prisma.DbNull,
  };
}

/** O que a resposta leva da composição gravada; nada quando a avaliação não tem. */
function composicaoDaLinha(linha: { composicao?: unknown; gordura?: unknown }) {
  const composicao = composicaoGravada(linha.composicao);
  const gordura = gorduraGravada(linha.gordura);
  return { ...(composicao ? { composicao } : {}), ...(gordura ? { gordura } : {}) };
}

/** JSON lido do banco de volta para uma coluna JSON anulável. */
const jsonOuNulo = (valor: unknown) => (valor === null || valor === undefined ? Prisma.DbNull : valor as object);

function metadadoFoto(foto: FotoPersistida): MetadadoFoto {
  if (foto.tipo !== 'image/jpeg' && foto.tipo !== 'image/png') {
    throw new Error('Tipo de foto de avaliação inválido no armazenamento.');
  }
  const pose = poseGravada(foto.pose);
  return { id: foto.id, tipo: foto.tipo, tamanho: foto.tamanho, ...(pose ? { pose } : {}) };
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
    ...composicaoDaLinha(linha),
    publicadaEm: linha.publicadaEm?.toISOString() ?? null,
    ...(linha.publicadaEm ? {} : { versaoDoRascunho: linha.versaoRascunho }),
    revisao: linha.revisaoAtual,
    ...(correcaoNaoVista === undefined ? {} : { correcaoNaoVista }),
    fotos,
  };
}

function revisaoRegistro(linha: {
  revisao: number; data: Date; objetivos: string | null; experiencia: string | null; limitacoes: string | null;
  observacoes: string | null; pesoKg: number | null; alturaCm: number | null; circunferencias: unknown; testes: unknown;
  publicadaEm: Date; corrigidaEm: Date; fotosIds: unknown; composicao?: unknown; gordura?: unknown;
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
    ...composicaoDaLinha(linha),
    publicadaEm: linha.publicadaEm.toISOString(),
    corrigidaEm: linha.corrigidaEm.toISOString(),
    fotos: fotos.filter(({ id }) => ids.has(id)),
  };
}

function tipoImagem(buffer: Buffer, declarado?: string): TipoImagem {
  const reconhecido = reconhecerImagem(buffer);
  if (!reconhecido || !declarado || declarado.toLowerCase() !== reconhecido) {
    throw new BadRequestException('Envie uma imagem JPEG ou PNG válida.');
  }
  return reconhecido;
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
    ...camposDaComposicao(dados.composicao, dados.data),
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
    where: { avaliacaoId: id }, select: { id: true, tipo: true, tamanho: true, pose: true }, orderBy: { id: 'asc' },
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
  | 'alturaCm' | 'circunferencias' | 'testes' | 'composicao' | 'gordura'> & { publicadaEm: Date };

const semNulo = <T>(valor: T | null): T | undefined => valor ?? undefined;

/** Mapeamento puro da linha viva ou do snapshot para o contrato compartilhado, sem fotos, sexo nem nascimento. */
function revisaoCompartilhada(id: string, revisao: number, fonte: FonteRevisao): AvaliacaoCompartilhada {
  const { composicao, gordura } = composicaoDaLinha(fonte);
  return {
    id, revisao, data: fonte.data.toISOString().slice(0, 10),
    objetivos: semNulo(fonte.objetivos), experiencia: semNulo(fonte.experiencia),
    limitacoes: semNulo(fonte.limitacoes), observacoes: semNulo(fonte.observacoes),
    pesoKg: semNulo(fonte.pesoKg), alturaCm: semNulo(fonte.alturaCm),
    circunferencias: fonte.circunferencias as unknown as AvaliacaoCompartilhada['circunferencias'],
    testes: fonte.testes as unknown as AvaliacaoCompartilhada['testes'],
    ...(composicao?.dobrasMm ? { composicao: { dobrasMm: composicao.dobrasMm } } : {}),
    ...(gordura ? { gordura } : {}),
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
          fotos: { select: { id: true, tipo: true, tamanho: true, pose: true }, orderBy: { id: 'asc' } },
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
        fotos: { select: { id: true, tipo: true, tamanho: true, pose: true }, orderBy: { id: 'asc' } },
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
      // Antes de qualquer gravação: nascimento incompatível com a data da avaliação recusa o pedido inteiro.
      const composicaoNova = camposDaComposicao(dados.composicao, linha.data.toISOString().slice(0, 10));
      // A composição só entra na impressão quando veio no pedido (vazia = apagar): tentativas de apps
      // anteriores à P4, que não mandam o campo, continuam reconhecidas e não mexem nela.
      const impressao = {
        revisaoBase: dados.revisaoBase, ...campos,
        ...(dados.composicao === undefined ? {} : { composicao: composicaoNormalizada(dados.composicao) }),
      };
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
        composicao: jsonOuNulo(linha.composicao), gordura: jsonOuNulo(linha.gordura),
        fotosIds: fotos.map(({ id: fotoId }) => fotoId), publicadaEm: linha.publicadaEm, corrigidaEm,
      } });
      await tx.avaliacao.update({ where: { id }, data: {
        ...campos, ...composicaoNova, revisaoAtual: linha.revisaoAtual + 1,
      } });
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
        tx.fotoAvaliacao.findMany({ where: { avaliacaoId: id }, select: { id: true, tipo: true, tamanho: true, pose: true }, orderBy: { id: 'asc' } }),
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
      fotos: { select: { id: true, tipo: true, tamanho: true, pose: true }, orderBy: { id: 'asc' } },
    } });
    if (atual.revisaoAtual === revisao) return registro(atual, atual.fotos.map(metadadoFoto));
    const snapshot = await tx.revisaoAvaliacao.findFirst({ where: { avaliacaoId: id, revisao }, include: { avaliacao: true } });
    if (!snapshot) throw new ConflictException('A revisão desta tentativa não está disponível.');
    const leitura = await tx.fotoAvaliacao.findMany({ where: { avaliacaoId: id }, select: { id: true, tipo: true, tamanho: true, pose: true }, orderBy: { id: 'asc' } });
    return {
      ...registro(snapshot.avaliacao), revisao: snapshot.revisao,
      objetivos: snapshot.objetivos ?? undefined, experiencia: snapshot.experiencia ?? undefined,
      limitacoes: snapshot.limitacoes ?? undefined, observacoes: snapshot.observacoes ?? undefined,
      pesoKg: snapshot.pesoKg ?? undefined, alturaCm: snapshot.alturaCm ?? undefined,
      circunferencias: snapshot.circunferencias as unknown as SalvarAvaliacao['circunferencias'],
      testes: snapshot.testes as unknown as SalvarAvaliacao['testes'],
      composicao: undefined, gordura: undefined, ...composicaoDaLinha(snapshot),
      fotos: leitura.filter((foto) => (snapshot.fotosIds as string[]).includes(foto.id)).map(metadadoFoto),
    };
  }

  salvar(contaId: string, vinculoId: string, id: string, dados: SalvarAvaliacao): Promise<Avaliacao> {
    return this.prisma.$transaction(async (tx) => {
      await this.vinculos.exigirAcompanhamentoDoPersonal(tx, contaId, vinculoId, 'atendimento');
      const campos = camposRascunho(dados);
      const insercao = await tx.avaliacao.createMany({ data: { id, vinculoId, ...campos }, skipDuplicates: true });
      // Quem informa a versão de que partiu só grava se o rascunho ainda estiver nela: a comparação
      // e a gravação são a mesma instrução, então duas gravações simultâneas não passam as duas.
      const base = dados.versaoDoRascunho;
      const regravacao = insercao.count ? null : await tx.avaliacao.updateMany({
        where: { id, vinculoId, publicadaEm: null, ...(base === undefined ? {} : { versaoRascunho: base }) },
        data: { ...campos, versaoRascunho: { increment: 1 } },
      });
      const avaliacao = await obter(tx, vinculoId, id);
      if (avaliacao.publicadaEm) throw new ConflictException('A avaliação já foi publicada.');
      if (base !== undefined && regravacao?.count === 0) throw new ConflictException(MENSAGEM_RASCUNHO_MUDOU);
      return avaliacao;
    }, isolamento);
  }

  /** `versaoDoRascunho`, quando informada, só publica o rascunho que quem publica viu. */
  publicar(contaId: string, vinculoId: string, id: string, versaoDoRascunho?: number): Promise<Avaliacao> {
    return this.prisma.$transaction(async (tx) => {
      await this.vinculos.exigirAcompanhamentoDoPersonal(tx, contaId, vinculoId, 'atendimento');
      await tx.avaliacao.updateMany({
        where: { id, vinculoId, publicadaEm: null, ...(versaoDoRascunho === undefined ? {} : { versaoRascunho: versaoDoRascunho }) },
        data: { publicadaEm: new Date() },
      });
      const avaliacao = await obter(tx, vinculoId, id);
      // Continua rascunho: a versão informada não é mais a gravada.
      if (!avaliacao.publicadaEm && versaoDoRascunho !== undefined) throw new ConflictException(MENSAGEM_RASCUNHO_MUDOU);
      return avaliacao;
    }, isolamento);
  }

  async anexarFoto(contaId: string, vinculoId: string, id: string,
    arquivo?: { buffer: Buffer; mimetype?: string }, poseInformada?: unknown): Promise<Pick<FotoAvaliacao, 'id'>> {
    // Campo ausente ou vazio = sem pose; qualquer outra coisa precisa ser uma das poses conhecidas.
    const pose = poseInformada === undefined || poseInformada === '' ? undefined : poseGravada(poseInformada);
    if (poseInformada !== undefined && poseInformada !== '' && !pose) {
      throw new BadRequestException(`A pose da foto deve ser uma de: ${POSES_FOTO_AVALIACAO.join(', ')}.`);
    }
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
      const inserida = await tx.fotoAvaliacao.createMany({
        data: { ...chave, tipo, tamanho: arquivo.buffer.length, ...(pose ? { pose } : {}) },
        skipDuplicates: true,
      });
      // A mesma foto enviada de novo com outra pose só troca a marcação.
      if (inserida.count === 0 && pose) await tx.fotoAvaliacao.updateMany({ where: chave, data: { pose } });
      const foto = await tx.fotoAvaliacao.findUniqueOrThrow({
        where: { avaliacaoId_hash: chave }, select: { id: true },
      });
      // Só a primeira gravação deste conteúdo leva o binário; a repetição devolve o mesmo ID (#122).
      if (inserida.count === 1) await gravarPartesFoto(tx, foto.id, arquivo.buffer);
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
        select: { id: true, tipo: true, tamanho: true, hash: true },
      });
      const naoEncontrada = 'Foto da avaliação não encontrada.';
      if (!foto) throw new NotFoundException(naoEncontrada);
      const conteudo = await lerPartesFoto(tx, foto, naoEncontrada);
      return { tipo: foto.tipo, tamanho: foto.tamanho, conteudo };
    }, isolamento);
  }
}
