import { ConfirmDialog } from '../../shared/components/ConfirmDialog';
import { useT } from '../../shared/i18n';

/** O que foi digitado e não salvo fica de fora: a pessoa decide se segue assim. */
export function AvisoNaoSalvo({ mensagem, onContinuar, onVoltar }: {
  mensagem: string;
  onContinuar: () => void;
  onVoltar: () => void;
}) {
  const t = useT();
  return (
    <ConfirmDialog
      visible
      title={t('treinos.naoSalvo.titulo')}
      message={t(mensagem)}
      confirmLabel={t('treinos.naoSalvo.continuar')}
      cancelLabel={t('treinos.naoSalvo.voltar')}
      onConfirm={onContinuar}
      onCancel={onVoltar}
    />
  );
}

/** Um link chegou com trabalho em andamento. */
export function PerguntaDoLink({ onAbrir, onFicar }: { onAbrir: () => void; onFicar: () => void }) {
  const t = useT();
  return (
    <ConfirmDialog
      visible
      title={t('treinos.codigo.link.titulo')}
      message={t('treinos.codigo.link.mensagem')}
      confirmLabel={t('treinos.codigo.link.abrir')}
      cancelLabel={t('treinos.codigo.link.ficar')}
      destructive
      onConfirm={onAbrir}
      onCancel={onFicar}
    />
  );
}
