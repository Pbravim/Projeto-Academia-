import { useT } from '../i18n';

import { ConfirmDialog } from './ConfirmDialog';

/** "Sair sem salvar?" — montar só enquanto a pergunta estiver aberta. */
export function ConfirmarSaida({ onSair, onFicar }: { onSair: () => void; onFicar: () => void }) {
  const t = useT();
  return (
    <ConfirmDialog
      visible
      title={t('common.sairSemSalvarTitulo')}
      message={t('common.sairSemSalvarMensagem')}
      confirmLabel={t('common.sairSemSalvarConfirmar')}
      cancelLabel={t('common.continuarEditando')}
      destructive
      onConfirm={onSair}
      onCancel={onFicar}
    />
  );
}
