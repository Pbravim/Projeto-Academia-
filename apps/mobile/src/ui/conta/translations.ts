const ptBR = {
  exportar: 'Exportar meus dados da nuvem',
  exportarApoio: 'Um arquivo JSON com tudo o que o servidor guarda da sua conta. Fotos e anexos vêm como lista, sem as imagens.',
  tituloArquivo: 'Meus dados da nuvem',
  excluir: 'Excluir conta',
  avisoTitulo: 'Excluir a conta para sempre?',
  avisos: [
    'A conta e os dados dela no servidor são apagados na hora: treinos, histórico, peso, medidas, planos, mensagens e vínculos. Não há como desfazer.',
    'Se um personal acompanha você, ele perde o acesso a tudo, inclusive à conversa.',
    'Se você é personal, as fichas, os planos e as avaliações que publicou continuam com seus alunos, só com o seu nome. A conversa também fica com eles.',
    'Neste aparelho são apagados o histórico, o peso, as medidas e as fotos de progresso desta conta. Seus treinos, planos e exercícios, o nome e a foto do perfil não são separados por conta e continuam aqui.',
    'Uma assinatura feita na loja de aplicativos não é cancelada junto: cancele por lá antes.',
  ],
  guardeCopia: 'Quer guardar uma cópia? Volte e exporte seus dados antes.',
  senha: 'Senha atual',
  confirmar: 'Excluir minha conta',
  cancelar: 'Cancelar',
  excluida: 'Conta excluída. Os dados dela saíram do servidor e deste aparelho.',
  excluidaComPendencia: 'Conta excluída. Falta apagar os dados dela deste aparelho: feche e abra o app para terminar.',
  falhas: {
    exclusaoSemResposta: 'Sem resposta do servidor. A conta pode já ter sido excluída: tente de novo. Se o app pedir para entrar e a sua senha não funcionar mais, ela foi excluída.',
    exportacaoRepetida: 'Você já exportou várias vezes. Aguarde dez minutos e tente de novo.',
    compartilhar: 'Não foi possível abrir o compartilhamento neste aparelho.',
  },
};

const enUS: typeof ptBR = {
  exportar: 'Export my cloud data',
  exportarApoio: 'A JSON file with everything the server keeps about your account. Photos and attachments are listed, without the images.',
  tituloArquivo: 'My cloud data',
  excluir: 'Delete account',
  avisoTitulo: 'Delete your account for good?',
  avisos: [
    'The account and its data on the server are deleted right away: workouts, history, weight, measurements, plans, messages and trainer links. This cannot be undone.',
    'If a trainer follows you, they lose access to everything, including the conversation.',
    'If you are a trainer, the workouts, plans and assessments you published stay with your clients, showing only your name. The conversation stays with them too.',
    'On this device, the history, weight, measurements and progress photos of this account are deleted. Your workouts, plans and exercises, your profile name and photo are not kept per account and stay here.',
    'A subscription bought in the app store is not cancelled with the account: cancel it there first.',
  ],
  guardeCopia: 'Want to keep a copy? Go back and export your data first.',
  senha: 'Current password',
  confirmar: 'Delete my account',
  cancelar: 'Cancel',
  excluida: 'Account deleted. Its data is gone from the server and from this device.',
  excluidaComPendencia: 'Account deleted. Its data still has to be removed from this device: close and reopen the app to finish.',
  falhas: {
    exclusaoSemResposta: 'No response from the server. The account may already have been deleted: try again. If the app asks you to sign in and your password no longer works, it was deleted.',
    exportacaoRepetida: 'You have already exported several times. Wait ten minutes and try again.',
    compartilhar: 'We could not open sharing on this device.',
  },
};

export const contaText = { 'pt-BR': ptBR, 'en-US': enUS };
