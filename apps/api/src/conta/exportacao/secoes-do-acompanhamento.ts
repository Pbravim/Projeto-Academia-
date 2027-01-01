import { NOME_DO_PERSONAL, nomeDoPersonal, rota, type Tx } from './comum';

const FICHA = {
  id: true, vinculoId: true, nomeAutor: true, arquivada: true, retiradaEm: true,
} as const;
const VERSAO_DA_FICHA = {
  numero: true, nome: true, publicadaEm: true, objetivo: true, vigenciaInicio: true, vigenciaFim: true,
} as const;
const EXERCICIO_DA_FICHA = {
  exercicioId: true, ordem: true, nome: true, tipo: true, recomendacao: true, proprio: true, instrucoes: true, midiaUrl: true,
  midia: { select: { tipo: true } },
} as const;
const PLANO = {
  id: true, versao: true, vinculoId: true, nomePersonal: true, publicadoEm: true, nome: true, blocos: true, posicaoBloco: true,
  posicaoSemana: true, posicaoDesde: true,
} as const;
const PROPOSTA = {
  id: true, vinculoId: true, nomePersonal: true, enviadaEm: true, dias: true, substituiPrescricaoId: true, diaSubstituicao: true,
} as const;
const CANAIS = { orderBy: { propostoEm: 'asc' }, select: { nome: true, propostoEm: true, aceitoEm: true } } as const;
const CONTEUDO_DA_AVALIACAO = {
  data: true, objetivos: true, experiencia: true, limitacoes: true, observacoes: true, pesoKg: true, alturaCm: true, circunferencias: true,
  testes: true, composicao: true, gordura: true, publicadaEm: true,
} as const;

/** Da outra pessoa, só o nome que o app já mostra. */
export async function vinculos(tx: Tx, contaId: string) {
  const linhas = await tx.vinculoAcompanhamento.findMany({
    where: { OR: [{ personalId: contaId }, { alunoId: contaId }] },
    orderBy: [{ iniciadoEm: 'asc' }, { id: 'asc' }],
    include: { aluno: { select: { name: true } }, personal: NOME_DO_PERSONAL },
  });
  return linhas.map((v) => {
    const papel = v.personalId === contaId ? 'personal' as const : 'aluno' as const;
    const atual = papel === 'personal' ? v.aluno.name : nomeDoPersonal(v.personal);
    const aoEncerrar = papel === 'personal' ? v.nomeAlunoAoEncerrar : v.nomePersonalAoEncerrar;
    return {
      id: v.id, papel, outraPessoa: v.encerradoEm ? aoEncerrar : atual, iniciadoEm: v.iniciadoEm, encerradoEm: v.encerradoEm,
      encerradoPorVoce: v.encerradoEm ? v.encerradoPorId === contaId : null,
    };
  });
}
export type VinculoExportado = Awaited<ReturnType<typeof vinculos>>[number];

/** Como aluno: tudo o que chegou e o que foi registrado em cima. Avaliação ainda não publicada é rascunho do personal e fica de fora. */
export async function recebidoDoPersonal(tx: Tx, contaId: string) {
  const vinculo = { alunoId: contaId };
  const fichas = await tx.prescricao.findMany({
    where: { vinculo },
    orderBy: { id: 'asc' },
    select: {
      ...FICHA,
      versoes: {
        orderBy: { numero: 'asc' },
        select: {
          ...VERSAO_DA_FICHA,
          exercicios: { orderBy: { ordem: 'asc' }, select: EXERCICIO_DA_FICHA },
          sessoes: {
            orderBy: { iniciadaEm: 'asc' },
            select: {
              id: true, iniciadaEm: true, concluidaEm: true,
              registros: {
                orderBy: [{ exercicioId: 'asc' }, { ordem: 'asc' }],
                select: { exercicioId: true, ordem: true, repeticoes: true, cargaKg: true, duracaoSegundos: true },
              },
            },
          },
        },
      },
    },
  });
  const avaliacoes = await tx.avaliacao.findMany({
    where: { vinculo, publicadaEm: { not: null } },
    orderBy: [{ data: 'asc' }, { id: 'asc' }],
    select: {
      ...CONTEUDO_DA_AVALIACAO, id: true, vinculoId: true, revisaoAtual: true,
      revisoes: { orderBy: { revisao: 'asc' }, select: { ...CONTEUDO_DA_AVALIACAO, revisao: true, corrigidaEm: true } },
      fotos: { orderBy: { id: 'asc' }, select: { id: true, tipo: true, tamanho: true, pose: true } },
    },
  });
  return {
    fichas: fichas.map((ficha) => comMidias(ficha)),
    planos: await tx.planoPrescrito.findMany({ where: { vinculo }, orderBy: [{ id: 'asc' }, { versao: 'asc' }], select: PLANO }),
    propostasDeSemana: await tx.propostaPlanoSemanal.findMany({ where: { vinculo }, orderBy: { enviadaEm: 'asc' }, select: PROPOSTA }),
    avaliacoes: avaliacoes.map(({ fotos, ...avaliacao }) => ({
      ...avaliacao,
      fotos: fotos.map((foto) => ({
        ...foto, data: avaliacao.data,
        download: rota(`avaliacoes/vinculos/${avaliacao.vinculoId}/consulta/aluno/${avaliacao.id}/fotos/${foto.id}`),
      })),
    })),
    pecasDeDivulgacao: await tx.pecaDivulgacao.findMany({
      where: { alunoId: contaId }, orderBy: { criadaEm: 'asc' },
      select: { id: true, vinculoId: true, snapshot: true, criadaEm: true, revogadaEm: true, canais: CANAIS },
    }),
  };
}

/** O que a conta autorizou um personal a ver, com as datas de concessão e de revogação. */
export async function consentimentos(tx: Tx, contaId: string) {
  const vinculo = { alunoId: contaId };
  const concessao = { id: true, vinculoId: true, avaliacaoId: true, concedidoEm: true, revogadoEm: true } as const;
  return {
    sessoesPorPeriodo: await tx.compartilhamentoSessoes.findMany({
      where: { vinculo }, orderBy: { inicio: 'asc' }, select: { vinculoId: true, inicio: true, fim: true, fuso: true, revogadoEm: true },
    }),
    sessoesNoRetorno: await tx.retornoSessoes.findMany({
      where: { vinculo }, orderBy: { concedidoEm: 'asc' },
      select: { vinculoId: true, concedidoEm: true, revogadoEm: true, sessoes: { orderBy: { sessaoId: 'asc' }, select: { sessaoId: true } } },
    }),
    relatorioDeCiclo: await tx.compartilhamentoRelatorioCiclo.findMany({
      where: { vinculo }, orderBy: { concedidoEm: 'asc' },
      select: {
        vinculoId: true, concedidoEm: true,
        relatorios: { orderBy: { planoId: 'asc' }, select: { planoId: true, versao: true, conteudo: true, atualizadoEm: true } },
      },
    }),
    avaliacoes: await tx.compartilhamentoAvaliacao.findMany({
      where: { alunoId: contaId }, orderBy: { concedidoEm: 'asc' }, select: { ...concessao, revisao: true },
    }),
    fotos: await tx.compartilhamentoFoto.findMany({
      where: { alunoId: contaId }, orderBy: { concedidoEm: 'asc' }, select: { ...concessao, fotoId: true },
    }),
  };
}

/**
 * Como personal: o que a conta escreveu. Avaliações, sessões e relatórios são dados de saúde do aluno: saem na exportação
 * dele, e aqui só constam como referência.
 */
export async function enviadoAosAlunos(tx: Tx, contaId: string, meusVinculos: VinculoExportado[]) {
  const vinculo = { personalId: contaId };
  const alunos = new Map(meusVinculos.map(({ id, outraPessoa }) => [id, outraPessoa]));
  const comAluno = <T extends { vinculoId: string }>(item: T) => ({ ...item, aluno: alunos.get(item.vinculoId) ?? null });
  const fichas = await tx.prescricao.findMany({
    where: { vinculo },
    orderBy: { id: 'asc' },
    select: {
      ...FICHA,
      versoes: {
        orderBy: { numero: 'asc' },
        select: { ...VERSAO_DA_FICHA, exercicios: { orderBy: { ordem: 'asc' }, select: EXERCICIO_DA_FICHA } },
      },
    },
  });
  const planos = await tx.planoPrescrito.findMany({ where: { vinculo }, orderBy: [{ id: 'asc' }, { versao: 'asc' }], select: PLANO });
  const propostas = await tx.propostaPlanoSemanal.findMany({ where: { vinculo }, orderBy: { enviadaEm: 'asc' }, select: PROPOSTA });
  const avaliacoes = await tx.avaliacao.findMany({
    where: { vinculo }, orderBy: [{ data: 'asc' }, { id: 'asc' }], select: { id: true, vinculoId: true, data: true, publicadaEm: true },
  });
  const pecas = await tx.pecaDivulgacao.findMany({
    where: vinculo, orderBy: { criadaEm: 'asc' }, select: { id: true, vinculoId: true, criadaEm: true, revogadaEm: true, canais: CANAIS },
  });
  const pedidoDeIa = { where: vinculo, orderBy: { concluidaEm: 'asc' } } as const;
  return {
    fichas: fichas.map((ficha) => comAluno(comMidias(ficha, new Set(meusVinculos.filter(({ encerradoEm }) => !encerradoEm).map(({ id }) => id))))),
    planos: planos.map(comAluno),
    propostasDeSemana: propostas.map(comAluno),
    avaliacoes: avaliacoes.map(comAluno),
    pecasDeDivulgacao: pecas.map((peca) => comAluno({
      ...peca, download: peca.revogadaEm ? null : rota(`pecas-divulgacao/${peca.id}/arquivo`),
    })),
    midiasDeExercicio: await tx.$queryRaw`
      SELECT id, exercicio_id AS "exercicioId", tipo, octet_length(conteudo) AS tamanho
      FROM midias_exercicio_prescrito WHERE personal_id = ${contaId} ORDER BY exercicio_id, id`,
    geracoesDeTreinoComIa: await tx.geracaoTreinoIa.findMany({ ...pedidoDeIa, select: { id: true, vinculoId: true, tipo: true, concluidaEm: true } }),
    avaliacoesDeTreinoComIa: await tx.avaliacaoTreinoIa.findMany({ ...pedidoDeIa, select: { id: true, vinculoId: true, concluidaEm: true } }),
  };
}

/**
 * Convites: datas e nome do personal. O e-mail de quem foi convidado é dado de outra pessoa; o código é segredo. Um
 * convite ainda não aceito só se liga à conta pelo e-mail, e só vale como dela se o e-mail é confirmado, como na exclusão.
 */
export async function convites(tx: Tx, contaId: string) {
  const datas = { criadoEm: true, expiraEm: true, aceitoEm: true, aceiteAguardandoVagaEm: true } as const;
  const conta = await tx.user.findUnique({ where: { id: contaId }, select: { email: true, emailVerifiedAt: true } });
  const peloEmail = conta?.emailVerifiedAt
    ? [{ email: { equals: conta.email, mode: 'insensitive' as const }, vinculoId: null, alunoAguardandoVagaId: null }]
    : [];
  const recebidos = await tx.conviteAcompanhamento.findMany({
    where: { OR: [{ alunoAguardandoVagaId: contaId }, { vinculo: { alunoId: contaId } }, ...peloEmail] },
    orderBy: { criadoEm: 'asc' },
    select: { ...datas, retornoCompartilharSessoes: true, personal: NOME_DO_PERSONAL },
  });
  return {
    enviados: await tx.conviteAcompanhamento.findMany({
      where: { personalId: contaId }, orderBy: { criadoEm: 'asc' }, select: { ...datas, vinculoId: true },
    }),
    recebidos: recebidos.map(({ personal, ...convite }) => ({ ...convite, personal: nomeDoPersonal(personal) })),
  };
}

/** Enviadas e recebidas. O personal de um vínculo encerrado já não lê a conversa: leva só o que ele mesmo escreveu. */
export async function conversas(tx: Tx, contaId: string, meusVinculos: VinculoExportado[]) {
  const comoPersonal = new Map(meusVinculos.filter(({ papel }) => papel === 'personal').map((vinculo) => [vinculo.id, vinculo]));
  const linhas = await tx.conversaAcompanhamento.findMany({
    where: { OR: [{ alunoId: contaId }, { vinculo: { personalId: contaId } }] },
    orderBy: [{ iniciadoEm: 'asc' }, { vinculoId: 'asc' }],
    select: {
      vinculoId: true, nomePersonal: true, iniciadoEm: true,
      mensagens: {
        orderBy: [{ enviadaEm: 'asc' }, { id: 'asc' }],
        select: { id: true, autor: true, texto: true, enviadaEm: true, removidaEm: true, anexo: { select: { id: true, tipo: true, tamanho: true } } },
      },
    },
  });
  return linhas.map(({ vinculoId, nomePersonal, iniciadoEm, mensagens }) => {
    const vinculo = comoPersonal.get(vinculoId);
    const papel = vinculo ? 'personal' as const : 'aluno' as const;
    const soAsMinhas = Boolean(vinculo?.encerradoEm);
    return {
      vinculoId, iniciadoEm, papel, outraPessoa: vinculo ? vinculo.outraPessoa : nomePersonal,
      mensagens: mensagens.filter(({ autor }) => !soAsMinhas || autor === papel).map(({ autor, anexo, ...mensagem }) => ({
        ...mensagem,
        enviadaPorVoce: autor === papel,
        anexo: anexo && {
          ...anexo, data: mensagem.enviadaEm,
          download: soAsMinhas ? null : rota(`chat-acompanhamento/${papel}/${vinculoId}/mensagens/${mensagem.id}/anexo`),
        },
      })),
    };
  });
}

interface FichaComMidias {
  id: string; vinculoId: string;
  versoes: { numero: number; exercicios: { exercicioId: string; midia: { tipo: string } | null }[] }[];
}
/** A mídia do exercício vira a rota de download, nula quando a conta já não pode abrir a ficha. */
function comMidias<T extends FichaComMidias>(ficha: T, ativos?: Set<string>) {
  const abre = !ativos || ativos.has(ficha.vinculoId);
  return {
    ...ficha,
    versoes: ficha.versoes.map((versao) => ({
      ...versao,
      exercicios: versao.exercicios.map((exercicio) => ({
        ...exercicio,
        midia: exercicio.midia && {
          tipo: exercicio.midia.tipo,
          download: abre
            ? rota(`prescricoes/${ficha.id}/versoes/${versao.numero}/exercicios/${encodeURIComponent(exercicio.exercicioId)}/midia`)
            : null,
        },
      })),
    })),
  };
}
