import { Injectable } from '@nestjs/common';

import { podeConsultarPiloto, selecionarAprovacao } from '../piloto-profissional/acesso-ao-piloto';
import { PrismaService } from '../prisma/prisma.service';

export const PAPEIS = ['usuario', 'administrador'] as const;
export type Papel = (typeof PAPEIS)[number];

/** Ids separados por vírgula numa variável de ambiente (forma antiga de autorizar a equipe). */
export function estaNaLista(lista: string | undefined, userId: string): boolean {
  return (lista ?? '').split(',').map((id) => id.trim()).includes(userId);
}

/**
 * Quem é administrador. O papel fica na conta, no banco; as listas em variável
 * de ambiente continuam valendo e servem para criar o primeiro administrador.
 */
@Injectable()
export class PapeisService {
  constructor(private readonly prisma: PrismaService) {}

  async papelDe(userId: string): Promise<Papel> {
    const conta = await this.prisma.user.findUnique({ where: { id: userId }, select: { papel: true } });
    return conta?.papel === 'administrador' ? 'administrador' : 'usuario';
  }

  async ehAdministrador(userId: string): Promise<boolean> {
    return (await this.papelDe(userId)) === 'administrador';
  }

  /** A conta de quem está autenticado, com o que ela pode fazer no painel. */
  async contaAtual(userId: string) {
    const conta = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true, email: true, name: true, papel: true,
        cadastroProfissional: { select: selecionarAprovacao },
        liberacoesPilotoProfissional: { where: { revogadoEm: null }, select: { id: true }, take: 1 },
      },
    });
    if (!conta) return null;
    const administrador = conta.papel === 'administrador';
    // Mesma resposta de `acessoLiberado` do piloto profissional: liberação ativa e cadastro aprovado.
    const acompanharAlunos = Boolean(conta.liberacoesPilotoProfissional?.length) && podeConsultarPiloto(conta.cadastroProfissional);
    return {
      id: conta.id,
      email: conta.email,
      name: conta.name,
      papel: (administrador ? 'administrador' : 'usuario') as Papel,
      permissoes: {
        revisarCadastros: administrador || estaNaLista(process.env.CADASTRO_PROFISSIONAL_REVISORES, conta.id),
        administrarPiloto: administrador || estaNaLista(process.env.PILOTO_PROFISSIONAL_EQUIPE, conta.id),
        // Só aparece para quem pode: as demais contas recebem a resposta de sempre.
        ...(acompanharAlunos && { acompanharAlunos: true as const }),
      },
    };
  }
}
