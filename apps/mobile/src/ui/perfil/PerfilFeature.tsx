import { useState } from 'react';

import type { ExportarBancoUseCase } from '../../application/dashboard/use-cases/ExportarBancoUseCase';
import type { ExportarHistoricoUseCase } from '../../application/dashboard/use-cases/ExportarHistoricoUseCase';
import type { GetDashboardStatsUseCase } from '../../application/dashboard/use-cases/GetDashboardStatsUseCase';
import type { ImportarBancoUseCase } from '../../application/dashboard/use-cases/ImportarBancoUseCase';
import type { ResetHistoricoUseCase } from '../../application/dashboard/use-cases/ResetHistoricoUseCase';
import type { AppLogger } from '../../infrastructure/logging/AppLogger';
import type { MedidasDependencies } from '../medidas/MedidasCard';
import type { PesoControllerDependencies } from '../peso/hooks/usePesoController';
import { usePesoController } from '../peso/hooks/usePesoController';
import { ConfirmDialog } from '../shared/components/ConfirmDialog';
import { ExportFormatDialog } from '../shared/components/ExportFormatDialog';
import { useExportarHistorico } from '../shared/hooks/useExportarHistorico';
import { useT } from '../shared/i18n';

import { BackupSyncSection, type ContaPerfilDependencies } from './components/BackupSyncSection';
import { useContaConectada } from './hooks/useContaConectada';
import { usePerfilController } from './hooks/usePerfilController';
import { useStatsController } from './hooks/useStatsController';
import { PerfilScreen } from './screens/PerfilScreen';

export interface PerfilDependencies {
  peso: PesoControllerDependencies;
  getDashboardStats: GetDashboardStatsUseCase;
  exportarHistorico: ExportarHistoricoUseCase;
  exportarBanco: ExportarBancoUseCase;
  importarBanco: ImportarBancoUseCase;
  resetHistorico: ResetHistoricoUseCase;
  logger: AppLogger;
  backup: ContaPerfilDependencies;
  /** Ausente = perfil sem o cartão de medidas corporais. */
  medidas?: MedidasDependencies;
}

interface PerfilFeatureProps {
  dependencies: PerfilDependencies;
  onNameChange?: (name: string) => void;
  onPhotoChange?: (uri: string | null) => void;
  /** Muda de valor a cada pedido de abrir a seção de peso. */
  abrirPesoSinal?: number;
}

export function PerfilFeature({ dependencies, onNameChange, onPhotoChange, abrirPesoSinal }: PerfilFeatureProps) {
  const t = useT();
  const peso = usePesoController(dependencies.peso);
  const perfil = usePerfilController(onNameChange, onPhotoChange);
  const statsState = useStatsController(dependencies.getDashboardStats, dependencies.peso.aoMudarConta);
  const contaConectada = useContaConectada(dependencies.backup?.session);

  const [isResetting, setIsResetting] = useState(false);
  const [isBackingUp, setIsBackingUp] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [confirmImportVisible, setConfirmImportVisible] = useState(false);
  const [infoDialog, setInfoDialog] = useState<{ title: string; message: string } | null>(null);

  const exp = useExportarHistorico({
    exportarHistorico: dependencies.exportarHistorico,
    logger: dependencies.logger,
    onError: (e) =>
      setInfoDialog({ title: t('common.error'), message: e instanceof Error ? e.message : t('perfil.dialogs.erroExportar') }),
  });

  const onReset = async () => {
    setIsResetting(true);
    try {
      await dependencies.resetHistorico.execute();
    } catch (e) {
      dependencies.logger.error('perfil.reset', e);
      // Sem o diálogo o usuário acreditava que o histórico tinha sido apagado.
      setInfoDialog({ title: t('common.error'), message: e instanceof Error ? e.message : t('perfil.dialogs.erroReset') });
    } finally {
      setIsResetting(false);
    }
  };

  const onBackup = async () => {
    setIsBackingUp(true);
    try {
      await dependencies.exportarBanco.execute();
    } catch (e) {
      dependencies.logger.error('perfil.backup', e);
      setInfoDialog({ title: t('common.error'), message: e instanceof Error ? e.message : t('perfil.dialogs.erroBackup') });
    } finally {
      setIsBackingUp(false);
    }
  };

  const onImport = async () => {
    setIsImporting(true);
    try {
      const result = await dependencies.importarBanco.execute();
      if (result.status === 'imported') {
        setInfoDialog({
          title: t('perfil.dialogs.backupRestauradoTitle'),
          message: t('perfil.dialogs.backupRestauradoMessage'),
        });
      }
    } catch (e) {
      dependencies.logger.error('perfil.importar', e);
      setInfoDialog({ title: t('common.error'), message: e instanceof Error ? e.message : t('perfil.dialogs.erroImportar') });
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <>
      <PerfilScreen
        perfil={perfil}
        peso={peso}
        abrirPesoSinal={abrirPesoSinal}
        statsState={statsState}
        isExporting={exp.isExporting}
        isResetting={isResetting}
        isBackingUp={isBackingUp}
        isImporting={isImporting}
        onExportar={async () => exp.abrir()}
        onReset={onReset}
        onBackup={onBackup}
        onImport={() => setConfirmImportVisible(true)}
        backupSection={<BackupSyncSection backup={dependencies.backup} />}
        semBackup={contaConectada === false}
        medidas={dependencies.medidas}
      />

      <ExportFormatDialog
        visible={exp.formatoVisible}
        onSelect={(formato) => { void exp.exportar(formato); }}
        onClose={exp.fechar}
      />

      <ConfirmDialog
        visible={confirmImportVisible}
        title={t('perfil.dialogs.confirmImportTitle')}
        message={t('perfil.dialogs.confirmImportMessage')}
        confirmLabel={t('perfil.dialogs.confirmImportLabel')}
        cancelLabel={t('common.cancel')}
        destructive
        onConfirm={() => {
          setConfirmImportVisible(false);
          void onImport();
        }}
        onCancel={() => setConfirmImportVisible(false)}
      />

      <ConfirmDialog
        visible={infoDialog !== null}
        title={infoDialog?.title ?? ''}
        message={infoDialog?.message ?? ''}
        confirmLabel={t('common.ok')}
        hideCancel
        onConfirm={() => setInfoDialog(null)}
        onCancel={() => setInfoDialog(null)}
      />
    </>
  );
}
