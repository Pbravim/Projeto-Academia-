import type { MotivoRecusaCotaProfissionalIa } from '@academia/contracts';

// Nenhuma quantidade de créditos aparece aqui: o total e o saldo vêm do servidor.
export const cotaIaText = {
  'pt-BR': {
    titulo: 'Créditos de IA',
    carregando: 'Consultando créditos de IA…',
    erro: 'Não foi possível consultar os créditos de IA. Verifique sua conexão e tente novamente.',
    tentar: 'Tentar novamente',
    saldo: (saldo: number, total: number) =>
      `${saldo} de ${total} ${total === 1 ? 'crédito disponível' : 'créditos disponíveis'} neste período.`,
    uso: 'Cada geração ou avaliação de treino com IA concluída usa um crédito.',
    renovaEm: (data: string) => `A cota renova em ${data}. Créditos não usados não passam para o período seguinte.`,
    valeAte: (data: string) => `Renovação cancelada: os créditos valem até ${data}.`,
    recusa: {
      'sem-assinatura-vigente': 'O uso de IA para seus alunos exige assinatura profissional vigente.',
      'sem-credito': 'Os créditos deste período acabaram.',
    } satisfies Record<MotivoRecusaCotaProfissionalIa, string>,
  },
  'en-US': {
    titulo: 'AI credits',
    carregando: 'Checking AI credits…',
    erro: 'Could not check your AI credits. Check your connection and try again.',
    tentar: 'Try again',
    saldo: (saldo: number, total: number) =>
      `${saldo} of ${total} ${total === 1 ? 'credit' : 'credits'} available in this period.`,
    uso: 'Each completed AI workout generation or review uses one credit.',
    renovaEm: (data: string) => `Your allowance renews on ${data}. Unused credits do not carry over to the next period.`,
    valeAte: (data: string) => `Renewal canceled: your credits are valid until ${data}.`,
    recusa: {
      'sem-assinatura-vigente': 'Using AI for your students requires a current professional subscription.',
      'sem-credito': 'You have used all the credits for this period.',
    } satisfies Record<MotivoRecusaCotaProfissionalIa, string>,
  },
};
