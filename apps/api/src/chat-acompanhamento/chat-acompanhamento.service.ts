import type { EnviarMensagemAcompanhamento, HistoricoConversaAcompanhamento, MensagemAcompanhamento, PaginaConversaAcompanhamento, PapelNoVinculo } from '@academia/contracts';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { MensagemAcompanhamento as MensagemPersistida, Prisma } from '@prisma/client';

import { PilotoProfissionalService } from '../piloto-profissional/piloto-profissional.service';
import { PrismaService } from '../prisma/prisma.service';
import { VinculoAcompanhamentoPolicy } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';

const tamanhoPagina = 50;
const textoRemovido = 'Mensagem removida';

function registro({ id, autor, texto, enviadaEm, removidaEm }: MensagemPersistida): MensagemAcompanhamento {
  return { id, autor, texto: removidaEm ? textoRemovido : texto, enviadaEm: enviadaEm.toISOString(), removidaEm: removidaEm?.toISOString() ?? null };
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
    return this.prisma.$transaction(async (tx) => {
      let destinatarioId: string;
      if (papel === 'personal') {
        destinatarioId = (await this.vinculos.exigirAcompanhamentoDoPersonal(tx, contaId, vinculoId, 'atendimento')).alunoId;
      } else {
        if (await this.estadoComoAluno(tx, contaId, vinculoId) === 'encerrado') {
          throw new ConflictException({ code: 'VINCULO_ENCERRADO', message: 'Vínculo encerrado. O histórico está disponível para leitura.' });
        }
        const vinculo = await tx.vinculoAcompanhamento.findFirst({
          where: { id: vinculoId, alunoId: contaId, encerradoEm: null }, select: { personalId: true },
        });
        if (!vinculo) throw new NotFoundException('Conversa não encontrada.');
        destinatarioId = vinculo.personalId;
      }

      await this.garantirConversa(tx, vinculoId);
      const tentativa = { vinculoId, autor: papel, tentativaId: dados.tentativaId.toLowerCase() };
      // A constraint serializa envios concorrentes com a mesma tentativa.
      const inserida = await tx.mensagemAcompanhamento.createMany({ data: { ...tentativa, texto: dados.texto }, skipDuplicates: true });
      const mensagem = await tx.mensagemAcompanhamento.findUniqueOrThrow({
        where: { vinculoId_autor_tentativaId: tentativa },
      });
      if (inserida.count === 1) {
        await tx.pushEvento.create({ data: { mensagemId: mensagem.id, destinatarioId } });
      }
      if (mensagem.removidaEm) return registro(mensagem);
      if (mensagem.texto !== dados.texto) throw new ConflictException('Tentativa já usada com outro texto.');
      return registro(mensagem);
    }, { isolationLevel: 'ReadCommitted' });
  }

  remover(contaId: string, papel: PapelNoVinculo, vinculoId: string, mensagemId: string): Promise<MensagemAcompanhamento> {
    return this.prisma.$transaction(async (tx) => {
      if (papel === 'personal') {
        await this.vinculos.exigirAcompanhamentoDoPersonal(tx, contaId, vinculoId, 'atendimento');
      } else {
        const estado = await this.estadoComoAluno(tx, contaId, vinculoId);
        if (estado === 'encerrado') throw new ConflictException({ code: 'VINCULO_ENCERRADO', message: 'Vínculo encerrado.' });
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
        const [atualizada] = await tx.$queryRaw<MensagemPersistida[]>`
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
    if (papel === 'personal') {
      await this.vinculos.exigirAcompanhamentoDoPersonal(tx, contaId, vinculoId, 'consulta');
      return { estado: 'ativo', podeEnviar: await this.piloto.podeAtender(contaId, tx) } as const;
    }
    const estado = await this.estadoComoAluno(tx, contaId, vinculoId);
    return { estado, podeEnviar: estado === 'ativo' };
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
