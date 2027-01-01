import { type ReactNode, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BackHandler } from 'react-native';

import type { TreinoPrimitives } from '../../domain/treinos/entities/Treino';
import { useTabActive } from '../shared/tabActivity';
import { VoltarContext } from '../shared/voltar';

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
  /** Inicia a sessão do treino aberto e mostra a aba Sessão. */
  onComecarTreino?: (treinoId: string) => Promise<void>;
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
  dependencies, onGoToSessao, onComecarTreino, fichasRecebidas, onAbrirFichaPlanejada, useCiclo = semCiclo,
  codigos, linkDeTreino, consumirLinkDeTreino,
}: Props) {
  const [selectedTreino, setSelectedTreino] = useState<TreinoPrimitives | null>(null);
  const [importando, setImportando] = useState(false);
  const [linkAtendido, setLinkAtendido] = useState<LinkDeTreino>();
  const [linkEmEspera, setLinkEmEspera] = useState<LinkDeTreino>();
  // A tela aberta diz se há algo que se perderia ao sair dela.
  const pendencias = useRef<(() => boolean) | null>(null);
  const registrarPendencias = useCallback((tem: (() => boolean) | null) => { pendencias.current = tem; }, []);
  const temPendencias = useCallback(() => pendencias.current?.() ?? false, []);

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
  const abrirLink = (link: LinkDeTreino) => {
    setLinkEmEspera(undefined);
    if (editandoPlano) ciclo?.fecharEditor();
    if (selectedTreino) closeDetail();
    setLinkAtendido(link);
    setImportando(true);
  };
  useEffect(() => {
    if (!linkDeTreino) return;
    consumirLinkDeTreino?.();
    // Com o editor do plano aberto ou trabalho não salvo, só depois de a pessoa escolher.
    if (editandoPlano || temPendencias()) setLinkEmEspera(linkDeTreino);
    else abrirLink(linkDeTreino);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só um link novo abre a importação
  }, [linkDeTreino]);

  // Layout effect: registra ANTES do `useAndroidBack` da tela aberta, que fica
  // no topo da pilha (LIFO) — o detalhe salva o que foi digitado antes de sair.
  // Com a aba escondida não registra, senão consumiria o voltar da aba visível.
  // O editor do plano e a importação se põem na pilha e perguntam antes de descartar.
  const pilhaDeVoltar = useContext(VoltarContext);
  useLayoutEffect(() => {
    if (!isTabActive || (!selectedTreino && !importando && !editandoPlano)) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (pilhaDeVoltar?.fecharTopo()) return true;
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
  }, [selectedTreino, importando, editandoPlano, isTabActive, pilhaDeVoltar]);

  const tela = () => {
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
          registrarPendencias={registrarPendencias}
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
          onComecarTreino={onComecarTreino}
          codigos={codigos}
          registrarPendencias={registrarPendencias}
          temPendencias={temPendencias}
        />
      );
    }

    return <TreinoListScreen {...listController} plano={planoController} fichasRecebidas={fichasRecebidas}
      onAbrirFichaPlanejada={onAbrirFichaPlanejada} onImportar={() => { setLinkAtendido(undefined); setImportando(true); }}
      resumoCiclo={ciclo?.resumo ?? null} onEditarPlano={ciclo?.abrirEditor} />;
  };

  // A tela fica sempre na mesma posição: a pergunta aparece sem remontá-la.
  return (
    <>
      {tela()}
      {linkEmEspera ? codigos?.pergunta(() => abrirLink(linkEmEspera), () => setLinkEmEspera(undefined)) : null}
    </>
  );
}

type RegistrarPendencias = (tem: (() => boolean) | null) => void;

interface ImportarTreinoViewProps {
  dependencies: UseImportarTreinoControllerDependencies;
  onImportado: (treino: TreinoPrimitives) => void;
  onCancelar: () => void;
  codigos?: CodigosTreinoDaAba;
  codigoInicial?: string;
  registrarPendencias: RegistrarPendencias;
}

function ImportarTreinoView({
  dependencies, onImportado, onCancelar, codigos, codigoInicial, registrarPendencias,
}: ImportarTreinoViewProps) {
  const controller = useImportarTreinoController(dependencies, onImportado);
  const emAndamento = controller.etapa === 'revisao' || Boolean(controller.texto?.trim());
  useEffect(() => {
    registrarPendencias(() => emAndamento);
    return () => registrarPendencias(null);
  }, [emAndamento, registrarPendencias]);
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
  onComecarTreino?: (treinoId: string) => Promise<void>;
  codigos?: CodigosTreinoDaAba;
  registrarPendencias: RegistrarPendencias;
  temPendencias: () => boolean;
}

function TreinoDetailView({
  treino, dependencies, onBack, onGoToSessao, onComecarTreino, codigos, registrarPendencias, temPendencias,
}: TreinoDetailViewProps) {
  const controller = useTreinoDetailController(treino, dependencies, onBack, onGoToSessao);
  return (
    <TreinoDetailScreen
      {...controller}
      acaoDeCompartilhar={codigos?.compartilhar(treino.id, temPendencias)}
      registrarPendencias={registrarPendencias}
      onComecar={onComecarTreino && !treino.arquivado ? () => onComecarTreino(treino.id) : undefined}
    />
  );
}
