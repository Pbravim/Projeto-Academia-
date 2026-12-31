import { rota, type Tx } from './comum';

export async function perfil(tx: Tx, contaId: string) {
  const conta = await tx.user.findUnique({
    where: { id: contaId },
    select: {
      id: true, name: true, email: true, emailVerifiedAt: true, senhaAlteradaEm: true, papel: true, createdAt: true, updatedAt: true,
    },
  });
  if (!conta) return null;
  const { name, createdAt, updatedAt, emailVerifiedAt, ...resto } = conta;
  return { ...resto, nome: name, emailConfirmadoEm: emailVerifiedAt, criadaEm: createdAt, atualizadaEm: updatedAt };
}

/** Sessões abertas, aparelhos e códigos pendentes: só as datas. Token, código e hash são segredos e não saem. */
export async function acesso(tx: Tx, contaId: string) {
  const [sessoes, aparelhos, confirmacao, redefinicao, avisos] = [
    await tx.refreshToken.findMany({ where: { userId: contaId }, orderBy: { createdAt: 'asc' }, select: { createdAt: true, expiresAt: true } }),
    await tx.pushDispositivo.findMany({ where: { contaId }, orderBy: { atualizadoEm: 'asc' }, select: { atualizadoEm: true, expiraEm: true } }),
    await tx.emailVerificationChallenge.findUnique({ where: { userId: contaId }, select: { email: true, createdAt: true, expiresAt: true } }),
    await tx.redefinicaoSenha.findUnique({ where: { userId: contaId }, select: { email: true, criadoEm: true, expiraEm: true } }),
    await tx.avisoConta.findMany({ where: { destinatarioId: contaId }, orderBy: { criadoEm: 'asc' }, select: { evento: true, criadoEm: true } }),
  ];
  return {
    sessoesAbertas: sessoes.map(({ createdAt, expiresAt }) => ({ criadaEm: createdAt, expiraEm: expiresAt })),
    aparelhosComNotificacao: aparelhos,
    confirmacaoDeEmailPendente: confirmacao && { email: confirmacao.email, pedidaEm: confirmacao.createdAt, expiraEm: confirmacao.expiresAt },
    redefinicaoDeSenhaPendente: redefinicao && { email: redefinicao.email, pedidaEm: redefinicao.criadoEm, expiraEm: redefinicao.expiraEm },
    avisos,
  };
}

export async function cadastroProfissional(tx: Tx, contaId: string) {
  const cadastro = await tx.cadastroProfissional.findUnique({
    where: { userId: contaId },
    select: {
      id: true, nome: true, numeroRegistro: true, conselhoRegional: true, estado: true, solicitadoEm: true, revisadoEm: true, rodada: true,
      motivo: true, encerradoEm: true, aprovadoEm: true, validadeCip: true, revisaoAnualEm: true, validadeAnalisada: true, limiteAlunosAtivos: true,
      // Quem revisou é outra pessoa: fica de fora.
      revisoes: {
        orderBy: { rodada: 'asc' },
        select: {
          rodada: true, resultado: true, motivo: true, nome: true, numeroRegistro: true, conselhoRegional: true, solicitadoEm: true,
          revisadoEm: true, validadeCip: true,
        },
      },
    },
  });
  if (!cadastro) return null;
  const [cip] = await tx.$queryRaw<{ tipo: string; tamanho: number }[]>`
    SELECT tipo, octet_length(conteudo) AS tamanho FROM cips_cadastro_profissional WHERE cadastro_id = ${cadastro.id}`;
  // A rota da CIP não abre a de um cadastro encerrado.
  const download = cadastro.estado === 'ENCERRADO' ? null : rota(`cadastro-profissional/${cadastro.id}/cip`);
  return { ...cadastro, cip: cip ? { ...cip, download } : null };
}

export async function assinaturaProfissional(tx: Tx, contaId: string) {
  const where = { userId: contaId };
  const vigencia = { vigenciaInicio: true, vigenciaFim: true } as const;
  return {
    assinatura: await tx.assinaturaProfissional.findUnique({
      where, select: { ...vigencia, provedor: true, canceladaEm: true, capacidade: true, blocosAdicionais: true, ultimoEventoEm: true },
    }),
    eventos: await tx.eventoAssinaturaProfissional.findMany({
      where, orderBy: { ocorridoEm: 'asc' }, select: { ...vigencia, provedor: true, eventoId: true, tipo: true, ocorridoEm: true, recebidoEm: true },
    }),
    blocosAdicionais: await tx.blocoAdicional.findMany({
      where, orderBy: { blocoId: 'asc' }, select: { ...vigencia, provedor: true, blocoId: true, canceladoEm: true, ultimoEventoEm: true },
    }),
    eventosDeBlocos: await tx.eventoBlocoAdicional.findMany({
      where, orderBy: { ocorridoEm: 'asc' },
      select: { ...vigencia, provedor: true, eventoId: true, blocoId: true, tipo: true, ocorridoEm: true, recebidoEm: true },
    }),
    participacoesNoPiloto: await tx.liberacaoPilotoProfissional.findMany({
      where, orderBy: { id: 'asc' }, select: { concedidoEm: true, revogadoEm: true },
    }),
    usosDeIa: await tx.usoCotaProfissionalIa.findMany({
      where, orderBy: { reservadoEm: 'asc' },
      select: { operacao: true, estado: true, periodoInicio: true, reservadoEm: true, confirmadoEm: true, liberadoEm: true, motivoLiberacao: true },
    }),
  };
}
