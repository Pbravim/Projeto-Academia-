import type { ContaPerfilDependencies } from '../../perfil/components/BackupSyncSection';
import { ContaAccessForm } from '../../perfil/components/ContaAccessForm';
import { useBackupSync } from '../../perfil/hooks/useBackupSync';

/** O mesmo acesso à conta do Perfil e do convite, dentro da importação por código. */
export function EntrarNaContaParaCodigo({ backup }: { backup: ContaPerfilDependencies }) {
  const conta = useBackupSync(backup, false);
  if (!conta.ready || conta.authenticated) return null;
  return <ContaAccessForm {...conta} />;
}
