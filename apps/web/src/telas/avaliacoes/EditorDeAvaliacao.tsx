import type { Avaliacao, PoseFotoAvaliacao } from '@academia/contracts';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { formatarDia } from '../alunos/formato';
import { Voltar } from '../fichas/Voltar';
import { useFocoAoAparecer, useFocoDeVolta } from '../foco';

import { CamposDaAvaliacao } from './Campos';
import { EdicaoDeAvaliacao, type EstadoDaEdicao } from './edicao';
import { type CamposAvaliacao, errosDoFormulario } from './formulario';
import { EnvioDeFotos, type LerFoto, leitorDaAvaliacao, ListaDeFotos } from './Fotos';
import type { MontagemDeAvaliacao } from './montagem';

export interface AcoesDoFormulario {
  alterar: (mudanca: (atual: CamposAvaliacao) => CamposAvaliacao) => void;
  salvar: () => void;
  pedir: () => void;
  confirmar: () => void;
  cancelar: () => void;
  recuperar: () => void;
  continuarComoCorrecao: () => void;
  anexar: (arquivos: File[], pose?: PoseFotoAvaliacao) => void;
  repetir: (chave: string) => void;
  desistir: (chave: string) => void;
  lerFoto: LerFoto;
}

function Situacao({ estado, corrigindo }: { estado: EstadoDaEdicao; corrigindo: boolean }) {
  if (estado.fase === 'publicadaFora') return null;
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
  const botaoQuePede = useFocoDeVolta(confirmando);
  // Ali o botão de publicar some: o foco vai para a explicação do que houve.
  const avisoDePublicada = useFocoAoAparecer<HTMLDivElement>(fase === 'publicadaFora');
  return (
    <section className="lista bloco campos" aria-label="Avaliação">
      <p className="apoio">
        {corrigindo ? `Data original da medição: ${formatarDia(campos.data)}. A data e as fotos publicadas não mudam na correção.`
          : 'O rascunho fica no servidor, visível somente para você, e pode ser terminado no aplicativo.'}
      </p>
      <CamposDaAvaliacao campos={campos} erros={erros} corrigindo={corrigindo} bloqueado={fase !== 'editando'}
        gordura={registro?.gordura} onAlterar={acoes.alterar} />

      <h3>Fotos</h3>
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
        {estado.aviso && <p className="aviso">{estado.aviso}</p>}
        {estado.descartado && (
          <>
            <button type="button" className="discreto" disabled={fase !== 'editando'} onClick={acoes.recuperar}>Recuperar o que eu tinha digitado</button>
            <p className="apoio">
              Recuperar troca o formulário inteiro pelo que estava digitado antes do aviso: o que você digitou depois se perde, e
              {corrigindo ? ' ao corrigir' : ' ao salvar'} a versão do outro aparelho é substituída.
            </p>
          </>
        )}
        <Situacao estado={estado} corrigindo={corrigindo} />
      </div>

      {fase === 'publicadaFora' ? (
        <div className="aviso" role="alert" ref={avisoDePublicada} tabIndex={-1}>
          <p>
            Esta avaliação foi publicada em outro aparelho. O que você digitou continua aqui e ainda não foi gravado. Dá para
            continuar como correção: a data da medição não muda e não entram fotos novas.
          </p>
          <button type="button" className="acao" disabled={enviandoFotos} onClick={acoes.continuarComoCorrecao}>Continuar como correção</button>
        </div>
      ) : confirmando ? (
        <div className="aviso" role="alertdialog" aria-label={corrigindo ? 'Confirmar correção' : 'Confirmar publicação'}>
          <p>
            {corrigindo ? 'A correção preserva o histórico e avisa o aluno dentro das avaliações. A data da medição e as fotos publicadas serão mantidas.'
              : 'O aluno poderá consultar esta avaliação mesmo após o encerramento do vínculo. Depois de publicada, ela não recebe mais fotos.'}
          </p>
          {envios.length > 0 && !enviandoFotos && <p className="erro">{envios.length === 1 ? '1 foto não foi enviada' : `${envios.length} fotos não foram enviadas`} e ficará de fora.</p>}
          <div className="confirmar">
            <button type="button" className="discreto" autoFocus disabled={ocupada} onClick={acoes.cancelar}>Cancelar</button>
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
          <button type="button" ref={botaoQuePede} className="acao" disabled={fase !== 'editando' || enviandoFotos} onClick={acoes.pedir}>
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
  const { guardadas, aoEnviar, aoMudarPendencia } = montagem;
  const [edicao] = useState(() => guardadas?.de(vinculoId)
    ?? new EdicaoDeAvaliacao({ api: montagem.api, vinculoId, modo, avaliacao, anterior }));
  const estado = useSyncExternalStore(edicao.acompanhar, () => edicao.estado, () => edicao.estado);
  const [saindo, setSaindo] = useState(false);
  const botaoVoltar = useFocoDeVolta(saindo);
  const { pendente, ocupada } = edicao;

  // Recarregar ou fechar a aba com algo por salvar pede confirmação.
  useEffect(() => {
    if (!pendente && !ocupada) return undefined;
    const segurar = (evento: BeforeUnloadEvent) => evento.preventDefault();
    window.addEventListener('beforeunload', segurar);
    return () => window.removeEventListener('beforeunload', segurar);
  }, [pendente, ocupada]);
  useEffect(() => {
    guardadas?.abrir(vinculoId, aluno, edicao);
    edicao.ligar({ aoEnviar, aoMudarPendencia });
    // Fora do editor não há mais o que segurar na barra do painel.
    return () => edicao.ligar({});
  }, [edicao, guardadas, vinculoId, aluno, aoEnviar, aoMudarPendencia]);

  const sair = () => { guardadas?.fechar(vinculoId); onSair(); };
  const voltar = () => (edicao.pendente ? setSaindo(true) : sair());
  return (
    <div className="resumo">
      <Voltar ref={botaoVoltar} rotulo="← Voltar ao aluno" bloqueado={ocupada} onVoltar={voltar} />
      {saindo && (
        <div className="aviso" role="alertdialog" aria-label="Sair sem salvar">
          <p>Há textos, mudanças ou fotos que não foram salvos. Se sair agora, eles se perdem.</p>
          <div className="confirmar">
            <button type="button" className="discreto" autoFocus onClick={() => setSaindo(false)}>Continuar editando</button>
            <button type="button" className="acao perigo" disabled={ocupada} onClick={sair}>Sair sem salvar</button>
          </div>
        </div>
      )}
      <h2>{edicao.modo === 'correcao' ? 'Corrigir avaliação' : estado.registro ? 'Rascunho de avaliação' : 'Nova avaliação'} · {aluno}</h2>
      {estado.fase === 'concluida' ? (
        <p className="aviso" role="status">{estado.aviso}</p>
      ) : (
        <FormularioDaAvaliacao estado={estado} modo={edicao.modo} acoes={{
          alterar: edicao.alterar, salvar: () => void edicao.salvar(), pedir: edicao.pedir, confirmar: () => void edicao.confirmar(),
          cancelar: edicao.cancelar, recuperar: edicao.recuperar, continuarComoCorrecao: edicao.continuarComoCorrecao, anexar: (arquivos, pose) => void edicao.anexar(arquivos, pose),
          repetir: (chave) => void edicao.repetir(chave), desistir: edicao.desistir,
          lerFoto: leitorDaAvaliacao(montagem.api, vinculoId, edicao.id),
        }} />
      )}
    </div>
  );
}
