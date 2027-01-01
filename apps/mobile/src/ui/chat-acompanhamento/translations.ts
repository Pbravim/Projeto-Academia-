import type { PaginaConversaAcompanhamento, PapelNoVinculo } from '@academia/contracts';

export const chatText = {
  'pt-BR': {
    abrir: 'Abrir conversa', historico: 'Ler histórico', fechar: 'Voltar aos vínculos',
    carregar: 'Consultando conversa…', atualizar: 'Atualizar conversa', anteriores: 'Carregar mensagens anteriores',
    erroConsulta: 'Não foi possível carregar a conversa. Verifique a conexão e tente de novo.',
    indisponivel: 'Esta conversa está indisponível para sua conta.',
    vazia: 'Nenhuma mensagem ainda.', vaziaDica: 'Escreva a primeira mensagem no campo abaixo.', tentar: 'Tentar novamente',
    hoje: 'Hoje', ontem: 'Ontem', novas: 'Novas mensagens', anexar: 'Anexar arquivo',
    acoes: 'Ações da mensagem', copiar: 'Copiar ou enviar', fecharAcoes: 'Fechar', dicaAcoes: 'Toque e segure para ver as ações',
    erroAtualizar: 'Não foi possível atualizar a conversa. As mensagens já carregadas continuam aqui.',
    somenteLeitura: 'Histórico disponível somente para leitura.',
    somenteLeituraAssinatura: {
      personal: 'Assinatura profissional em modo de consulta: você lê a conversa, e o envio de mensagens volta com a renovação.',
      aluno: 'Conversa em modo de consulta: o envio de mensagens está suspenso por enquanto. O histórico segue disponível para leitura.',
    },
    // Participante do piloto que ainda não contratou (#112): fala em contratar, não em renovar. Só o personal recebe.
    somenteLeituraVinculoEmConsulta: 'Vínculo em modo de consulta: o limite de alunos ativos foi reduzido. Você lê a conversa, e o envio de mensagens volta quando abrir vaga.',
    somenteLeituraTransicaoPiloto: 'Área profissional em modo de consulta: você lê a conversa, e o envio de mensagens volta quando você contratar a Assinatura profissional.',
    mensagem: 'Mensagem', enviar: 'Enviar mensagem', enviando: 'Enviando mensagem…',
    erroEnvio: 'Não foi possível confirmar o envio.', reenviar: 'Tentar enviar novamente', descartar: 'Descartar tentativa',
    esperaEnvio: 'Aguarde: a mensagem anterior ainda está sendo enviada.',
    esperaEscolha: 'A mensagem anterior não foi confirmada. Reenvie ou descarte para enviar esta.',
    voce: 'Você', aluno: 'Aluno', personal: 'Personal',
    removida: 'Mensagem removida', remover: 'Remover para todos', confirmarRemocao: 'Remover esta mensagem para todos?', confirmar: 'Remover mensagem', cancelar: 'Cancelar', erroRemocao: 'Não foi possível remover a mensagem.',
    notificacoesDesativadas: 'Notificações não ativadas neste dispositivo.',
    prazoRemocaoVencido: 'O prazo para remover esta mensagem terminou.',
    preservadas: 'Históricos preservados', semNome: 'Personal', inicio: 'Início',
    semHistoricos: 'Nenhum histórico adicional.', erroHistoricos: 'Não foi possível consultar os históricos.',
    anexarFoto: 'Anexar foto', anexarPdf: 'Anexar PDF', foto: 'Foto', pdf: 'Documento PDF',
    enviandoAnexo: 'Enviando arquivo', erroEnvioAnexo: 'Não foi possível confirmar o envio do arquivo.',
    reenviarAnexo: 'Tentar enviar o arquivo novamente', descartarAnexo: 'Descartar arquivo',
    anexoTipo: 'Escolha uma foto JPEG ou PNG, ou um PDF.', anexoTamanho: 'O arquivo precisa ter até 20 MB.',
    anexoRecusado: 'O arquivo foi recusado. Escolha uma foto JPEG/PNG ou um PDF válido de até 20 MB.',
    anexoSelecao: 'Não foi possível ler o arquivo escolhido.',
    abrirFoto: 'Abrir foto', abrirPdf: 'Abrir PDF', fecharFoto: 'Fechar foto', abrindoAnexo: 'Abrindo anexo…',
    erroAnexo: 'Não foi possível abrir o anexo. Verifique a conexão e tente de novo.', repetirAnexo: 'Tentar abrir novamente',
  },
  'en-US': {
    abrir: 'Open conversation', historico: 'Read history', fechar: 'Back to relationships',
    carregar: 'Loading conversation…', atualizar: 'Refresh conversation', anteriores: 'Load earlier messages',
    erroConsulta: 'Could not load the conversation. Check your connection and try again.',
    indisponivel: 'This conversation is unavailable for your account.',
    vazia: 'No messages yet.', vaziaDica: 'Write the first message in the field below.', tentar: 'Try again',
    hoje: 'Today', ontem: 'Yesterday', novas: 'New messages', anexar: 'Attach file',
    acoes: 'Message actions', copiar: 'Copy or share', fecharAcoes: 'Close', dicaAcoes: 'Touch and hold to see the actions',
    erroAtualizar: 'Could not refresh the conversation. The messages already loaded are still here.',
    somenteLeitura: 'Conversation history is read-only.',
    somenteLeituraAssinatura: {
      personal: 'Professional subscription is read-only: you can read the conversation, and sending returns when you renew.',
      aluno: 'Conversation is read-only: sending messages is suspended for now. The history remains available.',
    },
    somenteLeituraVinculoEmConsulta: 'Read-only relationship: the active client limit was reduced. You can read the conversation, and sending returns when a slot opens.',
    somenteLeituraTransicaoPiloto: 'Professional area is read-only: you can read the conversation, and sending returns once you subscribe to the Professional subscription.',
    mensagem: 'Message', enviar: 'Send message', enviando: 'Sending message…',
    erroEnvio: 'Could not confirm delivery.', reenviar: 'Try sending again', descartar: 'Discard attempt',
    esperaEnvio: 'Please wait: the previous message is still being sent.',
    esperaEscolha: 'The previous message was not confirmed. Resend or discard it to send this one.',
    voce: 'You', aluno: 'Student', personal: 'Trainer',
    removida: 'Message removed', remover: 'Remove for everyone', confirmarRemocao: 'Remove this message for everyone?', confirmar: 'Remove message', cancelar: 'Cancel', erroRemocao: 'Could not remove the message.',
    notificacoesDesativadas: 'Notifications are not enabled on this device.',
    prazoRemocaoVencido: 'The time limit to remove this message has passed.',
    preservadas: 'Saved histories', semNome: 'Trainer', inicio: 'Started',
    semHistoricos: 'No additional history.', erroHistoricos: 'Could not load conversation histories.',
    anexarFoto: 'Attach photo', anexarPdf: 'Attach PDF', foto: 'Photo', pdf: 'PDF document',
    enviandoAnexo: 'Sending file', erroEnvioAnexo: 'Could not confirm the file upload.',
    reenviarAnexo: 'Try sending the file again', descartarAnexo: 'Discard file',
    anexoTipo: 'Choose a JPEG or PNG photo, or a PDF.', anexoTamanho: 'The file must be 20 MB or smaller.',
    anexoRecusado: 'The file was rejected. Choose a valid JPEG/PNG photo or PDF up to 20 MB.',
    anexoSelecao: 'Could not read the selected file.',
    abrirFoto: 'Open photo', abrirPdf: 'Open PDF', fecharFoto: 'Close photo', abrindoAnexo: 'Opening attachment…',
    erroAnexo: 'Could not open the attachment. Check your connection and try again.', repetirAnexo: 'Try opening again',
  },
} as const;

type TextoChat = (typeof chatText)[keyof typeof chatText];

/**
 * Aviso da conversa só para leitura. O motivo da transição do piloto só chega ao personal; para
 * qualquer outro motivo vale o texto do papel, e o do aluno é sempre o neutro.
 */
export function textoSomenteLeitura(
  text: TextoChat, papel: PapelNoVinculo, motivo: PaginaConversaAcompanhamento['motivoSomenteLeitura'], vinculoEmConsulta?: true,
): string {
  // Só o personal recebe `vinculoEmConsulta` (redução do limite de alunos ativos, #111).
  if (vinculoEmConsulta) return text.somenteLeituraVinculoEmConsulta;
  if (!motivo) return text.somenteLeitura;
  if (papel === 'personal' && motivo === 'TRANSICAO_PILOTO_EM_CONSULTA') return text.somenteLeituraTransicaoPiloto;
  return text.somenteLeituraAssinatura[papel];
}
