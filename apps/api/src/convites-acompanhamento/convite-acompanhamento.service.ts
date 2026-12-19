import { createHash, randomBytes, randomUUID } from 'node:crypto';

import type {
  AceiteConviteAcompanhamento,
  ConsultaConviteAcompanhamento,
  EntregaConviteAcompanhamento,
  VinculoAceito,
} from '@academia/contracts';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import type { ConviteAcompanhamento, Prisma } from '@prisma/client';

import {
  acessoDaAssinaturaDaConta, exigirAssinaturaParaNovosVinculos, novosVinculosSuspensos,
} from '../assinatura-profissional/acesso-assinatura';
import { CadastroProfissionalService } from '../cadastro-profissional/cadastro-profissional.service';
import { PilotoProfissionalService } from '../piloto-profissional/piloto-profissional.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  concederRetorno, impressaoRetorno, resumoRetorno, sessoesAnterioresElegiveis,
} from '../vinculos-acompanhamento/retorno-sessoes';
import { bloquearParDoVinculo } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';

import { CONVITE_VALIDADE_HORAS, ConviteAcompanhamentoMailer } from './convite-acompanhamento.mailer';

interface Conta {
  id: string;
  email: string;
  emailVerifiedAt: Date | null;
}
/** Escolha de retorno enviada no aceite; ausente equivale a não compartilhar. */
export interface EscolhaRetorno {
  compartilhar: boolean;
  impressao?: string;
}
const semRetorno: EscolhaRetorno = { compartilhar: false };
interface Transicao { resultado: AceiteConviteAcompanhamento; entrouNaFila: boolean }
const limparRetornoPendente = {
  retornoCompartilharSessoes: null, retornoSessoesIds: [] as string[],
} satisfies Prisma.ConviteAcompanhamentoUncheckedUpdateInput;

const includeVinculo = { vinculo: { select: { id: true, alunoId: true, encerradoEm: true } } } as const;
type Convite = Prisma.ConviteAcompanhamentoGetPayload<{ include: typeof includeVinculo }>;
const ESPERA_POR_VAGA_MS = 7 * 24 * 60 * 60 * 1_000;
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

function situacao(convite: Convite, conta: Conta, agora: Date): AceiteConviteAcompanhamento | null {
  if (convite.personalId === conta.id) return { estado: 'invalido' };
  if (convite.email !== conta.email) return { estado: 'conta-incorreta' };
  if (convite.vinculo && convite.vinculo.alunoId !== conta.id) return { estado: 'conta-incorreta' };
  if (convite.alunoAguardandoVagaId && convite.alunoAguardandoVagaId !== conta.id) return { estado: 'conta-incorreta' };
  if (!convite.vinculo && !convite.aceiteAguardandoVagaEm && convite.expiraEm <= agora) return { estado: 'expirado' };
  if (!conta.emailVerifiedAt) return { estado: 'confirmar-email' };
  if (!convite.vinculo) return null;
  return {
    estado: convite.vinculo.encerradoEm ? 'vinculo-encerrado' : 'aceito',
    vinculoId: convite.vinculo.id,
  };
}

function situacaoEspera(aceiteEm: Date, agora: Date): AceiteConviteAcompanhamento {
  const expiraEm = new Date(aceiteEm.getTime() + ESPERA_POR_VAGA_MS);
  if (expiraEm <= agora) return { estado: 'expirado' };
  return { estado: 'aguardando-vaga', expiraEm: expiraEm.toISOString() };
}

async function emitidoAntesDoEncerramento(
  db: Pick<Prisma.TransactionClient, '$queryRaw'>, convite: ConviteAcompanhamento, alunoId: string,
): Promise<boolean> {
  const [linha] = await db.$queryRaw<{ anterior: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM vinculos_acompanhamento AS v
      JOIN convites_acompanhamento AS c ON c.id = ${convite.id}
      WHERE v.personal_id = ${convite.personalId} AND v.aluno_id = ${alunoId}
        AND v.encerrado_em >= c.criado_em
    ) AS anterior`;
  return linha.anterior;
}

async function semVagaParaNovoVinculo(tx: Prisma.TransactionClient, personalId: string, alunoId: string) {
  // Um vínculo ativo do mesmo par pode receber outro convite sem ocupar uma vaga adicional.
  const [{ lotado }] = await tx.$queryRaw<{ lotado: boolean }[]>`
    SELECT count(v.id) >= c.limite_alunos_ativos
      AND count(v.id) FILTER (WHERE v.aluno_id = ${alunoId}) = 0 AS lotado
    FROM cadastros_profissionais AS c
    LEFT JOIN vinculos_acompanhamento AS v ON v.personal_id = c.user_id AND v.encerrado_em IS NULL
    WHERE c.user_id = ${personalId}
    GROUP BY c.limite_alunos_ativos`;
  return lotado;
}

async function ativarVinculo(tx: Prisma.TransactionClient, personalId: string, alunoId: string, agora: Date) {
  // O lock do par cobre a leitura do vínculo que o índice parcial seleciona.
  const inseridos = await tx.$executeRaw`
    INSERT INTO vinculos_acompanhamento (id, personal_id, aluno_id, iniciado_em)
    VALUES (${randomUUID()}, ${personalId}, ${alunoId}, ${agora})
    ON CONFLICT (personal_id, aluno_id) WHERE encerrado_em IS NULL DO NOTHING`;
  const vinculo = await tx.vinculoAcompanhamento.findFirstOrThrow({
    where: { personalId, alunoId, encerradoEm: null },
    select: { id: true },
  });
  return { ...vinculo, novo: inseridos === 1 };
}

/** Recalcula o histórico sob os locks do aceite e confere o conjunto que o aluno viu na prévia. */
async function validarRetorno(
  tx: Prisma.TransactionClient, convite: Convite, alunoId: string, escolha: EscolhaRetorno,
): Promise<string[] | null> {
  if (!escolha.compartilhar) return [];
  const ids = (await sessoesAnterioresElegiveis(tx, convite.personalId, alunoId)).map(({ id }) => id);
  return escolha.impressao === impressaoRetorno(convite.id, alunoId, ids) ? ids : null;
}

const parAtivo = { id: true, emConsulta: { select: { vinculoId: true } } } as const;

/**
 * O par já tem vínculo, mas ele está em Modo de consulta pela redução de capacidade (#111): aceitar
 * um convite novo não reativa o vínculo, então o convite NÃO é consumido. O aluno recebe a recusa
 * neutra de sempre, que não revela a conta do personal; o convite volta a valer quando abrir vaga.
 */
function emConsultaPorReducao(vinculo: { emConsulta?: readonly unknown[] } | null): boolean {
  return Boolean(vinculo?.emConsulta?.length);
}

@Injectable()
export class ConviteAcompanhamentoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly profissionais: CadastroProfissionalService,
    private readonly piloto: PilotoProfissionalService,
    private readonly mailer: ConviteAcompanhamentoMailer,
  ) {}

  async enviar(personalId: string, email: string): Promise<EntregaConviteAcompanhamento> {
    const token = randomBytes(32).toString('hex');
    await this.prisma.$transaction(async (tx) => {
      await this.piloto.exigirAtendimento(personalId, tx);
      // Convite abre vínculo novo: exige assinatura vigente já no Prazo de tolerância.
      await exigirAssinaturaParaNovosVinculos(tx, personalId);
      await tx.$executeRaw`
        INSERT INTO convites_acompanhamento (id, personal_id, email, token_hash, criado_em, expira_em)
        SELECT ${randomUUID()}, ${personalId}, ${email}, ${hash(token)}, agora,
               agora + ${CONVITE_VALIDADE_HORAS} * interval '1 hour'
        FROM (SELECT clock_timestamp() AS agora) AS emissao`;
    }, { isolationLevel: 'ReadCommitted' });
    const enviado = await this.mailer.send(email, token);
    return { estado: enviado ? 'enviado' : 'falha-entrega' };
  }

  async consultar(conta: Conta, token: string): Promise<ConsultaConviteAcompanhamento> {
    const convite = await this.prisma.conviteAcompanhamento.findUnique({
      where: { tokenHash: hash(token) },
      include: includeVinculo,
    });
    if (!convite) return { estado: 'invalido' };
    const estado = situacao(convite, conta, new Date());
    if (estado) return estado;
    if (await emitidoAntesDoEncerramento(this.prisma, convite, conta.id)) return { estado: 'invalido' };
    if (convite.aceiteAguardandoVagaEm) return situacaoEspera(convite.aceiteAguardandoVagaEm, new Date());
    if (!(await this.piloto.podeAtender(convite.personalId))) return { estado: 'personal-indisponivel' };
    // Mesma regra do aceite: a assinatura só barra o que abriria vínculo NOVO; par já ativo segue disponível.
    if (novosVinculosSuspensos(await acessoDaAssinaturaDaConta(this.prisma, convite.personalId))
      && !(await this.parAtivo(convite.personalId, conta.id))) return { estado: 'personal-indisponivel' };
    const { pedido } = await this.profissionais.consultar(convite.personalId);
    if (pedido?.acessoProfissional !== 'ATENDIMENTO') return { estado: 'personal-indisponivel' };
    const retorno = await this.resumoDoRetorno(convite, conta.id);
    return {
      estado: 'disponivel', personal: pedido.nome, expiraEm: convite.expiraEm.toISOString(), ...(retorno ? { retorno } : {}),
    };
  }

  /** Só há prévia de retorno para o aluno confirmado quando o par não tem vínculo ativo. */
  private async resumoDoRetorno(convite: Convite, alunoId: string) {
    if (await this.parAtivo(convite.personalId, alunoId)) return undefined;
    return resumoRetorno(convite.id, alunoId, await sessoesAnterioresElegiveis(this.prisma, convite.personalId, alunoId));
  }

  private async parAtivo(personalId: string, alunoId: string): Promise<boolean> {
    return Boolean(await this.prisma.vinculoAcompanhamento.findFirst({
      where: { personalId, alunoId, encerradoEm: null }, select: { id: true },
    }));
  }

  aceitar(contaId: string, token: string, escolha: EscolhaRetorno = semRetorno): Promise<AceiteConviteAcompanhamento> {
    return this.aceitarComTransicao(contaId, token, escolha).then(({ resultado }) => resultado);
  }

  async aceitarComTransicao(contaId: string, token: string, escolha: EscolhaRetorno = semRetorno): Promise<Transicao> {
    // Keep the connection-pool lookup outside the interactive transaction.
    const preleitura = await this.prisma.conviteAcompanhamento.findUnique({
      where: { tokenHash: hash(token) }, select: { id: true, personalId: true },
    });
    if (!preleitura) return { resultado: { estado: 'invalido' }, entrouNaFila: false };
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(hashtextextended(${preleitura.personalId}, 0))) AS lock`;
      const [linha] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM convites_acompanhamento
        WHERE id = ${preleitura.id} AND personal_id = ${preleitura.personalId} FOR UPDATE`;
      if (!linha) return { resultado: { estado: 'invalido' }, entrouNaFila: false };
      const [conta] = await tx.$queryRaw<Conta[]>`
        SELECT id, email, email_verified_at AS "emailVerifiedAt" FROM users WHERE id = ${contaId} FOR SHARE`;
      if (!conta) throw new UnauthorizedException();
      const convite = await tx.conviteAcompanhamento.findUniqueOrThrow({
        where: { id: linha.id }, include: includeVinculo,
      });
      const estado = situacao(convite, conta, new Date());
      if (estado) return { resultado: estado, entrouNaFila: false };
      if (!convite.aceiteAguardandoVagaEm) {
        return this.consumir(tx, convite, conta, escolha);
      }
      if (await emitidoAntesDoEncerramento(tx, convite, conta.id)) return { resultado: { estado: 'invalido' }, entrouNaFila: false };
      await bloquearParDoVinculo(tx, { personalId: convite.personalId, alunoId: conta.id });
      if (!(await this.piloto.podeAtender(convite.personalId, tx))) {
        return { resultado: { estado: 'personal-indisponivel' }, entrouNaFila: false };
      }
      if (await emitidoAntesDoEncerramento(tx, convite, conta.id)) {
        return { resultado: { estado: 'invalido' }, entrouNaFila: false };
      }
      const [janela] = await tx.$queryRaw<{ vigente: boolean }[]>`
        SELECT aceite_aguardando_vaga_em + interval '168 hours' > clock_timestamp() AS vigente
        FROM convites_acompanhamento WHERE id = ${convite.id}`;
      if (!janela.vigente) return { resultado: { estado: 'expirado' }, entrouNaFila: false };
      const ativo = await tx.vinculoAcompanhamento.findFirst({
        where: { personalId: convite.personalId, alunoId: conta.id, encerradoEm: null }, select: parAtivo,
      });
      if (emConsultaPorReducao(ativo)) return { resultado: { estado: 'personal-indisponivel' }, entrouNaFila: false };
      if (ativo) {
        const [relogio] = await tx.$queryRaw<{ agora: Date }[]>`SELECT clock_timestamp() AS agora`;
        // Par já ativo: a escolha pendente é descartada, sem criar nem trocar concessão.
        await tx.conviteAcompanhamento.update({ where: { id: convite.id }, data: {
          aceitoEm: relogio.agora, vinculoId: ativo.id, aceiteAguardandoVagaEm: null, alunoAguardandoVagaId: null,
          ...limparRetornoPendente,
        } });
        return { resultado: { estado: 'aceito', vinculoId: ativo.id }, entrouNaFila: false };
      }
      return { resultado: situacaoEspera(convite.aceiteAguardandoVagaEm, new Date()), entrouNaFila: false };
    }, { isolationLevel: 'ReadCommitted' });
  }

  private async consumir(
    tx: Prisma.TransactionClient, convite: Convite, conta: Conta, escolha: EscolhaRetorno,
  ): Promise<Transicao> {
    if (!(await this.piloto.podeAtender(convite.personalId, tx))) return { resultado: { estado: 'personal-indisponivel' }, entrouNaFila: false };
    await bloquearParDoVinculo(tx, { personalId: convite.personalId, alunoId: conta.id });
    if (await emitidoAntesDoEncerramento(tx, convite, conta.id)) return { resultado: { estado: 'invalido' }, entrouNaFila: false };
    if (!(await this.piloto.podeAtender(convite.personalId, tx))) return { resultado: { estado: 'personal-indisponivel' }, entrouNaFila: false };
    const [relogio] = await tx.$queryRaw<{ agora: Date }[]>`SELECT clock_timestamp() AS agora`;
    const agora = relogio.agora;
    if (convite.expiraEm <= agora) return { resultado: { estado: 'expirado' }, entrouNaFila: false };
    const ativo = await tx.vinculoAcompanhamento.findFirst({
      where: { personalId: convite.personalId, alunoId: conta.id, encerradoEm: null }, select: parAtivo,
    });
    if (emConsultaPorReducao(ativo)) return { resultado: { estado: 'personal-indisponivel' }, entrouNaFila: false };
    if (ativo) {
      await tx.conviteAcompanhamento.update({ where: { id: convite.id }, data: { aceitoEm: agora, vinculoId: ativo.id } });
      return { resultado: { estado: 'aceito', vinculoId: ativo.id }, entrouNaFila: false };
    }
    // Daqui em diante o aceite abre (ou enfileira) um vínculo novo: exige assinatura vigente.
    if (novosVinculosSuspensos(await acessoDaAssinaturaDaConta(tx, convite.personalId))) {
      return { resultado: { estado: 'personal-indisponivel' }, entrouNaFila: false };
    }
    const retorno = await validarRetorno(tx, convite, conta.id, escolha);
    if (!retorno) return { resultado: { estado: 'retorno-alterado' }, entrouNaFila: false };
    const [fila] = await tx.$queryRaw<{ pendente: boolean }[]>`
      SELECT EXISTS (SELECT 1 FROM convites_acompanhamento
        WHERE personal_id = ${convite.personalId} AND aceite_aguardando_vaga_em IS NOT NULL
          AND id <> ${convite.id}) AS pendente`;
    if (fila.pendente || await semVagaParaNovoVinculo(tx, convite.personalId, conta.id)) {
      await tx.conviteAcompanhamento.update({
        where: { id: convite.id },
        data: {
          aceiteAguardandoVagaEm: agora, alunoAguardandoVagaId: conta.id,
          retornoCompartilharSessoes: escolha.compartilhar, retornoSessoesIds: retorno,
        },
      });
      return { resultado: situacaoEspera(agora, agora), entrouNaFila: true };
    }
    const vinculo = await ativarVinculo(tx, convite.personalId, conta.id, agora);
    if (vinculo.novo) {
      await concederRetorno(tx, { personalId: convite.personalId, alunoId: conta.id, vinculoId: vinculo.id }, retorno, agora);
    }
    await tx.conviteAcompanhamento.update({
      where: { id: convite.id }, data: { aceitoEm: agora, vinculoId: vinculo.id },
    });
    return { resultado: { estado: 'aceito', vinculoId: vinculo.id } satisfies VinculoAceito, entrouNaFila: false };
  }
}
