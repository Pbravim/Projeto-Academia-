import type { AcessoAssinaturaProfissional, EstadoAssinaturaProfissional, PeriodicidadeAssinaturaProfissional } from '@academia/contracts';

/** Estados da assinatura vencida que a área profissional precisa avisar. */
export type AcessoRestrito = Exclude<AcessoAssinaturaProfissional, 'vigente'>;

// Nenhum preço, prazo ou número de vagas aparece aqui: tudo vem da oferta que o servidor devolve.
export const assinaturaText = {
  'pt-BR': {
    titulo: 'Assinatura profissional',
    carregando: 'Consultando assinatura…',
    erro: 'Não foi possível consultar a assinatura. Verifique sua conexão e tente novamente.',
    tentar: 'Tentar novamente',
    estado: {
      'sem-assinatura': 'Nenhuma assinatura ativa nesta conta.',
      ativa: 'Assinatura ativa.',
      cancelada: 'Renovação cancelada. O acesso continua até o fim da vigência.',
      expirada: 'Assinatura expirada.',
    } satisfies Record<EstadoAssinaturaProfissional, string>,
    vigencia: (inicio: string | null, fim: string) => inicio ? `Vigência: ${inicio} a ${fim}` : `Vigência até ${fim}`,
    expirouEm: (fim: string) => `Vigência encerrada em ${fim}`,
    capacidade: (ativos: number, limite: number) => `Alunos ativos: ${ativos} de ${limite} ${limite === 1 ? 'vaga' : 'vagas'}`,
    vinculosEmConsulta: (quantos: number) => `${quantos} ${quantos === 1 ? 'vínculo está' : 'vínculos estão'} em modo de consulta e não ${quantos === 1 ? 'ocupa' : 'ocupam'} vaga.`,
    capacidadeTotal: (total: number) => `Capacidade total da assinatura: ${total} ${total === 1 ? 'vaga' : 'vagas'}`,
    blocosAdicionais: (blocos: number) => `Blocos adicionais vigentes: ${blocos}`,
    periodo: { mensal: 'por mês' } satisfies Record<PeriodicidadeAssinaturaProfissional, string>,
    ofertaAssinatura: (preco: string, periodo: string, vagas: number) =>
      `Assinatura profissional: ${preco} ${periodo}, com ${vagas} ${vagas === 1 ? 'vaga' : 'vagas'} de alunos ativos.`,
    ofertaAdicional: (preco: string, periodo: string, vagas: number) =>
      `Bloco adicional de ${vagas} ${vagas === 1 ? 'vaga' : 'vagas'}: ${preco} ${periodo}.`,
    restaurar: 'Restaurar acesso',
    restaurando: 'Restaurando acesso…',
    restaurado: 'Acesso restaurado.',
    nadaARestaurar: 'Nenhuma assinatura vigente foi encontrada para esta conta.',
    erroRestaurar: 'Não foi possível restaurar agora. Tente novamente em instantes.',
    // A data-limite vem do servidor (`toleranciaFim`); o prazo em dias não é repetido aqui.
    aviso: {
      'em-tolerancia': (limite: string) =>
        `Prazo de tolerância: você ainda atende seus alunos atuais até ${limite}. Novos vínculos e uso de IA exigem a renovação.`,
      'em-consulta': (limite: string) =>
        `Área profissional em modo de consulta desde ${limite}. Você lê os dados dos seus alunos e as conversas; `
        + 'mensagens, fichas e avaliações voltam com a renovação.',
    } satisfies Record<AcessoRestrito, (limite: string) => string>,
    acaoConvite: 'Convidar aluno',
    acaoFicha: 'Publicar ficha',
    motivoConvite: {
      'em-tolerancia': 'Novos convites exigem a renovação da assinatura.',
      'em-consulta': 'Convites suspensos: a área profissional está em modo de consulta até a renovação.',
    } satisfies Record<AcessoRestrito, string>,
    motivoFicha: 'Publicação de fichas suspensa: a área profissional está em modo de consulta até a renovação.',
    acaoPlano: 'Propor plano semanal',
    motivoPlano: 'Propostas de plano suspensas: a área profissional está em modo de consulta até a renovação.',
    acessoNaoConfirmado: 'Não foi possível confirmar a situação da assinatura. As ações seguem disponíveis, mas o servidor pode recusá-las; tente consultar de novo.',
  },
  'en-US': {
    titulo: 'Professional subscription',
    carregando: 'Checking subscription…',
    erro: 'Could not check the subscription. Check your connection and try again.',
    tentar: 'Try again',
    estado: {
      'sem-assinatura': 'No active subscription on this account.',
      ativa: 'Subscription active.',
      cancelada: 'Renewal canceled. Access continues until the end of the current term.',
      expirada: 'Subscription expired.',
    } satisfies Record<EstadoAssinaturaProfissional, string>,
    vigencia: (inicio: string | null, fim: string) => inicio ? `Term: ${inicio} to ${fim}` : `Valid until ${fim}`,
    expirouEm: (fim: string) => `Term ended on ${fim}`,
    capacidade: (ativos: number, limite: number) => `Active students: ${ativos} of ${limite} ${limite === 1 ? 'slot' : 'slots'}`,
    vinculosEmConsulta: (quantos: number) => `${quantos} ${quantos === 1 ? 'relationship is' : 'relationships are'} read-only and ${quantos === 1 ? 'does' : 'do'} not take a slot.`,
    capacidadeTotal: (total: number) => `Total subscription capacity: ${total} ${total === 1 ? 'slot' : 'slots'}`,
    blocosAdicionais: (blocos: number) => `Active additional blocks: ${blocos}`,
    periodo: { mensal: 'per month' } satisfies Record<PeriodicidadeAssinaturaProfissional, string>,
    ofertaAssinatura: (preco: string, periodo: string, vagas: number) =>
      `Professional subscription: ${preco} ${periodo}, with ${vagas} active student ${vagas === 1 ? 'slot' : 'slots'}.`,
    ofertaAdicional: (preco: string, periodo: string, vagas: number) =>
      `Additional block of ${vagas} ${vagas === 1 ? 'slot' : 'slots'}: ${preco} ${periodo}.`,
    restaurar: 'Restore access',
    restaurando: 'Restoring access…',
    restaurado: 'Access restored.',
    nadaARestaurar: 'No current subscription was found for this account.',
    erroRestaurar: 'Could not restore right now. Try again in a moment.',
    aviso: {
      'em-tolerancia': (limite: string) =>
        `Grace period: you can still serve your current students until ${limite}. New students and AI features require renewal.`,
      'em-consulta': (limite: string) =>
        `Professional area is read-only since ${limite}. You can read your students' data and conversations; `
        + 'messages, workout plans and assessments return when you renew.',
    } satisfies Record<AcessoRestrito, (limite: string) => string>,
    acaoConvite: 'Invite student',
    acaoFicha: 'Publish workout plan',
    motivoConvite: {
      'em-tolerancia': 'New invitations require renewing the subscription.',
      'em-consulta': 'Invitations suspended: the professional area is read-only until you renew.',
    } satisfies Record<AcessoRestrito, string>,
    motivoFicha: 'Publishing suspended: the professional area is read-only until you renew.',
    acaoPlano: 'Propose weekly plan',
    motivoPlano: 'Plan proposals suspended: the professional area is read-only until you renew.',
    acessoNaoConfirmado: 'Could not confirm the subscription status. Actions remain available, but the server may refuse them; try checking again.',
  },
};
