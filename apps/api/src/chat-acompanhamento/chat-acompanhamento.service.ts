import { createHash } from 'node:crypto';

import type { EnviarMensagemAcompanhamento, HistoricoConversaAcompanhamento, MensagemAcompanhamento, PaginaConversaAcompanhamento, PapelNoVinculo } from '@academia/contracts';
import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { MensagemAcompanhamento as MensagemPersistida, Prisma } from '@prisma/client';

import { acessoDaAssinaturaDaConta, acessoDaAssinaturaDoVinculo, acessoDaContaComOrigem, atendimentoSuspenso } from '../assinatura-profissional/acesso-assinatura';
import { vinculoEmConsultaPorReducao } from '../assinatura-profissional/reducao-capacidade';
import { PilotoProfissionalService } from '../piloto-profissional/piloto-profissional.service';
import { PrismaService } from '../prisma/prisma.service';
import { VinculoAcompanhamentoPolicy } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';

import {
  type AnexoValidado, type ArquivoRecebido, descricaoAnexo, metadadoAnexo, partesDoAnexo, TAMANHO_PARTE_ANEXO, validarAnexo,
} from './anexo-mensagem';

const tamanhoPagina = 50;
const textoRemovido = 'Mensagem removida';

/**
 * Recusa NEUTRA para o aluno quando a conversa está só para leitura pelo Modo de consulta do
 * personal: nem o código nem o texto revelam a situação da assinatura de outra pessoa.
 */
function conversaSomenteLeitura() {
  return new ForbiddenException({
    statusCode: 403, code: 'CONVERSA_SOMENTE_LEITURA', message: 'A conversa está disponível somente para leitura.',
  });
}

interface AnexoPersistido { tipo: string; tamanho: number }
type Persistida = MensagemPersistida & { anexo?: AnexoPersistido | null };
interface Conteudo { texto: string; anexo?: AnexoValidado }

function registro({ id, autor, texto, enviadaEm, removidaEm, anexo }: Persistida): MensagemAcompanhamento {
  const base = { id, autor, enviadaEm: enviadaEm.toISOString(), removidaEm: removidaEm?.toISOString() ?? null };
  if (removidaEm) return { ...base, texto: textoRemovido };
  // Mensagem de texto mantém a forma anterior, sem a chave `anexo`, para apps antigos.
  if (anexo) return { ...base, texto: descricaoAnexo(anexo.tipo), anexo: metadadoAnexo(anexo) };
  return { ...base, texto };
}

function conflitaCom(conteudo: Conteudo, texto: string, anexo: (AnexoPersistido & { hash: string }) | null) {
  if (!conteudo.anexo) return texto !== conteudo.texto;
  return !anexo || anexo.hash !== conteudo.anexo.hash || anexo.tipo !== conteudo.anexo.tipo;
}

@Injectable()
export class ChatAcompanhamentoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly vinculos: VinculoAcompanhamentoPolicy,
    private readonly piloto: PilotoProfissionalService,
  ) {}

  async historicos(alunoId: string): Promise<HistoricoConversaAcompanhamento[]> {
    const conversas = await this.prisma.conversaAcompanhamento.findMany({
      where: { alunoId, vinculoAtualId: null },
      orderBy: [{ iniciadoEm: 'desc' }, { vinculoId: 'asc' }],
      select: { vinculoId: true, nomePersonal: true, iniciadoEm: true },
    });
    return conversas.map((item) => ({ ...item, iniciadoEm: item.iniciadoEm.toISOString() }));
  }

  consultar(contaId: string, papel: PapelNoVinculo, vinculoId: string, anterior?: string): Promise<PaginaConversaAcompanhamento> {
    return this.prisma.$transaction(async (tx) => {
      const acesso = await this.acessoDeLeitura(tx, contaId, papel, vinculoId);
      const cursor = anterior && await tx.mensagemAcompanhamento.findFirst({
        where: { id: anterior, vinculoId }, select: { id: true },
      });
      if (anterior && !cursor) throw new NotFoundException('Página da conversa não encontrada.');
      const mensagens = await tx.mensagemAcompanhamento.findMany({
        where: { vinculoId },
        orderBy: [{ enviadaEm: 'desc' }, { id: 'desc' }],
        take: tamanhoPagina + 1,
        include: { anexo: { select: { tipo: true, tamanho: true } } },
        ...(cursor ? { cursor, skip: 1 } : {}),
      });
      const pagina = mensagens.slice(0, tamanhoPagina);
      return {
        ...acesso,
        anterior: mensagens.length > tamanhoPagina ? pagina[tamanhoPagina - 1].id : null,
        mensagens: pagina.reverse().map(registro),
      };
    }, { isolationLevel: 'ReadCommitted' });
  }

  enviar(contaId: string, papel: PapelNoVinculo, vinculoId: string, dados: EnviarMensagemAcompanhamento): Promise<MensagemAcompanhamento> {
    return this.escrever(contaId, papel, vinculoId, dados.tentativaId, { texto: dados.texto });
  }

  async enviarAnexo(
    contaId: string, papel: PapelNoVinculo, vinculoId: string, tentativaId: string, arquivo?: ArquivoRecebido,
  ): Promise<MensagemAcompanhamento> {
    const anexo = validarAnexo(arquivo);
    return await this.escrever(contaId, papel, vinculoId, tentativaId, { texto: '', anexo });
  }

  abrirAnexo(contaId: string, papel: PapelNoVinculo, vinculoId: string, mensagemId: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.exigirLeitura(tx, contaId, papel, vinculoId);
      const anexo = await tx.anexoMensagemAcompanhamento.findFirst({
        where: { mensagemId, mensagem: { vinculoId, removidaEm: null } },
        select: { id: true, tipo: true, tamanho: true, hash: true },
      });
      if (!anexo) throw new NotFoundException('Anexo não encontrado.');
      const metadado = metadadoAnexo(anexo);
      const conteudo = await this.lerPartes(tx, anexo.id, metadado.tamanho);
      // Confere a remontagem contra o hash gravado no envio: nunca serve bytes divergentes.
      if (createHash('sha256').update(conteudo).digest('hex') !== anexo.hash) throw new Error('Anexo divergente no armazenamento.');
      return { ...metadado, conteudo };
    }, { isolationLevel: 'ReadCommitted', timeout: 30_000 });
  }

  /** Lê parte a parte para cada ida ao motor carregar no máximo 1 MiB. */
  private async lerPartes(tx: Prisma.TransactionClient, anexoId: string, tamanho: number) {
    const conteudo = Buffer.allocUnsafe(tamanho);
    for (let ordem = 0; ordem * TAMANHO_PARTE_ANEXO < tamanho; ordem += 1) {
      const parte = await tx.parteAnexoMensagemAcompanhamento.findUnique({
        where: { anexoId_ordem: { anexoId, ordem } }, select: { conteudo: true },
      });
      const esperado = Math.min(TAMANHO_PARTE_ANEXO, tamanho - ordem * TAMANHO_PARTE_ANEXO);
      // Remoção concorrente já confirmada: o anexo deixou de existir para esta leitura.
      if (!parte) throw new NotFoundException('Anexo não encontrado.');
      if (parte.conteudo.length !== esperado) throw new Error('Anexo incompleto no armazenamento.');
      conteudo.set(parte.conteudo, ordem * TAMANHO_PARTE_ANEXO);
    }
    return conteudo;
  }

  private escrever(
    contaId: string, papel: PapelNoVinculo, vinculoId: string, tentativaId: string, conteudo: Conteudo,
  ): Promise<MensagemAcompanhamento> {
    return this.prisma.$transaction(async (tx) => {
      const destinatarioId = await this.destinatarioDoEnvio(tx, contaId, papel, vinculoId);
      await this.garantirConversa(tx, vinculoId);
      const tentativa = { vinculoId, autor: papel, tentativaId: tentativaId.toLowerCase() };
      // A constraint serializa envios concorrentes com a mesma tentativa.
      const inserida = await tx.mensagemAcompanhamento.createMany({ data: { ...tentativa, texto: conteudo.texto }, skipDuplicates: true });
      const mensagem = await tx.mensagemAcompanhamento.findUniqueOrThrow({
        where: { vinculoId_autor_tentativaId: tentativa },
      });
      let anexo: (AnexoPersistido & { hash: string }) | null = null;
      if (inserida.count === 1) {
        if (conteudo.anexo) {
          const { tipo, tamanho, hash, conteudo: bytes } = conteudo.anexo;
          const { id: anexoId } = await tx.anexoMensagemAcompanhamento.create({ data: { mensagemId: mensagem.id, tipo, tamanho, hash }, select: { id: true } });
          for (const [ordem, parte] of partesDoAnexo(bytes).entries()) {
            await tx.parteAnexoMensagemAcompanhamento.create({ data: { anexoId, ordem, conteudo: parte }, select: { ordem: true } });
          }
          anexo = { tipo, tamanho, hash };
        }
        // Mesmo evento genérico da #99 para texto e arquivo, só na primeira inserção.
        await tx.pushEvento.create({ data: { mensagemId: mensagem.id, destinatarioId } });
      } else if (conteudo.anexo && !mensagem.removidaEm) {
        anexo = await tx.anexoMensagemAcompanhamento.findUnique({
          where: { mensagemId: mensagem.id }, select: { tipo: true, tamanho: true, hash: true },
        });
      }
      if (mensagem.removidaEm) return registro(mensagem);
      if (conflitaCom(conteudo, mensagem.texto, anexo)) {
        throw new ConflictException({ code: 'TENTATIVA_EM_CONFLITO', message: 'Tentativa já usada com outro conteúdo.' });
      }
      return registro({ ...mensagem, anexo });
    }, { isolationLevel: 'ReadCommitted', timeout: 30_000 });
  }

  private async destinatarioDoEnvio(tx: Prisma.TransactionClient, contaId: string, papel: PapelNoVinculo, vinculoId: string) {
    if (papel === 'personal') {
      return (await this.vinculos.exigirAcompanhamentoDoPersonal(tx, contaId, vinculoId, 'atendimento')).alunoId;
    }
    if (await this.estadoComoAluno(tx, contaId, vinculoId) === 'encerrado') {
      throw new ConflictException({ code: 'VINCULO_ENCERRADO', message: 'Vínculo encerrado. O histórico está disponível para leitura.' });
    }
    const vinculo = await tx.vinculoAcompanhamento.findFirst({
      where: { id: vinculoId, alunoId: contaId, encerradoEm: null }, select: { personalId: true },
    });
    if (!vinculo) throw new NotFoundException('Conversa não encontrada.');
    // Vínculo em Modo de consulta pela redução de capacidade (#111): o aluno recebe a mesma recusa neutra.
    if (await vinculoEmConsultaPorReducao(tx, vinculoId)) throw conversaSomenteLeitura();
    // Modo de consulta pela assinatura do personal: as duas partes só leem a conversa.
    if (atendimentoSuspenso(await acessoDaAssinaturaDaConta(tx, vinculo.personalId))) throw conversaSomenteLeitura();
    return vinculo.personalId;
  }

  remover(contaId: string, papel: PapelNoVinculo, vinculoId: string, mensagemId: string): Promise<MensagemAcompanhamento> {
    return this.prisma.$transaction(async (tx) => {
      if (papel === 'personal') {
        await this.vinculos.exigirAcompanhamentoDoPersonal(tx, contaId, vinculoId, 'atendimento');
      } else {
        const estado = await this.estadoComoAluno(tx, contaId, vinculoId);
        if (estado === 'encerrado') throw new ConflictException({ code: 'VINCULO_ENCERRADO', message: 'Vínculo encerrado.' });
        if (await vinculoEmConsultaPorReducao(tx, vinculoId)) throw conversaSomenteLeitura();
        // Em Modo de consulta a conversa não muda para nenhuma das partes: remover também é escrita.
        if (atendimentoSuspenso(await acessoDaAssinaturaDoVinculo(tx, vinculoId))) throw conversaSomenteLeitura();
      }

      const [mensagem] = await tx.$queryRaw<MensagemPersistida[]>`
        SELECT id, vinculo_id AS "vinculoId", autor, tentativa_id AS "tentativaId", texto,
          enviada_em AS "enviadaEm", removida_em AS "removidaEm"
        FROM mensagens_acompanhamento
        WHERE id = ${mensagemId} AND vinculo_id = ${vinculoId} AND autor = ${papel}::"AutorMensagemAcompanhamento"
        FOR UPDATE`;
      if (!mensagem) throw new NotFoundException('Mensagem não encontrada.');

      const [janela] = await tx.$queryRaw<{ vigente: boolean }[]>`
        SELECT clock_timestamp() <= ${mensagem.enviadaEm} + interval '15 minutes' AS vigente`;
      if (!janela?.vigente) throw new ConflictException({ code: 'JANELA_REMOVER_EXPIRADA', message: 'O prazo para remover a mensagem terminou.' });

      if (!mensagem.removidaEm) {
        // O binário sai na mesma instrução: após o commit, IDs conhecidos não abrem mais o anexo.
        const [atualizada] = await tx.$queryRaw<MensagemPersistida[]>`
          WITH anexo_removido AS (
            DELETE FROM anexos_mensagem_acompanhamento WHERE mensagem_id = ${mensagemId}
          )
          UPDATE mensagens_acompanhamento
          SET texto = '', removida_em = clock_timestamp()
          WHERE id = ${mensagemId}
          RETURNING id, vinculo_id AS "vinculoId", autor, tentativa_id AS "tentativaId", texto,
            enviada_em AS "enviadaEm", removida_em AS "removidaEm"`;
        return registro(atualizada);
      }
      return registro(mensagem);
    }, { isolationLevel: 'ReadCommitted' });
  }

  private async garantirConversa(tx: Prisma.TransactionClient, vinculoId: string) {
    if (await tx.conversaAcompanhamento.findUnique({ where: { vinculoId }, select: { vinculoId: true } })) return;
    const vinculo = await tx.vinculoAcompanhamento.findUniqueOrThrow({
      where: { id: vinculoId },
      select: {
        alunoId: true, iniciadoEm: true,
        personal: { select: { name: true, cadastroProfissional: { select: { nome: true } } } },
      },
    });
    await tx.conversaAcompanhamento.createMany({
      data: {
        vinculoId, vinculoAtualId: vinculoId, alunoId: vinculo.alunoId, iniciadoEm: vinculo.iniciadoEm,
        nomePersonal: vinculo.personal.cadastroProfissional?.nome ?? vinculo.personal.name,
      },
      skipDuplicates: true,
    });
  }

  private async acessoDeLeitura(tx: Prisma.TransactionClient, contaId: string, papel: PapelNoVinculo, vinculoId: string) {
    const estado = await this.exigirLeitura(tx, contaId, papel, vinculoId);
    // Vínculo em Modo de consulta pela redução de capacidade (#111): as duas partes só leem. O personal
    // sabe o porquê (`vinculoEmConsulta`); o aluno recebe o motivo neutro, que não revela a conta do personal.
    if (estado === 'ativo' && await vinculoEmConsultaPorReducao(tx, vinculoId)) {
      return papel === 'personal'
        ? { estado, podeEnviar: false, vinculoEmConsulta: true as const }
        : { estado, podeEnviar: false, motivoSomenteLeitura: 'CONVERSA_SOMENTE_LEITURA' as const };
    }
    if (papel === 'personal') {
      if (await this.piloto.podeAtender(contaId, tx)) return { estado, podeEnviar: true };
      // O motivo só aparece quando a suspensão é da assinatura; habilitação ausente segue sem ele.
      const { acesso, transicaoPiloto } = await acessoDaContaComOrigem(tx, contaId);
      if (!atendimentoSuspenso(acesso)) return { estado, podeEnviar: false };
      // O participante do piloto nunca assinou: o motivo dele é a transição, não uma assinatura vencida.
      return { estado, podeEnviar: false, motivoSomenteLeitura: transicaoPiloto ? 'TRANSICAO_PILOTO_EM_CONSULTA' as const : 'ASSINATURA_EM_CONSULTA' as const };
    }
    // O aluno só fica sabendo que a conversa está para leitura, não o porquê.
    if (estado === 'ativo' && atendimentoSuspenso(await acessoDaAssinaturaDoVinculo(tx, vinculoId))) {
      return { estado, podeEnviar: false, motivoSomenteLeitura: 'CONVERSA_SOMENTE_LEITURA' as const };
    }
    return { estado, podeEnviar: estado === 'ativo' };
  }

  /** Mesma autorização para ler a conversa e abrir anexos: personal só com consulta vigente. */
  private async exigirLeitura(
    tx: Prisma.TransactionClient, contaId: string, papel: PapelNoVinculo, vinculoId: string,
  ): Promise<PaginaConversaAcompanhamento['estado']> {
    if (papel === 'personal') {
      await this.vinculos.exigirAcompanhamentoDoPersonal(tx, contaId, vinculoId, 'consulta');
      return 'ativo';
    }
    return this.estadoComoAluno(tx, contaId, vinculoId);
  }

  private async estadoComoAluno(
    tx: Prisma.TransactionClient, alunoId: string, vinculoId: string,
  ): Promise<PaginaConversaAcompanhamento['estado']> {
    // O lock conflita com o encerramento e permanece até concluir o envio ou a leitura.
    const [vinculo] = await tx.$queryRaw<{ encerradoEm: Date | null }[]>`
      SELECT encerrado_em AS "encerradoEm" FROM vinculos_acompanhamento
      WHERE id = ${vinculoId} AND aluno_id = ${alunoId} FOR SHARE`;
    if (vinculo) return vinculo.encerradoEm ? 'encerrado' : 'ativo';
    const historico = await tx.conversaAcompanhamento.findFirst({
      where: { vinculoId, alunoId, vinculoAtualId: null }, select: { vinculoId: true },
    });
    if (!historico) throw new NotFoundException('Conversa não encontrada.');
    return 'encerrado';
  }
}
