import type { ExportacaoDaContaDto } from '@academia/contracts';
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';

import { treino } from './exportacao/secao-do-treino';
import { acesso, assinaturaProfissional, cadastroProfissional, perfil } from './exportacao/secoes-da-conta';
import {
  consentimentos, conversas, convites, enviadoAosAlunos, recebidoDoPersonal, vinculos,
} from './exportacao/secoes-do-acompanhamento';

/**
 * Cópia dos dados pessoais da conta (LGPD, art. 18, II e V). Todas as seções saem do mesmo instante do banco. Arquivos não
 * são embutidos: cada um vem com tipo, tamanho e a rota que o baixa. Ver `docs/conta-exclusao-e-exportacao.md`.
 */
@Injectable()
export class ExportacaoContaService {
  constructor(private readonly prisma: PrismaService) {}

  gerar(contaId: string): Promise<ExportacaoDaContaDto> {
    return this.prisma.$transaction(async (tx) => {
      const meusVinculos = await vinculos(tx, contaId);
      return {
        formato: 'academia-dados-da-conta',
        versao: 1,
        geradoEm: new Date().toISOString(),
        secoes: {
          perfil: await perfil(tx, contaId),
          acesso: await acesso(tx, contaId),
          cadastroProfissional: await cadastroProfissional(tx, contaId),
          assinaturaProfissional: await assinaturaProfissional(tx, contaId),
          treino: await treino(tx, contaId),
          vinculos: meusVinculos,
          recebidoDoPersonal: await recebidoDoPersonal(tx, contaId),
          enviadoAosAlunos: await enviadoAosAlunos(tx, contaId, meusVinculos.filter(({ papel }) => papel === 'personal')),
          consentimentos: await consentimentos(tx, contaId),
          convites: await convites(tx, contaId),
          conversas: await conversas(tx, contaId, meusVinculos),
        },
      } satisfies ExportacaoDaContaDto;
    }, { isolationLevel: 'RepeatableRead', maxWait: 10_000, timeout: 60_000 });
  }
}
