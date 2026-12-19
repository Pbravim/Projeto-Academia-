import type { CodigoEscolhaVinculosAtivos } from '@academia/contracts';

const vagas = (n: number) => `${n} ${n === 1 ? 'vaga' : 'vagas'}`;
const slots = (n: number) => `${n} ${n === 1 ? 'slot' : 'slots'}`;

// Nenhum limite, prazo ou número de vagas aparece aqui: tudo vem do que o servidor devolve.
export const reducaoCapacidadeText = {
  'pt-BR': {
    titulo: 'Limite de alunos ativos',
    semNome: 'Aluno sem nome',
    emConsulta: (quantidade: number, limite: number) => (quantidade === 1
      ? `1 vínculo está em modo de consulta porque o limite caiu para ${vagas(limite)}. Os dados continuam disponíveis para leitura.`
      : `${quantidade} vínculos estão em modo de consulta porque o limite caiu para ${vagas(limite)}. Os dados continuam disponíveis para leitura.`),
    prioridade: 'Quando abrir vaga, esses vínculos voltam a ficar ativos antes dos novos aceites em espera.',
    capacidadeFutura: (limite: number, data: string | null) => (data
      ? `Capacidade futura: ${vagas(limite)} a partir de ${data}.`
      : `Capacidade futura: ${vagas(limite)} na próxima renovação.`),
    semExcedente: 'Todos os vínculos ativos cabem no novo limite.',
    escolha: (limite: number) =>
      `Escolha até ${limite} ${limite === 1 ? 'vínculo' : 'vínculos'} para continuar ativos. Sem escolha, permanecem os mais antigos. Os demais passam para consulta, com os dados preservados.`,
    escolhidos: (quantidade: number, limite: number) => `Escolhidos: ${quantidade} de ${limite}`,
    continuaAtivo: 'Continua ativo',
    passaParaConsulta: 'Passa para consulta',
    situacaoEmConsulta: 'Em consulta',
    desde: (data: string) => `Vínculo desde ${data}`,
    salvar: 'Salvar escolha',
    salvando: 'Salvando escolha…',
    salva: 'Escolha salva.',
    erroSalvar: 'Não foi possível salvar a escolha. Tente novamente.',
    recusa: {
      ESCOLHA_ACIMA_DO_LIMITE: 'A escolha tem mais vínculos do que o novo limite permite.',
      ESCOLHA_COM_VINCULO_INVALIDO: 'Um dos vínculos escolhidos não está mais ativo. A lista foi atualizada.',
      ESCOLHA_SEM_REDUCAO_PROGRAMADA: 'Não há mais redução do limite programada. A lista foi atualizada.',
    } satisfies Record<CodigoEscolhaVinculosAtivos, string>,
  },
  'en-US': {
    titulo: 'Active client limit',
    semNome: 'Unnamed client',
    emConsulta: (quantidade: number, limite: number) => (quantidade === 1
      ? `1 link is in read-only mode because the limit dropped to ${slots(limite)}. Its data is still available to read.`
      : `${quantidade} links are in read-only mode because the limit dropped to ${slots(limite)}. Their data is still available to read.`),
    prioridade: 'When a slot opens, these links become active again before new accepted invites that are waiting.',
    capacidadeFutura: (limite: number, data: string | null) => (data
      ? `Future capacity: ${slots(limite)} starting ${data}.`
      : `Future capacity: ${slots(limite)} at the next renewal.`),
    semExcedente: 'All active links fit in the new limit.',
    escolha: (limite: number) =>
      `Choose up to ${limite} ${limite === 1 ? 'link' : 'links'} to stay active. With no choice, the oldest ones stay. The others become read-only, with their data preserved.`,
    escolhidos: (quantidade: number, limite: number) => `Chosen: ${quantidade} of ${limite}`,
    continuaAtivo: 'Stays active',
    passaParaConsulta: 'Becomes read-only',
    situacaoEmConsulta: 'Read-only',
    desde: (data: string) => `Linked since ${data}`,
    salvar: 'Save choice',
    salvando: 'Saving choice…',
    salva: 'Choice saved.',
    erroSalvar: 'Could not save the choice. Try again.',
    recusa: {
      ESCOLHA_ACIMA_DO_LIMITE: 'The choice has more links than the new limit allows.',
      ESCOLHA_COM_VINCULO_INVALIDO: 'One of the chosen links is no longer active. The list was refreshed.',
      ESCOLHA_SEM_REDUCAO_PROGRAMADA: 'There is no limit reduction scheduled anymore. The list was refreshed.',
    } satisfies Record<CodigoEscolhaVinculosAtivos, string>,
  },
};
