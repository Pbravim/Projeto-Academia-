import type { EstadoAssinaturaProfissional, PeriodicidadeAssinaturaProfissional } from '@academia/contracts';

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
  },
};
