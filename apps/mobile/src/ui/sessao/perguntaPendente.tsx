import { createContext } from 'react';

import { ConfirmDialog } from '../shared/components/ConfirmDialog';
import { useT } from '../shared/i18n';

/**
 * Diz se a aba Sessão ainda espera resposta sobre o treino que terminou (salvar como treino,
 * adicionar os avulsos). Começar outro treino descarta a pergunta, que não aparece de novo.
 */
export const PerguntaPendenteContext = createContext<() => boolean>(() => false);

export function AvisoPerguntaPendente({ onResponder, onComecar }: { onResponder: () => void; onComecar: () => void }) {
  const t = useT();
  return (
    <ConfirmDialog
      visible
      title={t('sessao.decisao.pendente.titulo')}
      message={t('sessao.decisao.pendente.mensagem')}
      confirmLabel={t('sessao.decisao.pendente.comecar')}
      cancelLabel={t('sessao.decisao.pendente.responder')}
      destructive
      onConfirm={onComecar}
      onCancel={onResponder}
    />
  );
}
