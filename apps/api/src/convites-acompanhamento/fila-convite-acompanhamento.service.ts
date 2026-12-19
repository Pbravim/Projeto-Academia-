import { createHash, randomUUID } from 'node:crypto';

import type { AvisoContaAcompanhamento, EventoAvisoConta } from '@academia/contracts';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { acessoDaAssinaturaDaConta, novosVinculosSuspensos } from '../assinatura-profissional/acesso-assinatura';
import { reativarVinculosEmConsulta } from '../assinatura-profissional/reducao-capacidade';
import { PilotoProfissionalService } from '../piloto-profissional/piloto-profissional.service';
import { PrismaService } from '../prisma/prisma.service';
import { concederRetorno } from '../vinculos-acompanhamento/retorno-sessoes';
import { bloquearParDoVinculo } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';

const janelaEsperaMs = 7 * 24 * 60 * 60 * 1_000;
const limitePorPassagem = 100;
export const EVENTOS_AVISO_CONTA: EventoAvisoConta[] = ['vinculo-promovido', 'peca-divulgacao-revogada'];
// Toda saída da espera descarta a escolha de retorno; só `promover` a transforma em concessão.
const encerrarEspera = {
  aceiteAguardandoVagaEm: null, alunoAguardandoVagaId: null, retornoCompartilharSessoes: null, retornoSessoesIds: [] as string[],
} satisfies Prisma.ConviteAcompanhamentoUncheckedUpdateInput;
export const RELOGIO_FILA_CONVITES = Symbol('RELOGIO_FILA_CONVITES');

export interface RelogioFilaConvites {
  agora(tx: Prisma.TransactionClient): Promise<Date>;
}

type ResultadoCandidato = 'processado' | 'promovido' | 'concorrido' | 'sem-vaga' | 'vazia' | 'indisponivel';

@Injectable()
export class RelogioPostgresFilaConvites implements RelogioFilaConvites {
  async agora(tx: Prisma.TransactionClient): Promise<Date> {
    const [relogio] = await tx.$queryRaw<{ agora: Date }[]>`SELECT clock_timestamp() AS agora`;
    return relogio.agora;
  }
}

@Injectable()
export class FilaConviteAcompanhamentoService {
  private readonly logger = new Logger(FilaConviteAcompanhamentoService.name);
  private cursorPersonalId = '';
  constructor(
    private readonly prisma: PrismaService,
    private readonly piloto: PilotoProfissionalService,
    @Inject(RELOGIO_FILA_CONVITES) private readonly relogio: RelogioFilaConvites,
  ) {}

  async reconciliar(personalId: string): Promise<void> {
    // Vínculos em consulta por redução de capacidade têm prioridade sobre os aceites em espera (#111).
    await reativarVinculosEmConsulta(this.prisma, personalId);
    await this.expirarEsperas(personalId);
    for (let passo = 0; passo < limitePorPassagem; passo++) {
      // Each slot is decided under the capacity lock and the head is re-read from the whole queue every time,
      // so a slot opening after an earlier commit can never be taken by a later wait in the same pass.
      const resultado = await this.preencherVaga(personalId);
      if (resultado !== 'promovido' && resultado !== 'processado') break;
    }
    await this.reconciliarAssociacoesAtivas(personalId);
  }

  private async reconciliarAssociacoesAtivas(personalId: string): Promise<void> {
    // Only waits that can be attached right now: neither capacity nor earlier candidates hold them back.
    const candidatos = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT c.id
      FROM convites_acompanhamento c
      JOIN users u ON u.id = c.aluno_aguardando_vaga_id
      JOIN vinculos_acompanhamento v
        ON v.personal_id = c.personal_id AND v.aluno_id = c.aluno_aguardando_vaga_id
       AND v.encerrado_em IS NULL
      WHERE c.personal_id = ${personalId} AND c.aceite_aguardando_vaga_em IS NOT NULL AND c.vinculo_id IS NULL
        AND u.email = c.email AND u.email_verified_at IS NOT NULL
        AND c.aceite_aguardando_vaga_em + interval '168 hours' > clock_timestamp()
      ORDER BY c.aceite_aguardando_vaga_em, c.id
      LIMIT ${limitePorPassagem}`;
    for (const candidato of candidatos) {
      const resultado = await this.processarUm(personalId, candidato.id);
      if (resultado === 'concorrido' || resultado === 'indisponivel') return;
    }
  }

  private async expirarEsperas(personalId?: string): Promise<void> {
    await this.prisma.$executeRaw`
      UPDATE convites_acompanhamento
      SET aceite_aguardando_vaga_em = NULL, aluno_aguardando_vaga_id = NULL,
          retorno_compartilhar_sessoes = NULL, retorno_sessoes_ids = ARRAY[]::text[]
      WHERE id IN (
        SELECT id FROM convites_acompanhamento
        WHERE aceite_aguardando_vaga_em IS NOT NULL
          AND aceite_aguardando_vaga_em + interval '168 hours' <= clock_timestamp()
          AND (${personalId ?? null}::text IS NULL OR personal_id = ${personalId ?? null})
        ORDER BY aceite_aguardando_vaga_em, id LIMIT 250
      )`;
  }

  async reconciliarPeloToken(token: string): Promise<void> {
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const convite = await this.prisma.conviteAcompanhamento.findUnique({
      where: { tokenHash }, select: { personalId: true },
    });
    if (convite) await this.reconciliar(convite.personalId);
  }

  async reconciliarPendente(): Promise<void> {
    await this.expirarEsperas();
    const pendentes = await this.prisma.$queryRaw<{ personalId: string }[]>`
      SELECT DISTINCT c.personal_id AS "personalId"
      FROM convites_acompanhamento c
      JOIN cadastros_profissionais p ON p.user_id = c.personal_id
      WHERE c.aceite_aguardando_vaga_em IS NOT NULL
        AND (
          p.limite_alunos_ativos > (
            SELECT count(*) FROM vinculos_acompanhamento v
            WHERE v.personal_id = c.personal_id AND v.encerrado_em IS NULL
          ) OR EXISTS (
            SELECT 1 FROM vinculos_acompanhamento ativo
            WHERE ativo.personal_id = c.personal_id
              AND ativo.aluno_id = c.aluno_aguardando_vaga_id
              AND ativo.encerrado_em IS NULL
          )
        )
        AND c.personal_id > ${this.cursorPersonalId}
      ORDER BY c.personal_id
      LIMIT 100`;
    if (!pendentes.length) { this.cursorPersonalId = ''; return; }
    for (const { personalId } of pendentes) {
      this.cursorPersonalId = personalId;
      try { await this.reconciliar(personalId); }
      catch (erro) { this.logger.error(`Falha ao reconciliar a fila do personal ${personalId}; a próxima varredura retomará.`, erro); }
    }
  }

  async avisos(destinatarioId: string): Promise<AvisoContaAcompanhamento[]> {
    const registros = await this.prisma.avisoConta.findMany({
      where: { destinatarioId, evento: { in: EVENTOS_AVISO_CONTA } },
      orderBy: [{ criadoEm: 'desc' }, { id: 'asc' }],
      take: 50,
      select: { id: true, evento: true, eventoId: true, criadoEm: true },
    });
    return registros.map((aviso) => ({ ...aviso, evento: aviso.evento as EventoAvisoConta, criadoEm: aviso.criadoEm.toISOString() }));
  }

  /** Associates one wait to the pair's active link; never creates a link nor consumes a slot. */
  private processarUm(personalId: string, conviteId: string): Promise<ResultadoCandidato> {
    return this.prisma.$transaction(async (tx) => {
      if (!(await this.travarCapacidade(tx, personalId))) return 'concorrido';
      return this.avaliar(tx, personalId, conviteId, false);
    }, { isolationLevel: 'ReadCommitted' });
  }

  /** Fills at most one slot with the first eligible wait, chosen after the capacity lock is held. */
  private preencherVaga(personalId: string): Promise<ResultadoCandidato> {
    return this.prisma.$transaction(async (tx) => {
      if (!(await this.travarCapacidade(tx, personalId))) return 'concorrido';
      if (!(await this.temVaga(tx, personalId))) return 'sem-vaga';
      // Waits that cannot be confirmed right now stay queued but do not hold back the next one;
      // waits issued before the pair's last closure are kept here so that `avaliar` discards them.
      const [cabeca] = await tx.$queryRaw<{ id: string }[]>`
        SELECT c.id
        FROM convites_acompanhamento c
        JOIN users u ON u.id = c.aluno_aguardando_vaga_id
        WHERE c.personal_id = ${personalId} AND c.aceite_aguardando_vaga_em IS NOT NULL AND c.vinculo_id IS NULL
          AND u.email = c.email AND u.email_verified_at IS NOT NULL
          AND c.aceite_aguardando_vaga_em + interval '168 hours' > clock_timestamp()
          AND NOT EXISTS (
            SELECT 1 FROM vinculos_acompanhamento v
            WHERE v.personal_id = c.personal_id AND v.aluno_id = u.id AND v.encerrado_em IS NULL
          )
        ORDER BY c.aceite_aguardando_vaga_em, c.id
        LIMIT 1`;
      if (!cabeca) return 'vazia';
      return this.avaliar(tx, personalId, cabeca.id, true);
    }, { isolationLevel: 'ReadCommitted' });
  }

  private async travarCapacidade(tx: Prisma.TransactionClient, personalId: string): Promise<boolean> {
    const [capacidade] = await tx.$queryRaw<{ adquirido: boolean }[]>`
      SELECT pg_try_advisory_xact_lock(hashtextextended(${personalId}, 0)) AS adquirido`;
    return capacidade.adquirido;
  }

  private async temVaga(tx: Prisma.TransactionClient, personalId: string): Promise<boolean> {
    // Fresh ReadCommitted snapshot taken after the capacity lock.
    const [lotacao] = await tx.$queryRaw<{ vagas: boolean }[]>`
      SELECT count(v.id) < p.limite_alunos_ativos AS vagas
      FROM cadastros_profissionais p
      LEFT JOIN vinculos_acompanhamento v
        ON v.personal_id = p.user_id AND v.encerrado_em IS NULL
      WHERE p.user_id = ${personalId}
      GROUP BY p.limite_alunos_ativos`;
    return Boolean(lotacao?.vagas);
  }

  private async avaliar(
    tx: Prisma.TransactionClient, personalId: string, conviteId: string, permitirNovaVaga: boolean,
  ): Promise<ResultadoCandidato> {
    const [selecionado] = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM convites_acompanhamento WHERE id = ${conviteId} AND personal_id = ${personalId} FOR UPDATE`;
    if (!selecionado) return 'processado';
    const convite = await tx.conviteAcompanhamento.findUnique({ where: { id: conviteId } });
    if (this.naoEstaAguardandoVaga(convite)) return 'processado';
    const candidato = convite!;
    const aceiteEm = candidato.aceiteAguardandoVagaEm!;
    const alunoAguardandoId = candidato.alunoAguardandoVagaId!;

    const [conta] = await tx.$queryRaw<{ id: string; email: string; verified: Date | null }[]>`
      SELECT id, email, email_verified_at AS verified FROM users
      WHERE id = ${alunoAguardandoId} FOR SHARE`;
    if (!conta) return 'processado';
    if (!(await this.piloto.podeAtender(personalId, tx))) return 'indisponivel';

    await bloquearParDoVinculo(tx, { personalId, alunoId: conta.id });
    if (!(await this.piloto.podeAtender(personalId, tx))) return 'indisponivel';
    // Horário do banco obtido após os locks de convite, conta, habilitação e par.
    const agora = await this.relogio.agora(tx);
    if (await this.limparSeExpirado(tx, conviteId, aceiteEm, agora)) return 'processado';
    if (!this.contaAindaElegivel(conta, candidato)) return 'processado';
    const [encerramento] = await tx.$queryRaw<{ anterior: boolean }[]>`
      SELECT EXISTS (
        SELECT 1 FROM vinculos_acompanhamento v
        JOIN convites_acompanhamento c ON c.id = ${conviteId}
        WHERE v.personal_id = ${personalId} AND v.aluno_id = ${conta.id}
          AND v.encerrado_em >= c.criado_em
      ) AS anterior`;
    if (encerramento.anterior) {
      await tx.conviteAcompanhamento.update({ where: { id: conviteId }, data: encerrarEspera });
      return 'processado';
    }

    const [ativo] = await tx.$queryRaw<{ id: string; emConsulta?: boolean }[]>`
      SELECT id, EXISTS (SELECT 1 FROM vinculos_em_consulta q WHERE q.vinculo_id = vinculos_acompanhamento.id) AS "emConsulta"
      FROM vinculos_acompanhamento
      WHERE personal_id = ${personalId} AND aluno_id = ${conta.id} AND encerrado_em IS NULL`;
    // Vínculo do par em consulta pela redução (#111): a espera não é consumida; aguarda a vaga que o reativa.
    if (ativo?.emConsulta === true) return 'sem-vaga';
    if (ativo) return this.associarVinculoExistente(tx, personalId, conviteId, aceiteEm, conta, candidato, ativo.id);

    // Só daqui em diante a espera abriria vínculo NOVO (o par já ativo foi associado acima): no
    // Prazo de tolerância ela aguarda a renovação, como no aceite síncrono.
    if (novosVinculosSuspensos(await acessoDaAssinaturaDaConta(tx, personalId))) return 'indisponivel';
    if (!permitirNovaVaga || !(await this.temVaga(tx, personalId))) return 'sem-vaga';

    const retorno = candidato.retornoCompartilharSessoes ? candidato.retornoSessoesIds : [];
    return this.promover(tx, { personalId, conviteId, alunoId: conta.id, retorno }, agora);
  }

  private async promover(
    tx: Prisma.TransactionClient,
    { personalId, conviteId, alunoId, retorno }: { personalId: string; conviteId: string; alunoId: string; retorno: string[] },
    agora: Date,
  ): Promise<ResultadoCandidato> {
    const inseridos = await tx.$executeRaw`
      INSERT INTO vinculos_acompanhamento (id, personal_id, aluno_id, iniciado_em)
      VALUES (${randomUUID()}, ${personalId}, ${alunoId}, ${agora})
      ON CONFLICT (personal_id, aluno_id) WHERE encerrado_em IS NULL DO NOTHING`;
    const vinculo = await tx.vinculoAcompanhamento.findFirst({
      where: { personalId, alunoId, encerradoEm: null }, select: { id: true },
    });
    if (!vinculo) return 'processado';
    // A escolha confirmada na espera vira concessão só para o vínculo criado neste commit.
    if (inseridos === 1) await concederRetorno(tx, { personalId, alunoId, vinculoId: vinculo.id }, retorno, agora);
    await tx.conviteAcompanhamento.update({ where: { id: conviteId }, data: {
      aceitoEm: agora, vinculoId: vinculo.id, ...encerrarEspera,
    } });
    await tx.$executeRaw`
      INSERT INTO avisos_conta (id, destinatario_id, evento, evento_id)
      VALUES (${randomUUID()}, ${personalId}, 'vinculo-promovido', ${vinculo.id}),
             (${randomUUID()}, ${alunoId}, 'vinculo-promovido', ${vinculo.id})
      ON CONFLICT (destinatario_id, evento, evento_id) DO NOTHING`;
    return 'promovido';
  }

  private naoEstaAguardandoVaga(
    convite: Awaited<ReturnType<Prisma.TransactionClient['conviteAcompanhamento']['findUnique']>>,
  ): boolean {
    return !convite?.aceiteAguardandoVagaEm || !convite.alunoAguardandoVagaId || Boolean(convite.vinculoId);
  }

  private contaAindaElegivel(
    conta: { email: string; verified: Date | null },
    convite: NonNullable<Awaited<ReturnType<Prisma.TransactionClient['conviteAcompanhamento']['findUnique']>>>,
  ): boolean {
    return conta.email === convite.email && Boolean(conta.verified);
  }

  private async associarVinculoExistente(
    tx: Prisma.TransactionClient,
    personalId: string,
    conviteId: string,
    aceiteEm: Date,
    conta: { id: string; email: string; verified: Date | null },
    convite: NonNullable<Awaited<ReturnType<Prisma.TransactionClient['conviteAcompanhamento']['findUnique']>>>,
    vinculoId: string,
  ): Promise<ResultadoCandidato> {
    if (!(await this.piloto.podeAtender(personalId, tx))) return 'processado';
    const relogio = await this.relogio.agora(tx);
    const [vigente] = await tx.$queryRaw<{ vigente: boolean }[]>`
      SELECT ${aceiteEm}::timestamptz + interval '168 hours' > ${relogio}::timestamptz AS vigente`;
    if (!vigente.vigente || !this.contaAindaElegivel(conta, convite)) return 'processado';
    await tx.conviteAcompanhamento.update({
      where: { id: conviteId }, data: { aceitoEm: relogio, vinculoId, ...encerrarEspera },
    });
    return 'processado';
  }

  private async limparSeExpirado(
    tx: Prisma.TransactionClient,
    conviteId: string,
    aceiteEm: Date,
    agora: Date,
  ): Promise<boolean> {
    if (new Date(aceiteEm.getTime() + janelaEsperaMs) > agora) return false;
    await tx.conviteAcompanhamento.update({
      where: { id: conviteId }, data: encerrarEspera,
    });
    return true;
  }
}
