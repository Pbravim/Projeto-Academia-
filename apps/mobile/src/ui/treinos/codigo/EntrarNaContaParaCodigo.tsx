import type { ContaPerfilDependencies } from '../../perfil/components/BackupSyncSection';
import { ContaAccessForm } from '../../perfil/components/ContaAccessForm';
import { useBackupSync } from '../../perfil/hooks/useBackupSync';

/** O mesmo acesso à conta do Perfil e do convite, dentro da importação por código. */
export function EntrarNaContaParaCodigo({ backup, sessaoRecusada = false }: {
  backup: ContaPerfilDependencies;
  sessaoRecusada?: boolean;
}) {
  const conta = useBackupSync(backup, false);
  if (!conta.ready || (conta.authenticated && !sessaoRecusada)) return null;
  return <ContaAccessForm {...conta} />;
}
