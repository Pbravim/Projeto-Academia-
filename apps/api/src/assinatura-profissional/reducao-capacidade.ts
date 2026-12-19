import type { CodigoVinculoEmConsulta } from '@academia/contracts';
import { ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { capacidadeComBlocos } from './projecao-blocos-adicionais';

/**
 * Redução de capacidade (#111, ADR 0004). São funções livres sobre o cliente do chamador, como os
 * gates da assinatura: a fila de convites e a política dos vínculos ficam ABAIXO deste módulo.
 *
 * O vínculo excedente passa ao Modo de consulta (linha em `vinculos_em_consulta`), sem ser encerrado:
 * os dados ficam para leitura. Ele continua contando na lotação que o aceite e a fila enxergam
 * (`encerrado_em IS NULL`), e é isso que lhe dá a prioridade: a vaga que abre só chega a um aceite
 * novo depois que todos os vínculos em consulta voltaram a ser ativos.
 */
type Transacao = Prisma.TransactionClient;
type Leitor = Pick<Transacao, '$queryRaw'>;
type Banco = Leitor & { $transaction: <T>(fn: (tx: Transacao) => Promise<T>, opcoes?: { isolationLevel?: Prisma.TransactionIsolationLevel }) => Promise<T> };

/**
 * Ordem de permanência entre os vínculos não encerrados de um personal: quem já está ativo não é
 * trocado; depois vêm os escolhidos previamente pelo personal e, por fim, os mais antigos. É a
 * mesma ordem para decidir quem fica ativo na redução e quem é reativado primeiro.
 * Espera os aliases `v` (vínculo), `q` (em consulta) e `e` (escolha).
 */
export const ORDEM_DE_PERMANENCIA = Prisma.sql`
  (q.vinculo_id IS NULL) DESC, (e.vinculo_id IS NOT NULL) DESC, v.iniciado_em, v.id`;

const MENSAGEM_VINCULO_EM_CONSULTA
  = 'Este vínculo está em modo de consulta porque o limite de alunos ativos foi reduzido. Os dados continuam disponíveis para leitura.';

/** Erro tipado do atendimento a um vínculo em Modo de consulta pela redução: 403 com `code` estável, só para o personal. */
export class VinculoEmConsultaException extends ForbiddenException {
  readonly code: CodigoVinculoEmConsulta = 'VINCULO_EM_CONSULTA';

  constructor() {
    super({ statusCode: 403, code: 'VINCULO_EM_CONSULTA', message: MENSAGEM_VINCULO_EM_CONSULTA });
  }
}

export interface AjusteDeVinculos {
  /** Vínculos que passaram ao Modo de consulta. */
  emConsulta: number;
  /** Vínculos que voltaram a ser ativos. */
  reativados: number;
}

interface OpcoesDoAjuste {
  /**
   * Limite mínimo a considerar além do que está gravado no cadastro: a capacidade que a assinatura
   * vigente vai aplicar logo em seguida, na mesma transação.
   */
  capacidadeVigente?: number;
  /** Só devolve vínculos à ativa; nunca põe ninguém em consulta. */
  somenteReativar?: boolean;
}

/**
 * Ajusta os vínculos não encerrados ao limite de alunos ativos, sob o lock de capacidade do
 * chamador: os primeiros na ordem de permanência até o limite ficam ativos e os demais em consulta.
 *
 * Só põe vínculo em consulta quando o limite em vigor é o que a ASSINATURA determinou (a capacidade
 * que ela aplicou, ou o limite anterior a ela, se maior): limite baixado à mão não é redução de
 * capacidade e não tira ninguém da ativa. Reativar vale sempre que houver vaga.
 */
export async function ajustarVinculosAoLimite(
  tx: Transacao, personalId: string, { capacidadeVigente = 0, somenteReativar = false }: OpcoesDoAjuste = {},
): Promise<AjusteDeVinculos> {
  const alterados = await tx.$queryRaw<{ emConsulta?: boolean }[]>`
    WITH alvo AS (
      SELECT c.user_id AS personal_id, GREATEST(c.limite_alunos_ativos, ${capacidadeVigente}::int) AS limite,
        (NOT ${somenteReativar}::boolean AND a.capacidade_aplicada IS NOT NULL
          AND GREATEST(c.limite_alunos_ativos, ${capacidadeVigente}::int)
            = GREATEST(a.capacidade_aplicada, COALESCE(a.limite_alunos_ativos_anterior, 0))) AS reduz
      FROM cadastros_profissionais c
      LEFT JOIN assinaturas_profissionais a ON a.user_id = c.user_id
      WHERE c.user_id = ${personalId}
    ), ordem AS (
      SELECT v.id, q.vinculo_id IS NOT NULL AS em_consulta,
        row_number() OVER (ORDER BY ${ORDEM_DE_PERMANENCIA}) AS posicao
      FROM vinculos_acompanhamento v
      LEFT JOIN vinculos_em_consulta q ON q.vinculo_id = v.id
      LEFT JOIN escolhas_vinculos_ativos e ON e.vinculo_id = v.id
      WHERE v.personal_id = ${personalId} AND v.encerrado_em IS NULL
    ), reativados AS (
      DELETE FROM vinculos_em_consulta AS q USING ordem, alvo
      WHERE q.vinculo_id = ordem.id AND ordem.em_consulta AND ordem.posicao <= alvo.limite
      RETURNING false AS "emConsulta"
    ), consultados AS (
      INSERT INTO vinculos_em_consulta (vinculo_id, personal_id, desde)
      SELECT ordem.id, ${personalId}, clock_timestamp() FROM ordem, alvo
      WHERE NOT ordem.em_consulta AND ordem.posicao > alvo.limite AND alvo.reduz
      ON CONFLICT (vinculo_id) DO NOTHING
      RETURNING true AS "emConsulta"
    ), orfas AS (
      -- Escolha prévia sem redução programada (a renovação do bloco voltou, por exemplo) deixa de existir:
      -- gravada e invisível, ela decidiria uma redução futura que o personal não teve em vista.
      DELETE FROM escolhas_vinculos_ativos AS e USING alvo
      WHERE e.personal_id = alvo.personal_id AND NOT EXISTS (
        SELECT 1 FROM blocos_adicionais b
        WHERE b.user_id = alvo.personal_id AND b.vigencia_inicio IS NOT NULL
          AND b.vigencia_fim > clock_timestamp() AND b.cancelado_em IS NOT NULL)
      RETURNING e.vinculo_id
    )
    SELECT "emConsulta" FROM reativados UNION ALL SELECT "emConsulta" FROM consultados
    UNION ALL SELECT NULL::boolean FROM orfas`;
  const emConsulta = alterados.filter((vinculo) => vinculo.emConsulta === true).length;
  const reativados = alterados.filter((vinculo) => vinculo.emConsulta === false).length;
  // A escolha prévia vale para UMA redução: aplicada, deixa de existir.
  if (emConsulta > 0) await tx.$executeRaw`DELETE FROM escolhas_vinculos_ativos WHERE personal_id = ${personalId}`;
  return { emConsulta, reativados };
}

/** Segura o lock de capacidade da conta: o mesmo do aceite de convite, da fila e dos eventos da assinatura. */
export async function travarCapacidade(tx: Leitor, personalId: string): Promise<void> {
  await tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(hashtextextended(${personalId}, 0))) AS lock`;
}

/**
 * Quando abre capacidade (vínculo encerrado, limite maior), os vínculos em consulta por redução
 * voltam à ativa ANTES de a fila de novos aceites andar. Devolve quantos voltaram.
 */
export async function reativarVinculosEmConsulta(db: Banco, personalId: string): Promise<number> {
  // Sem vínculo em consulta — o caso comum — não há por que disputar o lock de capacidade.
  const [pendente] = await db.$queryRaw<{ pendente?: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM vinculos_em_consulta q
      JOIN vinculos_acompanhamento v ON v.id = q.vinculo_id
      WHERE q.personal_id = ${personalId} AND v.encerrado_em IS NULL
    ) AS pendente`;
  if (pendente?.pendente !== true) return 0;
  return db.$transaction(async (tx) => {
    await travarCapacidade(tx, personalId);
    return (await ajustarVinculosAoLimite(tx, personalId, { somenteReativar: true })).reativados;
  }, { isolationLevel: 'ReadCommitted' });
}

/** O vínculo está em Modo de consulta pela redução de capacidade (e não foi encerrado). */
export async function vinculoEmConsultaPorReducao(db: Leitor, vinculoId: string): Promise<boolean> {
  const [vinculo] = await db.$queryRaw<{ emConsulta?: boolean }[]>`
    SELECT true AS "emConsulta"
    FROM vinculos_em_consulta q
    JOIN vinculos_acompanhamento v ON v.id = q.vinculo_id
    WHERE q.vinculo_id = ${vinculoId} AND v.encerrado_em IS NULL`;
  return vinculo?.emConsulta === true;
}

export interface CapacidadeDaConta {
  /** Limite de alunos ativos em vigor no cadastro. */
  limite: number;
  /** Capacidade que a assinatura aplicou ao limite; nula se nunca aplicou. */
  capacidadeAplicada: number | null;
  /** Limite que o cadastro tinha antes da assinatura: a redução nunca desce abaixo dele. */
  limiteAnterior: number;
  /**
   * Blocos adicionais que continuam somando vagas logo depois de `proximoFimDeBloco`: os vigentes,
   * menos os de renovação cancelada que terminam nessa data. Um bloco cancelado que termina DEPOIS
   * ainda conta: `limiteFuturo` e `reducaoEm` falam da mesma data, a da próxima redução.
   */
  blocosMantidos: number;
  /** Fim da vigência do primeiro bloco vigente com a renovação cancelada. */
  proximoFimDeBloco: Date | null;
}

export interface CapacidadeFutura {
  limiteFuturo: number;
  reducaoEm: Date | null;
}

/**
 * Limite que passa a valer na PRÓXIMA redução (a de `reducaoEm`). Espelha `reduzirLimiteConcedido`: a redução só
 * atinge o limite que a própria assinatura concedeu, e nunca desce abaixo do limite anterior a ela.
 */
export function capacidadeFutura(conta: CapacidadeDaConta): CapacidadeFutura {
  const futura = capacidadeComBlocos(conta.blocosMantidos);
  const reduz = conta.capacidadeAplicada !== null && conta.limite === conta.capacidadeAplicada && futura < conta.capacidadeAplicada;
  const limiteFuturo = reduz ? Math.max(futura, conta.limiteAnterior) : conta.limite;
  return { limiteFuturo, reducaoEm: limiteFuturo < conta.limite ? conta.proximoFimDeBloco : null };
}

/** Limite e blocos da conta, pelo relógio do banco; `undefined` sem cadastro profissional. */
export async function lerCapacidadeDaConta(db: Leitor, userId: string): Promise<CapacidadeDaConta | undefined> {
  const [conta] = await db.$queryRaw<CapacidadeDaConta[]>`
    SELECT c.limite_alunos_ativos AS limite, a.capacidade_aplicada AS "capacidadeAplicada",
      COALESCE(a.limite_alunos_ativos_anterior, 0) AS "limiteAnterior",
      (SELECT count(*)::int FROM blocos_adicionais b
        WHERE b.user_id = c.user_id AND b.vigencia_inicio IS NOT NULL AND b.vigencia_fim > clock_timestamp()
          AND (b.cancelado_em IS NULL OR b.vigencia_fim > (
            SELECT min(p.vigencia_fim) FROM blocos_adicionais p
            WHERE p.user_id = c.user_id AND p.vigencia_inicio IS NOT NULL AND p.vigencia_fim > clock_timestamp()
              AND p.cancelado_em IS NOT NULL))) AS "blocosMantidos",
      (SELECT min(b.vigencia_fim) FROM blocos_adicionais b
        WHERE b.user_id = c.user_id AND b.vigencia_inicio IS NOT NULL AND b.vigencia_fim > clock_timestamp()
          AND b.cancelado_em IS NOT NULL) AS "proximoFimDeBloco"
    FROM cadastros_profissionais c
    LEFT JOIN assinaturas_profissionais a ON a.user_id = c.user_id
    WHERE c.user_id = ${userId}`;
  return conta;
}

/**
 * Contas com vínculo em consulta e vaga aberta (limite acima dos vínculos ativos de fato), em
 * páginas a partir de `aposUserId`: é o que a varredura reativa quando o limite sobe sem evento.
 */
export async function contasComReativacaoPendente(db: Leitor, { aposUserId, limite }: { aposUserId: string; limite: number }): Promise<string[]> {
  const contas = await db.$queryRaw<{ userId: string }[]>`
    SELECT c.user_id AS "userId" FROM cadastros_profissionais c
    WHERE c.user_id > ${aposUserId}
      AND EXISTS (
        SELECT 1 FROM vinculos_em_consulta q
        JOIN vinculos_acompanhamento v ON v.id = q.vinculo_id
        WHERE q.personal_id = c.user_id AND v.encerrado_em IS NULL
      )
      AND c.limite_alunos_ativos > (
        SELECT count(*) FROM vinculos_acompanhamento v
        WHERE v.personal_id = c.user_id AND v.encerrado_em IS NULL
          AND NOT EXISTS (SELECT 1 FROM vinculos_em_consulta q WHERE q.vinculo_id = v.id)
      )
    ORDER BY c.user_id LIMIT ${limite}`;
  return contas.map(({ userId }) => userId);
}
