import type { Avaliacao, PlanoPrescritoRecebido, PrescricaoRecebida, RegistroVinculoAcompanhamento } from '@academia/contracts';
import { useCallback, useState } from 'react';

import type { ApiDeAlunos } from '../../api/alunos';
import { AvaliacaoAberta } from '../avaliacoes/AvaliacaoAberta';
import { EditorDeAvaliacao } from '../avaliacoes/EditorDeAvaliacao';
import type { MontagemDeAvaliacao } from '../avaliacoes/montagem';
import { EditorDeFicha } from '../fichas/EditorDeFicha';
import type { Montagem } from '../fichas/montagem';
import { EditorDoPlano } from '../planos/EditorDoPlano';
import { rascunhosDePlano } from '../planos/publicacao';

import { BlocoAvaliacoes } from './BlocoAvaliacoes';
import { BlocoPlano } from './BlocoPlano';
import { BlocoRelatorio } from './BlocoRelatorio';
import { BlocoSessoes } from './BlocoSessoes';
import { formatarData, nomeDoAluno } from './formato';

/** Cada bloco consulta por conta própria: a recusa ou a falha de um não derruba os outros. */
type TelaDeAvaliacao = { tipo: 'abrir' | 'rascunho' | 'correcao'; avaliacao?: Avaliacao; anterior?: Avaliacao };

export function ResumoDoAluno({ api, vinculo, onVoltar, montagem, avaliacoes }: {
  api: ApiDeAlunos; vinculo: RegistroVinculoAcompanhamento; onVoltar: () => void; montagem?: Montagem;
  avaliacoes?: MontagemDeAvaliacao;
}) {
  // Uma edição interrompida (a sessão acabou) volta direto para a tela.
  const [avaliando, setAvaliando] = useState<TelaDeAvaliacao | null>(() => {
    const guardada = avaliacoes?.guardadas?.de(vinculo.id);
    return guardada ? { tipo: guardada.modo } : null;
  });
  const daAvaliacao = vinculo.estado === 'ativo' ? avaliacoes : undefined;
  const [editor, setEditor] = useState<{ ficha?: PrescricaoRecebida } | null>(null);
  const [editorDePlano, setEditorDePlano] = useState<{ plano?: PlanoPrescritoRecebido } | null>(null);
  const lerFichas = useCallback(() => api.fichas(vinculo.id), [api, vinculo.id]);
  const lerPlanos = useCallback(() => api.planos(vinculo.id), [api, vinculo.id]);
  const lerRelatorios = useCallback(() => api.relatorios(vinculo.id), [api, vinculo.id]);
  // Só vínculo ativo recebe ficha; em modo de consulta, a API recusa a publicação.
  const podeMontar = montagem && vinculo.estado === 'ativo' && !vinculo.emConsulta ? montagem : undefined;

  if (daAvaliacao && avaliando) {
    const sair = () => setAvaliando(null);
    const { tipo, avaliacao, anterior } = avaliando;
    if (tipo === 'abrir') {
      return (
        <AvaliacaoAberta api={daAvaliacao.api} avaliacao={avaliacao!} onSair={sair}
          onCorrigir={vinculo.emConsulta ? undefined : () => setAvaliando({ tipo: 'correcao', avaliacao })} />
      );
    }
    return (
      <EditorDeAvaliacao key={tipo} montagem={daAvaliacao} vinculoId={vinculo.id} aluno={nomeDoAluno(vinculo)} modo={tipo}
        avaliacao={avaliacao} anterior={anterior} onSair={sair} />
    );
  }
  if (podeMontar && editorDePlano) {
    return (
      <EditorDoPlano montagem={podeMontar} vinculoId={vinculo.id} aluno={nomeDoAluno(vinculo)} plano={editorDePlano.plano}
        lerFichas={lerFichas} lerPlanos={lerPlanos} lerRelatorios={lerRelatorios}
        onSair={() => setEditorDePlano(null)} />
    );
  }
  if (podeMontar && editor) {
    return (
      <EditorDeFicha montagem={podeMontar} vinculoId={vinculo.id} aluno={nomeDoAluno(vinculo)} ficha={editor.ficha}
        lerFichas={lerFichas}
        onSair={() => setEditor(null)} />
    );
  }
  return (
    <div className="resumo">
      <button type="button" className="discreto" onClick={onVoltar}>← Alunos</button>
      <div>
        <h2>{nomeDoAluno(vinculo)}</h2>
        <p className="apoio">Início · {formatarData(vinculo.iniciadoEm)}.{podeMontar || (daAvaliacao && !vinculo.emConsulta) ? '' : ' Somente leitura.'}</p>
        {montagem && vinculo.emConsulta && (
          <p className="aviso">Vínculo em modo de consulta: não recebe ficha nem plano novo porque o limite de alunos ativos foi reduzido.</p>
        )}
      </div>
      <BlocoSessoes api={api} vinculoId={vinculo.id} />
      <BlocoRelatorio api={api} vinculoId={vinculo.id} />
      <BlocoAvaliacoes api={api} vinculoId={vinculo.id} fotos={daAvaliacao?.api} acoes={daAvaliacao && {
        podeEscrever: !vinculo.emConsulta,
        onNova: (anterior) => setAvaliando({ tipo: 'rascunho', anterior }),
        onAbrir: (avaliacao) => setAvaliando({ tipo: 'abrir', avaliacao }),
        onContinuar: (avaliacao) => setAvaliando({ tipo: 'rascunho', avaliacao }),
        onCorrigir: (avaliacao) => setAvaliando({ tipo: 'correcao', avaliacao }),
      }} />
      <BlocoPlano api={api} vinculoId={vinculo.id} acoes={podeMontar && {
        onNova: () => setEditor({}),
        onEditar: (ficha) => setEditor({ ficha }),
        temRascunho: (prescricaoId) => podeMontar.rascunhos.ler(vinculo.id, prescricaoId) !== null,
      }} acoesDePlano={podeMontar && {
        onNovo: () => setEditorDePlano({}),
        onEditar: (plano) => setEditorDePlano({ plano }),
        temRascunho: (planoId) => rascunhosDePlano(podeMontar).ler(vinculo.id, planoId) !== null,
      }} />
    </div>
  );
}
