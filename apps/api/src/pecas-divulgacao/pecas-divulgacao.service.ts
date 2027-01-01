import { randomUUID } from 'node:crypto';

import type { PecaDivulgacao } from '@academia/contracts';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { type CanalPecaDivulgacao, type PecaDivulgacao as PecaDb, Prisma } from '@prisma/client';

import { exigirAcompanhamentoAtivoParaAluno } from '../assinatura-profissional/acompanhamento-somente-leitura';
import { PrismaService } from '../prisma/prisma.service';
import { VinculoAcompanhamentoPolicy } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';

import type { CanaisPecaDivulgacaoDto, CriarPecaDivulgacaoDto } from './pecas-divulgacao.dto';

type Snapshot = PecaDivulgacao['snapshot'];
const SVG_ALTURA_MAXIMA = 150;
const SVG_LARGURA_MAXIMA = 1200;
const detalhesPeca = { canais: { orderBy: { propostoEm: 'asc' as const } } };
// Só a lista do personal lê o estado do vínculo: a marca de Modo de consulta (#111) nunca chega ao aluno.
const detalhesPecaDoPersonal = { ...detalhesPeca, vinculo: { select: { encerradoEm: true, emConsulta: { select: { vinculoId: true } } } } };
interface VinculoDaPeca { encerradoEm: Date | null; emConsulta: unknown[] }
// Identidade do aviso compartilhada com avisos_conta (#107): destinatário + evento + ID da peça, no máximo uma vez.
export const EVENTO_PECA_REVOGADA = 'peca-divulgacao-revogada';

// Mesmo limite das colunas VARCHAR(80): conferido DEPOIS do NFKC, que pode expandir o texto.
export const LIMITE_ROTULO = 80;
const MENSAGEM_CANAL = 'Use rótulos de canal sem dados pessoais ou identificadores, com até 80 caracteres.';
const MENSAGEM_TITULO = 'Use um título de divulgação sem dados pessoais ou identificadores, com até 80 caracteres.';

function normalizarRotulo(valor: string, mensagem = MENSAGEM_CANAL): { nome: string; chave: string } {
  const nome = valor.normalize('NFKC').trim().replace(/\s+/g, ' ');
  const chave = nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR');
  const identificavel = /@|[0-9a-f]{8}-[0-9a-f-]{27,}/i.test(nome) || /\b\d{9,}\b/.test(nome);
  if (!nome || identificavel || nome.length > LIMITE_ROTULO || chave.length > LIMITE_ROTULO) throw new BadRequestException(mensagem);
  return { nome, chave };
}

function mesmoNome(a: string, b: string) {
  const comparavel = (texto: string) => texto.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR');
  return comparavel(a) === comparavel(b);
}

function validarCanais(valores: string[]) {
  const canais = valores.map((valor) => normalizarRotulo(valor));
  if (new Set(canais.map(({ chave }) => chave)).size !== canais.length) {
    throw new BadRequestException('Os canais precisam ter rótulos distintos.');
  }
  return canais;
}

function serializar(peca: PecaDb & { canais: CanalPecaDivulgacao[] }, vinculo?: VinculoDaPeca): PecaDivulgacao {
  const emConsulta = vinculo?.encerradoEm === null && vinculo.emConsulta.length > 0;
  return {
    id: peca.id,
    canais: peca.canais.map(({ nome, aceitoEm }) => ({ nome, estado: aceitoEm ? 'aceito' : 'pendente', aceitoEm: aceitoEm?.toISOString() ?? null })),
    snapshot: peca.snapshot as unknown as Snapshot,
    criadaEm: peca.criadaEm.toISOString(),
    revogadaEm: peca.revogadaEm?.toISOString() ?? null,
    ...(emConsulta ? { emConsulta: true as const } : {}),
  };
}

function svg(snapshot: Snapshot) {
  const escape = (texto: string) => texto.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char]!);
  const total = snapshot.cargas.length;
  const maior = Math.max(0, ...snapshot.cargas.map(({ cargaMaximaKg }) => cargaMaximaKg));
  // Largura limitada: com muitas sessões as barras afinam e só a primeira e a última levam rótulo.
  const largura = Math.min(SVG_LARGURA_MAXIMA, Math.max(420, 100 + total * 76));
  const passo = (largura - 100) / Math.max(1, total);
  const rotular = (i: number) => passo >= 56 || i === 0 || i === total - 1;
  const cargas = snapshot.cargas.map(({ data, cargaMaximaKg }, i) => {
    const barra = Math.max(4, passo * 0.55);
    const x = 64 + i * passo;
    const altura = maior > 0 ? Math.round((cargaMaximaKg / maior) * SVG_ALTURA_MAXIMA) : 0;
    const y = 244 - altura;
    const rotulos = rotular(i)
      ? `<text x="${x + barra / 2}" y="${y - 10}" text-anchor="middle" font-size="12">${escape(String(cargaMaximaKg))} kg</text><text x="${x + barra / 2}" y="270" text-anchor="middle" font-size="10">${escape(data)}</text>`
      : '';
    return `<rect x="${x}" y="${y}" width="${barra}" height="${altura}" rx="3" fill="#2563EB"/>${rotulos}`;
  }).join('');
  return `<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" width="${largura}" height="320" viewBox="0 0 ${largura} 320"><rect width="100%" height="100%" fill="#FFFFFF"/><text x="32" y="40" font-family="Arial,sans-serif" font-size="20" font-weight="700" fill="#111827">${escape(snapshot.exercicio)}</text><text x="32" y="67" font-family="Arial,sans-serif" font-size="13" fill="#374151">${escape(snapshot.inicio)} — ${escape(snapshot.fim)}</text><path d="M48 244 H${largura - 24}" stroke="#9CA3AF"/>${cargas}</svg>`;
}

@Injectable()
export class PecasDivulgacaoService {
  constructor(private readonly prisma: PrismaService, private readonly vinculos: VinculoAcompanhamentoPolicy) {}

  async criar(personalId: string, entrada: CriarPecaDivulgacaoDto): Promise<PecaDivulgacao> {
    const canais = validarCanais(entrada.canais);
    const inicio = new Date(`${entrada.inicio}T00:00:00.000Z`);
    const fim = new Date(`${entrada.fim}T00:00:00.000Z`);
    if (!Number.isFinite(inicio.getTime()) || !Number.isFinite(fim.getTime()) || fim < inicio || fim.getTime() - inicio.getTime() > 366 * 86400000) {
      throw new BadRequestException('Informe um período válido de até 367 dias.');
    }
    return this.prisma.$transaction(async (tx) => {
      const par = await this.vinculos.exigirAcompanhamentoDoPersonal(tx, personalId, entrada.vinculoId, 'atendimento');
      const sessoes = await tx.sessaoPrescrita.findMany({
        where: {
          concluidaEm: { gte: inicio, lt: new Date(fim.getTime() + 86400000) },
          ficha: { prescricao: { vinculoId: entrada.vinculoId }, exercicios: { some: { exercicioId: entrada.exercicioId } } },
        },
        orderBy: [{ concluidaEm: 'asc' }, { id: 'asc' }],
        select: {
          concluidaEm: true,
          ficha: { select: { exercicios: { where: { exercicioId: entrada.exercicioId }, select: { nome: true, proprio: true } } } },
          registros: { where: { exercicioId: entrada.exercicioId, cargaKg: { not: null } }, select: { cargaKg: true } },
        },
      });
      const exercicio = sessoes.flatMap(({ ficha }) => ficha.exercicios)[0];
      if (!exercicio || !sessoes.length) throw new BadRequestException('Não há evolução de carga nesse período.');
      const rotulo = exercicio.proprio ? await this.tituloSeguro(tx, [personalId, par.alunoId], entrada.tituloDivulgacao) : exercicio.nome;
      const cargas = sessoes.flatMap(({ concluidaEm, registros }) => {
        if (!concluidaEm) return [];
        const valores = registros.flatMap(({ cargaKg }) => cargaKg !== null && Number.isFinite(cargaKg) && cargaKg >= 0 ? [cargaKg] : []);
        return valores.length ? [{ data: concluidaEm.toISOString().slice(0, 10), cargaMaximaKg: Math.max(...valores) }] : [];
      });
      if (!cargas.length) throw new BadRequestException('Não há cargas válidas nesse período.');
      const snapshot: Snapshot = { exercicio: rotulo, inicio: entrada.inicio, fim: entrada.fim, cargas };
      const peca = await tx.pecaDivulgacao.create({
        data: {
          id: randomUUID(), vinculoId: entrada.vinculoId, personalId, alunoId: par.alunoId, snapshot: snapshot as Prisma.InputJsonValue,
          canais: { create: canais.map(({ nome, chave }) => ({ id: randomUUID(), nome, chave })) },
        }, include: detalhesPeca,
      });
      return serializar(peca);
    }, { isolationLevel: 'ReadCommitted' });
  }

  // Exercício próprio pode carregar nome de pessoa: exige título explícito e o confronta com o vínculo.
  private async tituloSeguro(tx: Prisma.TransactionClient, contas: string[], titulo: string | undefined) {
    if (!titulo) throw new BadRequestException('Informe um título seguro de divulgação para o exercício personalizado.');
    const { nome } = normalizarRotulo(titulo, MENSAGEM_TITULO);
    const pessoas = await tx.user.findMany({ where: { id: { in: contas } }, select: { name: true } });
    if (pessoas.some(({ name }) => name && mesmoNome(nome, name))) {
      throw new BadRequestException('O título da peça não pode identificar uma das pessoas do vínculo.');
    }
    return nome;
  }

  async listar(contaId: string, papel: 'aluno' | 'personal'): Promise<PecaDivulgacao[]> {
    const pecas = await this.prisma.pecaDivulgacao.findMany({
      where: papel === 'aluno' ? { alunoId: contaId } : { personalId: contaId },
      orderBy: { criadaEm: 'desc' }, include: papel === 'aluno' ? detalhesPeca : detalhesPecaDoPersonal,
    });
    return pecas.map((peca: (typeof pecas)[number] & { vinculo?: VinculoDaPeca }) => serializar(peca, papel === 'personal' ? peca.vinculo : undefined));
  }

  async proporCanais(personalId: string, pecaId: string, entrada: CanaisPecaDivulgacaoDto): Promise<PecaDivulgacao> {
    const canais = validarCanais(entrada.canais);
    return this.prisma.$transaction(async (tx) => {
      const [vinculo] = await tx.$queryRaw<{ vinculoId: string }[]>`
        SELECT vinculo_id AS "vinculoId" FROM pecas_divulgacao
        WHERE id = ${pecaId} AND personal_id = ${personalId} AND revogada_em IS NULL`;
      if (!vinculo) throw new NotFoundException('Peça não encontrada.');
      await this.vinculos.exigirAcompanhamentoDoPersonal(tx, personalId, vinculo.vinculoId, 'atendimento');
      const [travada] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM pecas_divulgacao WHERE id = ${pecaId} AND revogada_em IS NULL FOR UPDATE`;
      if (!travada) throw new NotFoundException('Peça não encontrada.');
      for (const canal of canais) {
        await tx.canalPecaDivulgacao.upsert({
          where: { pecaId_chave: { pecaId, chave: canal.chave } },
          create: { id: randomUUID(), pecaId, ...canal }, update: {},
        });
      }
      return serializar(await tx.pecaDivulgacao.findUniqueOrThrow({ where: { id: pecaId }, include: detalhesPeca }));
    }, { isolationLevel: 'ReadCommitted' });
  }

  async aprovar(alunoId: string, pecaId: string, entrada: CanaisPecaDivulgacaoDto): Promise<PecaDivulgacao> {
    const selecionados = validarCanais(entrada.canais);
    return this.prisma.$transaction(async (tx) => {
      const [pecaRef] = await tx.$queryRaw<{ id: string; personalId: string; vinculoId: string }[]>`
        SELECT id, personal_id AS "personalId", vinculo_id AS "vinculoId" FROM pecas_divulgacao WHERE id = ${pecaId} AND aluno_id = ${alunoId} AND revogada_em IS NULL`;
      if (!pecaRef) throw new NotFoundException('Peça não encontrada.');
      const [vinculo] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM vinculos_acompanhamento WHERE id = ${pecaRef.vinculoId} AND personal_id = ${pecaRef.personalId} AND aluno_id = ${alunoId} AND encerrado_em IS NULL FOR SHARE`;
      if (!vinculo) throw new NotFoundException('Peça não encontrada.');
      const [travada] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM pecas_divulgacao WHERE id = ${pecaId} AND revogada_em IS NULL FOR UPDATE`;
      if (!travada) throw new NotFoundException('Peça não encontrada.');
      // Aceite novo é conteúdo novo para o personal: recusado no Modo de consulta (#150). Revogar segue aberto.
      await exigirAcompanhamentoAtivoParaAluno(tx, pecaRef.vinculoId);
      const pendentes = await tx.canalPecaDivulgacao.findMany({ where: { pecaId }, select: { id: true, chave: true, aceitoEm: true } });
      const porChave = new Map(pendentes.map((canal) => [canal.chave, canal]));
      const ids = selecionados.map(({ chave }) => porChave.get(chave));
      if (ids.some((canal) => !canal)) throw new NotFoundException('Um ou mais canais não pertencem a esta peça.');
      const agora = new Date();
      for (const canal of ids) {
        if (canal!.aceitoEm === null) await tx.canalPecaDivulgacao.update({ where: { id: canal!.id }, data: { aceitoEm: agora, aceitoPorId: alunoId } });
      }
      return serializar(await tx.pecaDivulgacao.findUniqueOrThrow({ where: { id: pecaId }, include: detalhesPeca }));
    }, { isolationLevel: 'ReadCommitted' });
  }

  // Só o aluno titular revoga, com ou sem vínculo ativo. A primeira chamada fixa autoria e instante; replays devolvem o mesmo estado.
  async revogar(alunoId: string, pecaId: string): Promise<PecaDivulgacao> {
    return this.prisma.$transaction(async (tx) => {
      const [ref] = await tx.$queryRaw<{ vinculoId: string; personalId: string }[]>`
        SELECT vinculo_id AS "vinculoId", personal_id AS "personalId" FROM pecas_divulgacao WHERE id = ${pecaId} AND aluno_id = ${alunoId}`;
      if (!ref) throw new NotFoundException('Peça não encontrada.');
      // Mesma ordem de locks do aceite (vínculo FOR SHARE, depois peça FOR UPDATE), sem exigir vínculo ativo.
      await tx.$queryRaw`SELECT id FROM vinculos_acompanhamento WHERE id = ${ref.vinculoId} FOR SHARE`;
      const [travada] = await tx.$queryRaw<{ revogadaEm: Date | null }[]>`
        SELECT revogada_em AS "revogadaEm" FROM pecas_divulgacao WHERE id = ${pecaId} AND aluno_id = ${alunoId} FOR UPDATE`;
      if (!travada) throw new NotFoundException('Peça não encontrada.');
      if (!travada.revogadaEm) {
        await tx.$executeRaw`
          UPDATE pecas_divulgacao SET revogada_em = clock_timestamp(), revogada_por_id = ${alunoId}
          WHERE id = ${pecaId} AND revogada_em IS NULL`;
        await tx.$executeRaw`
          INSERT INTO avisos_conta (id, destinatario_id, evento, evento_id)
          VALUES (${randomUUID()}, ${ref.personalId}, ${EVENTO_PECA_REVOGADA}, ${pecaId})
          ON CONFLICT (destinatario_id, evento, evento_id) DO NOTHING`;
      }
      return serializar(await tx.pecaDivulgacao.findUniqueOrThrow({ where: { id: pecaId }, include: detalhesPeca }));
    }, { isolationLevel: 'ReadCommitted' });
  }

  async autorizarDownload(personalId: string, pecaId: string, canal: string | undefined) {
    if (typeof canal !== 'string') throw new BadRequestException('Informe o canal autorizado.');
    const { chave } = normalizarRotulo(canal);
    return this.prisma.$transaction(async (tx) => {
      const [titularidade] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM pecas_divulgacao WHERE id = ${pecaId} AND personal_id = ${personalId} AND revogada_em IS NULL FOR SHARE`;
      if (!titularidade) throw new NotFoundException('Peça ou autorização não encontrada.');
      const peca = await tx.pecaDivulgacao.findFirst({
        where: { id: pecaId, personalId, revogadaEm: null, canais: { some: { chave, aceitoEm: { not: null } } } },
        select: { snapshot: true },
      });
      if (!peca) throw new NotFoundException('Peça ou autorização não encontrada.');
      return peca.snapshot as unknown as Snapshot;
    }, { isolationLevel: 'ReadCommitted' });
  }

  async baixar(personalId: string, pecaId: string, canal: string | undefined) {
    const snapshot = await this.autorizarDownload(personalId, pecaId, canal);
    return Buffer.from(svg(snapshot), 'utf8');
  }
}
