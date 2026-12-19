import type { Prisma } from '@prisma/client';

import { chaveDoBloco, concedeVagas, type EventoBlocoAdicional, projetarBlocos } from './projecao-blocos-adicionais';

/**
 * Persistência dos blocos adicionais de vagas. São funções livres sobre a transação do chamador:
 * quem as usa já segura o lock de capacidade da conta, e é a assinatura que decide o limite.
 */
type Transacao = Prisma.TransactionClient;
type Leitor = Pick<Transacao, '$queryRaw'>;
type Escritor = Pick<Transacao, '$executeRaw'>;

/** Um evento de bloco só é aproveitável com o bloco identificado e, se concede vagas, com a vigência inteira. */
export function eventoDeBlocoAproveitavel(evento: EventoBlocoAdicional): boolean {
  if (!evento.blocoId) return false;
  if (!concedeVagas(evento.tipo)) return true;
  return Boolean(evento.vigenciaInicio && evento.vigenciaFim && evento.vigenciaInicio < evento.vigenciaFim);
}

/**
 * Um bloco pertence a uma única conta. Evento de um bloco que já é de OUTRA conta é sinal de
 * adaptador ou provedor incoerente: fica fora e aparece no log, só com identificadores.
 */
async function semBlocosDeOutraConta(
  tx: Transacao, userId: string, eventos: readonly EventoBlocoAdicional[], avisar: (aviso: string) => void,
): Promise<EventoBlocoAdicional[]> {
  const alheios = await tx.blocoAdicional.findMany({
    where: { userId: { not: userId }, OR: eventos.map(({ provedor, blocoId }) => ({ provedor, blocoId })) },
    select: { provedor: true, blocoId: true, userId: true },
  });
  const donos = new Map(alheios.map((bloco) => [chaveDoBloco(bloco), bloco.userId]));
  return eventos.filter((evento) => {
    const dono = donos.get(chaveDoBloco(evento));
    if (dono) {
      avisar(`Evento ${evento.provedor}/${evento.eventoId} ignorado para a conta ${userId}: o bloco ${evento.blocoId} já pertence à conta ${dono}.`);
    }
    return !dono;
  });
}

/**
 * Grava cada evento uma vez por (provedor, eventoId) e recalcula os blocos tocados a partir de
 * toda a história deles: repetição, atraso e ordem trocada levam sempre à mesma vigência.
 */
export async function registrarEventosDeBlocos(
  tx: Transacao, userId: string, eventos: readonly EventoBlocoAdicional[], avisar: (aviso: string) => void,
): Promise<void> {
  const proprios = await semBlocosDeOutraConta(tx, userId, eventos, avisar);
  if (!proprios.length) return;
  await tx.eventoBlocoAdicional.createMany({
    data: proprios.map(({ provedor, eventoId, blocoId, tipo, ocorridoEm, vigenciaInicio, vigenciaFim }) => ({
      userId, provedor, eventoId, blocoId, tipo, ocorridoEm, vigenciaInicio, vigenciaFim,
    })),
    skipDuplicates: true,
  });
  const tocados = new Set(proprios.map(chaveDoBloco));
  const historia = await tx.eventoBlocoAdicional.findMany({
    where: { userId, blocoId: { in: [...new Set(proprios.map(({ blocoId }) => blocoId))] } },
  });
  for (const bloco of projetarBlocos(historia)) {
    if (!tocados.has(chaveDoBloco(bloco))) continue;
    // O `WHERE` do conflito impede que uma entrega concorrente de outra conta tome o bloco.
    await tx.$executeRaw`
      INSERT INTO blocos_adicionais
        (provedor, bloco_id, user_id, vigencia_inicio, vigencia_fim, cancelado_em, ultimo_evento_em, atualizado_em)
      VALUES (${bloco.provedor}, ${bloco.blocoId}, ${userId}, ${bloco.vigenciaInicio}, ${bloco.vigenciaFim},
              ${bloco.canceladoEm}, ${bloco.ultimoEventoEm}, clock_timestamp())
      ON CONFLICT (provedor, bloco_id) DO UPDATE SET
        vigencia_inicio = EXCLUDED.vigencia_inicio, vigencia_fim = EXCLUDED.vigencia_fim,
        cancelado_em = EXCLUDED.cancelado_em, ultimo_evento_em = EXCLUDED.ultimo_evento_em,
        atualizado_em = EXCLUDED.atualizado_em
      WHERE blocos_adicionais.user_id = EXCLUDED.user_id`;
  }
}

/** Blocos que somam vagas em `agora`: os que receberam vigência e ainda não chegaram ao fim dela. */
export async function contarBlocosVigentes(db: Leitor, userId: string, agora: Date): Promise<number> {
  const [linha] = await db.$queryRaw<{ blocos?: number }[]>`
    SELECT count(*)::int AS blocos FROM blocos_adicionais
    WHERE user_id = ${userId} AND vigencia_inicio IS NOT NULL AND vigencia_fim > ${agora}::timestamptz`;
  return linha?.blocos ?? 0;
}

/**
 * Quando a capacidade cai (um bloco terminou), baixa o limite de alunos ativos — mas só o limite
 * que a própria assinatura concedeu (igual à capacidade que ela aplicou) e nunca abaixo do que o
 * cadastro tinha antes dela. Vale também com a assinatura vencida (tolerância ou consulta): o
 * bloco que termina nesse período não deixa o limite acima da capacidade até a renovação. A
 * capacidade aplicada desce junto, no mesmo comando, para a próxima comparação partir do valor
 * novo. Os vínculos ativos não são tocados: quem passa à consulta por redução é regra de #111;
 * até lá o excedente apenas impede novos vínculos.
 */
export async function reduzirLimiteConcedido(db: Escritor, userId: string, capacidade: number): Promise<void> {
  await db.$executeRaw`
    WITH concedida AS (
      SELECT user_id, capacidade_aplicada, COALESCE(limite_alunos_ativos_anterior, 0) AS piso
      FROM assinaturas_profissionais WHERE user_id = ${userId}
    ), limite_reduzido AS (
      UPDATE cadastros_profissionais AS c
      SET limite_alunos_ativos = GREATEST(${capacidade}::int, concedida.piso)
      FROM concedida
      WHERE c.user_id = concedida.user_id
        AND c.limite_alunos_ativos = concedida.capacidade_aplicada
        AND concedida.capacidade_aplicada > ${capacidade}::int
      RETURNING c.user_id
    )
    UPDATE assinaturas_profissionais AS a
    SET capacidade_aplicada = ${capacidade}::int
    FROM concedida
    WHERE a.user_id = concedida.user_id AND concedida.capacidade_aplicada > ${capacidade}::int`;
}

/** Relógio do banco, a mesma fonte dos demais prazos (convite, espera, tolerância). */
export async function relogioDoBanco(db: Leitor): Promise<Date> {
  const [relogio] = await db.$queryRaw<{ agora?: Date }[]>`SELECT clock_timestamp() AS agora`;
  return relogio?.agora ?? new Date();
}

/**
 * Contas cuja assinatura ainda conta um bloco que já chegou ao fim da vigência sem evento do
 * provedor, em páginas a partir de `aposUserId`: uma conta que falha sempre não segura as demais.
 * Sem `agora`, vale o relógio do banco.
 */
export async function contasComBlocoVencido(
  db: Leitor, { agora, aposUserId, limite }: { agora?: Date; aposUserId: string; limite: number },
): Promise<string[]> {
  const contas = await db.$queryRaw<{ userId: string }[]>`
    SELECT a.user_id AS "userId" FROM assinaturas_profissionais a
    WHERE a.user_id > ${aposUserId}
      AND a.blocos_adicionais > (
        SELECT count(*) FROM blocos_adicionais b
        WHERE b.user_id = a.user_id AND b.vigencia_inicio IS NOT NULL
          AND b.vigencia_fim > COALESCE(${agora ?? null}::timestamptz, clock_timestamp())
      )
    ORDER BY a.user_id LIMIT ${limite}`;
  return contas.map(({ userId }) => userId);
}
