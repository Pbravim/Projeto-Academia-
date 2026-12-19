import type { AcessoRestrito } from './translations';

/**
 * Textos da transição do piloto para a oferta pública (#112): o participante do piloto ainda não
 * contratou a Assinatura profissional, então nada aqui fala em vencimento ou renovação. A
 * data-limite vem do servidor (`toleranciaFim`); o prazo em dias não é repetido aqui.
 */
export const transicaoPilotoText = {
  'pt-BR': {
    aviso: {
      'em-tolerancia': (limite: string) =>
        `O piloto terminou com o lançamento público. Contrate a Assinatura profissional até ${limite}: `
        + 'até lá você segue atendendo seus alunos atuais. Novos vínculos e uso de IA já exigem a assinatura.',
      'em-consulta': (limite: string) =>
        `Área profissional em modo de consulta desde ${limite}, fim do prazo de transição do piloto. Você lê os dados dos seus `
        + 'alunos e as conversas; mensagens, fichas e avaliações voltam quando a Assinatura profissional for ativada.',
    } satisfies Record<AcessoRestrito, (limite: string) => string>,
    motivoConvite: {
      'em-tolerancia': 'Novos convites exigem a contratação da Assinatura profissional.',
      'em-consulta': 'Convites suspensos: a área profissional está em modo de consulta até a contratação da assinatura.',
    } satisfies Record<AcessoRestrito, string>,
    motivoFicha: 'Publicação de fichas suspensa: a área profissional está em modo de consulta até a contratação da assinatura.',
    motivoPlano: 'Propostas de plano suspensas: a área profissional está em modo de consulta até a contratação da assinatura.',
  },
  'en-US': {
    aviso: {
      'em-tolerancia': (limite: string) =>
        `The pilot ended with the public launch. Subscribe to the Professional subscription by ${limite}: `
        + 'until then you can keep serving your current students. New students and AI features already require the subscription.',
      'em-consulta': (limite: string) =>
        `Professional area is read-only since ${limite}, the end of the pilot transition period. You can read your students' data `
        + 'and conversations; messages, workout plans and assessments return once the Professional subscription is active.',
    } satisfies Record<AcessoRestrito, (limite: string) => string>,
    motivoConvite: {
      'em-tolerancia': 'New invitations require the Professional subscription.',
      'em-consulta': 'Invitations suspended: the professional area is read-only until you subscribe.',
    } satisfies Record<AcessoRestrito, string>,
    motivoFicha: 'Publishing suspended: the professional area is read-only until you subscribe.',
    motivoPlano: 'Plan proposals suspended: the professional area is read-only until you subscribe.',
  },
};
