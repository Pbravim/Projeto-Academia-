import { type ReactNode, useEffect, useRef, useState } from 'react';
import { BackHandler } from 'react-native';

import type { TreinoPrimitives } from '../../domain/treinos/entities/Treino';
import { useTabActive } from '../shared/tabActivity';

import type { LinkDeTreino } from './codigo/EntradaLinkTreino';
import type { CodigosTreinoDaAba } from './codigo/tipos';
import type { UseImportarTreinoControllerDependencies } from './hooks/useImportarTreinoController';
import { useImportarTreinoController } from './hooks/useImportarTreinoController';
import type { PlanoControllerDependencies } from './hooks/usePlanoController';
import { usePlanoController } from './hooks/usePlanoController';
import type { TreinoDetailControllerDependencies } from './hooks/useTreinoDetailController';
import { useTreinoDetailController } from './hooks/useTreinoDetailController';
import type { TreinoListControllerDependencies } from './hooks/useTreinoListController';
import { useTreinoListController } from './hooks/useTreinoListController';
import { ImportarTreinoScreen } from './screens/ImportarTreinoScreen';
import { TreinoDetailScreen } from './screens/TreinoDetailScreen';
import { TreinoListScreen } from './screens/TreinoListScreen';
import { semCiclo, type UsoDoCiclo } from './cicloDaAba';

export interface TreinoFeatureDependencies {
  list: TreinoListControllerDependencies & UseImportarTreinoControllerDependencies;
  detail: TreinoDetailControllerDependencies;
  plano: PlanoControllerDependencies;
}

interface Props {
  dependencies: TreinoFeatureDependencies;
  onGoToSessao: () => void;
  fichasRecebidas?: ReactNode;
  onAbrirFichaPlanejada?: (id: string) => void;
  /** Hook do plano em blocos (periodização), injetado por quem monta o app. */
  useCiclo?: UsoDoCiclo;
  /** Compartilhar e receber treino por código. */
  codigos?: CodigosTreinoDaAba;
  /** Link de treino aberto e ainda não atendido. */
  linkDeTreino?: LinkDeTreino;
  consumirLinkDeTreino?: () => void;
}

export function TreinoFeature({
  dependencies, onGoToSessao, fichasRecebidas, onAbrirFichaPlanejada, useCiclo = semCiclo,
  codigos, linkDeTreino, consumirLinkDeTreino,
}: Props) {
  const [selectedTreino, setSelectedTreino] = useState<TreinoPrimitives | null>(null);
  const [importando, setImportando] = useState(false);
  const [linkAtendido, setLinkAtendido] = useState<LinkDeTreino>();

  // Race P3 (rodada 3): criar treino e trocar de aba durante o submit fazia a
  // aba escondida (keep-alive) navegar sozinha para o editor — ao voltar, o
  // usuário caía no detalhe sem ter pedido. Só navega se a aba está visível.
  const isTabActive = useTabActive();
  const isTabActiveRef = useRef(isTabActive);
  useEffect(() => { isTabActiveRef.current = isTabActive; }, [isTabActive]);
  const selectTreinoSeVisivel = (treino: TreinoPrimitives) => {
    if (isTabActiveRef.current) setSelectedTreino(treino);
  };

  const planoController = usePlanoController(dependencies.plano);
  const listController = useTreinoListController(dependencies.list, selectTreinoSeVisivel, planoController.reload);
  const ciclo = useCiclo(() => { void planoController.reload(); }, isTabActive);
  const editandoPlano = ciclo?.editorAberto ?? false;

  // Closing the detail view (back button, hardware back, or after saving) returns to the
  // list. Reload so edits made in the detail screen are reflected instead of showing stale data.
  const closeDetail = () => {
    setSelectedTreino(null);
    void listController.reload();
    void planoController.reload();
  };

  const onImportado = (treino: TreinoPrimitives) => {
    setImportando(false);
    void listController.reload();
    void planoController.reload();
    selectTreinoSeVisivel(treino);
  };

  // Link de treino: abre a importação com o código; salvar continua pedindo a confirmação.
  useEffect(() => {
    if (!linkDeTreino) return;
    if (selectedTreino) closeDetail();
    setLinkAtendido(linkDeTreino);
    setImportando(true);
    consumirLinkDeTreino?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só um link novo abre a importação
  }, [linkDeTreino]);

  useEffect(() => {
    if (!selectedTreino && !importando && !editandoPlano) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (editandoPlano) {
        ciclo?.fecharEditor();
      } else if (importando) {
        setImportando(false);
      } else {
        closeDetail();
      }
      return true;
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- closeDetail é recriada a cada render; o listener deve ser (re)registrado só quando o treino selecionado/importando muda
  }, [selectedTreino, importando, editandoPlano]);

  if (ciclo && editandoPlano) {
    return <>{ciclo.renderEditor(listController.treinos.filter((tr) => !tr.arquivado))}</>;
  }

  if (importando) {
    return (
      <ImportarTreinoView
        key={linkAtendido?.id ?? 0}
        codigos={codigos}
        codigoInicial={linkAtendido?.codigo}
        dependencies={dependencies.list}
        onImportado={onImportado}
        onCancelar={() => setImportando(false)}
      />
    );
  }

  if (selectedTreino) {
    return (
      <TreinoDetailView
        treino={selectedTreino}
        dependencies={dependencies.detail}
        onBack={closeDetail}
        onGoToSessao={onGoToSessao}
        codigos={codigos}
      />
    );
  }

  return <TreinoListScreen {...listController} plano={planoController} fichasRecebidas={fichasRecebidas}
    onAbrirFichaPlanejada={onAbrirFichaPlanejada} onImportar={() => { setLinkAtendido(undefined); setImportando(true); }}
    resumoCiclo={ciclo?.resumo ?? null} onEditarPlano={ciclo?.abrirEditor} />;
}

interface ImportarTreinoViewProps {
  dependencies: UseImportarTreinoControllerDependencies;
  onImportado: (treino: TreinoPrimitives) => void;
  onCancelar: () => void;
  codigos?: CodigosTreinoDaAba;
  codigoInicial?: string;
}

function ImportarTreinoView({ dependencies, onImportado, onCancelar, codigos, codigoInicial }: ImportarTreinoViewProps) {
  const controller = useImportarTreinoController(dependencies, onImportado);
  return (
    <ImportarTreinoScreen
      {...controller}
      onCancelar={onCancelar}
      campoCodigo={codigos?.campo(controller.analisarDocumento, codigoInicial)}
    />
  );
}

interface TreinoDetailViewProps {
  treino: TreinoPrimitives;
  dependencies: TreinoDetailControllerDependencies;
  onBack: () => void;
  onGoToSessao: () => void;
  codigos?: CodigosTreinoDaAba;
}

function TreinoDetailView({ treino, dependencies, onBack, onGoToSessao, codigos }: TreinoDetailViewProps) {
  const controller = useTreinoDetailController(treino, dependencies, onBack, onGoToSessao);
  return (
    <TreinoDetailScreen
      {...controller}
      acaoDeCompartilhar={codigos?.compartilhar(treino.id)}
    />
  );
}
