import type { Avaliacao, PoseFotoAvaliacao } from '@academia/contracts';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { formatarDia } from '../alunos/formato';
import { Voltar } from '../fichas/Voltar';

import { CamposDaAvaliacao } from './Campos';
import { EdicaoDeAvaliacao, type EstadoDaEdicao } from './edicao';
import { type CamposAvaliacao, errosDoFormulario } from './formulario';
import { EnvioDeFotos, ListaDeFotos } from './Fotos';
import type { MontagemDeAvaliacao } from './montagem';

export interface AcoesDoFormulario {
  alterar: (mudanca: (atual: CamposAvaliacao) => CamposAvaliacao) => void;
  salvar: () => void;
  pedir: () => void;
  confirmar: () => void;
  cancelar: () => void;
  recuperar: () => void;
  anexar: (arquivos: File[], pose?: PoseFotoAvaliacao) => void;
  repetir: (chave: string) => void;
  desistir: (chave: string) => void;
  lerFoto: (fotoId: string) => Promise<Blob>;
}

function Situacao({ estado, corrigindo }: { estado: EstadoDaEdicao; corrigindo: boolean }) {
  if (estado.alterado) return <p className="vazio">Há mudanças não salvas{corrigindo ? '. A correção não fica guardada antes de enviada' : ''}.</p>;
  if (estado.salvoEm) return <p className="vazio">Rascunho salvo no servidor às {estado.salvoEm.toLocaleTimeString('pt-BR')}.</p>;
  if (corrigindo) return null;
  return <p className="vazio">{estado.registro ? 'Rascunho carregado do servidor.' : 'Ainda não salvo.'}</p>;
}

export function FormularioDaAvaliacao({ estado, modo, acoes }: {
  estado: EstadoDaEdicao; modo: 'rascunho' | 'correcao'; acoes: AcoesDoFormulario;
}) {
  const { campos, fase, registro, envios } = estado;
  const corrigindo = modo === 'correcao';
  const erros = estado.validar ? errosDoFormulario(campos) : [];
  const enviandoFotos = envios.some((envio) => envio.estado === 'enviando');
  const ocupada = fase === 'salvando' || fase === 'publicando' || fase === 'corrigindo';
  const confirmando = fase === 'confirmando' || fase === 'publicando' || fase === 'corrigindo';
  return (
    <section className="lista bloco campos" aria-label="Avaliação">
      <p className="apoio">
        {corrigindo ? `Data original da medição: ${formatarDia(campos.data)}. A data e as fotos publicadas não mudam na correção.`
          : 'O rascunho fica no servidor, visível somente para você, e pode ser terminado no aplicativo.'}
      </p>
      <CamposDaAvaliacao campos={campos} erros={erros} corrigindo={corrigindo} bloqueado={fase !== 'editando'} onAlterar={acoes.alterar} />

      <h3>Fotos</h3>
      {registro?.gordura && <p className="apoio">Gordura corporal no último salvamento: {registro.gordura.percentual.toLocaleString('pt-BR')} %.</p>}
      <ListaDeFotos fotos={registro?.fotos ?? []} ler={acoes.lerFoto} />
      {!corrigindo && (
        <EnvioDeFotos envios={envios} salva={Boolean(registro)} bloqueado={fase !== 'editando'} onAnexar={acoes.anexar}
          onRepetir={acoes.repetir} onDesistir={acoes.desistir} />
      )}

      <div aria-live="polite">
        {erros.length > 0 && (
          <ul className="erro">{erros.map((erro) => <li key={erro.campo}><a href={`#av-${erro.campo}`}>{erro.rotulo}</a>: {erro.mensagem}</li>)}</ul>
        )}
        {estado.erro && <p className="erro">{estado.erro}</p>}
        {estado.descartado && (
          <button type="button" className="discreto" disabled={fase !== 'editando'} onClick={acoes.recuperar}>Recuperar o que eu tinha digitado</button>
        )}
        <Situacao estado={estado} corrigindo={corrigindo} />
      </div>

      {confirmando ? (
        <div className="aviso" role="alertdialog" aria-label={corrigindo ? 'Confirmar correção' : 'Confirmar publicação'}>
          <p>
            {corrigindo ? 'A correção preserva o histórico e avisa o aluno dentro das avaliações. A data da medição e as fotos publicadas serão mantidas.'
              : 'O aluno poderá consultar esta avaliação mesmo após o encerramento do vínculo. Depois de publicada, ela não recebe mais fotos.'}
          </p>
          {envios.length > 0 && !enviandoFotos && <p className="erro">{envios.length === 1 ? '1 foto não foi enviada' : `${envios.length} fotos não foram enviadas`} e ficará de fora.</p>}
          <div className="confirmar">
            <button type="button" className="discreto" disabled={ocupada} onClick={acoes.cancelar}>Cancelar</button>
            <button type="button" className="acao" disabled={ocupada || enviandoFotos} onClick={acoes.confirmar}>
              {ocupada ? 'Enviando…' : corrigindo ? 'Confirmar correção' : 'Confirmar publicação'}
            </button>
          </div>
        </div>
      ) : (
        <div className="confirmar">
          {!corrigindo && (
            <button type="button" className="discreto" disabled={fase !== 'editando'} onClick={acoes.salvar}>
              {fase === 'salvando' ? 'Salvando…' : 'Salvar rascunho'}
            </button>
          )}
          <button type="button" className="acao" disabled={fase !== 'editando' || enviandoFotos} onClick={acoes.pedir}>
            {corrigindo ? 'Corrigir avaliação' : 'Publicar avaliação'}
          </button>
        </div>
      )}
      {enviandoFotos && <p className="vazio">Aguarde o envio das fotos para publicar.</p>}
    </section>
  );
}

export function EditorDeAvaliacao({ montagem, vinculoId, aluno, modo, avaliacao, anterior, onSair }: {
  montagem: MontagemDeAvaliacao; vinculoId: string; aluno: string; modo: 'rascunho' | 'correcao';
  avaliacao?: Avaliacao; anterior?: Avaliacao; onSair: () => void;
}) {
  const [edicao] = useState(() => new EdicaoDeAvaliacao({ ...montagem, vinculoId, modo, avaliacao, anterior }));
  const estado = useSyncExternalStore(edicao.acompanhar, () => edicao.estado, () => edicao.estado);
  const [saindo, setSaindo] = useState(false);
  const { pendente, ocupada } = edicao;

  // Recarregar ou fechar a aba com algo por salvar pede confirmação.
  useEffect(() => {
    if (!pendente && !ocupada) return undefined;
    const segurar = (evento: BeforeUnloadEvent) => evento.preventDefault();
    window.addEventListener('beforeunload', segurar);
    return () => window.removeEventListener('beforeunload', segurar);
  }, [pendente, ocupada]);
  // Fora do editor não há mais o que perder.
  useEffect(() => () => {
    montagem.aoMudarPendencia?.(false);
    montagem.aoEnviar?.(false);
  }, [montagem.aoMudarPendencia, montagem.aoEnviar]);

  const voltar = () => (edicao.pendente ? setSaindo(true) : onSair());
  return (
    <div className="resumo">
      <Voltar rotulo="← Voltar ao aluno" bloqueado={ocupada} onVoltar={voltar} />
      {saindo && (
        <div className="aviso" role="alertdialog" aria-label="Sair sem salvar">
          <p>Há mudanças ou fotos que não foram salvas. Se sair agora, elas se perdem.</p>
          <div className="confirmar">
            <button type="button" className="discreto" onClick={() => setSaindo(false)}>Continuar editando</button>
            <button type="button" className="acao perigo" disabled={ocupada} onClick={onSair}>Sair sem salvar</button>
          </div>
        </div>
      )}
      <h2>{modo === 'correcao' ? 'Corrigir avaliação' : avaliacao ? 'Rascunho de avaliação' : 'Nova avaliação'} · {aluno}</h2>
      {estado.fase === 'concluida' ? (
        <p className="aviso" role="status">{estado.aviso}</p>
      ) : (
        <FormularioDaAvaliacao estado={estado} modo={modo} acoes={{
          alterar: edicao.alterar, salvar: () => void edicao.salvar(), pedir: edicao.pedir, confirmar: () => void edicao.confirmar(),
          cancelar: edicao.cancelar, recuperar: edicao.recuperar, anexar: (arquivos, pose) => void edicao.anexar(arquivos, pose),
          repetir: (chave) => void edicao.repetir(chave), desistir: edicao.desistir,
          lerFoto: (fotoId) => montagem.api.abrirFoto(vinculoId, edicao.id, fotoId),
        }} />
      )}
    </div>
  );
}
