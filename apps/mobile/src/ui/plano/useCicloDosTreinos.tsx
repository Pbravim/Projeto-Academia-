import { useCallback, useEffect, useRef, useState } from 'react';

import type { Plano } from '../../domain/plano/entities/Plano';
import type { PlanoSemanal } from '../../domain/plano/repositories/PlanoSemanalRepository';
import { JanelaDoApp } from '../shared/components/JanelaDoApp';
import { useLocale, useT } from '../shared/i18n';
import type { CicloDaAba } from '../treinos/cicloDaAba';

import { type PlanoCicloDependencies, usePlanoCicloController } from './hooks/usePlanoCicloController';
import { resumoDoCiclo } from './presenters/rascunhoPlano';
import { textoDoCiclo } from './presenters/textoDoCiclo';
import { PlanoEditorScreen } from './screens/PlanoEditorScreen';
import { RelatorioDoCicloScreen } from './screens/RelatorioDoCicloScreen';

/** Liga o plano em blocos à aba Treinos: linha do ciclo no cartão e o editor. */
export function useCicloDosTreinos(deps: PlanoCicloDependencies, onSemanaMudou: () => void, abaAtiva: boolean): CicloDaAba {
  const t = useT();
  const locale = useLocale();
  const { plano, posicao, reload, carregarParaEdicao, salvar } = usePlanoCicloController(deps, onSemanaMudou);
  const [editando, setEditando] = useState<{ plano: Plano; semanas: Record<string, PlanoSemanal> } | null>(null);

  // Ao voltar para a aba (inclusive noutro dia), confere de novo em que bloco o aluno está.
  const jaMontou = useRef(false);
  const abaAtivaRef = useRef(abaAtiva);
  useEffect(() => {
    abaAtivaRef.current = abaAtiva;
    if (!jaMontou.current) { jaMontou.current = true; return; }
    if (abaAtiva) void reload();
  }, [abaAtiva, reload]);

  const abrirEditor = useCallback(() => {
    void carregarParaEdicao().then((dados) => { if (dados && abaAtivaRef.current) setEditando(dados); }, () => undefined);
  }, [carregarParaEdicao]);
  const [relatorioAberto, setRelatorioAberto] = useState(false);
  const fecharEditor = useCallback(() => { setRelatorioAberto(false); setEditando(null); }, []);
  const relatorio = deps.relatorioDoCiclo;
  const carregarRelatorio = useCallback(async () => (relatorio ? relatorio.execute() : null), [relatorio]);

  return {
    resumo: textoDoCiclo(resumoDoCiclo(plano, posicao), t, locale),
    editorAberto: editando != null,
    abrirEditor,
    fecharEditor,
    renderEditor: (treinos) => (editando ? (
      <>
        <PlanoEditorScreen
          plano={editando.plano}
          semanas={editando.semanas}
          treinos={treinos}
          blocoAtualId={posicao?.bloco.id ?? null}
          onSalvar={salvar}
          onVoltar={fecharEditor}
          onAbrirRelatorio={relatorio ? () => setRelatorioAberto(true) : undefined}
        />
        {/* Por cima do editor, que continua montado: o rascunho não se perde ao consultar o relatório. */}
        {relatorioAberto ? (
          <JanelaDoApp onVoltar={() => setRelatorioAberto(false)}>
            <RelatorioDoCicloScreen carregar={carregarRelatorio} onVoltar={() => setRelatorioAberto(false)} />
          </JanelaDoApp>
        ) : null}
      </>
    ) : null),
  };
}
