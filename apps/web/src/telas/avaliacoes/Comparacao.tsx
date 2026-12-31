import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';

import type { ApiDeAlunos } from '../../api/alunos';
import type { ApiDeAvaliacoes } from '../../api/avaliacoes';
import { useConsulta } from '../alunos/consulta';
import { formatarDia, numero } from '../alunos/formato';
import { Situacao } from '../alunos/Situacao';

import { type Comparavel, compararAvaliacoes, fotosPorPose, type LinhaComparada, nomeDaMedida } from './medidasComparadas';
import { lerConcedido, type Revogacao } from './compartilhado';
import { ROTULOS_DAS_POSES } from './formulario';
import { FotoProtegida } from './Fotos';
import { ORIGEM, type Registro } from './registros';

export type LeitorDeFotos = Pick<ApiDeAvaliacoes, 'abrirFoto' | 'abrirFotoCompartilhada'>;
export interface Lado { id: string; tipo: Registro['tipo']; revisao: number; dados: Comparavel }

/** O compartilhamento do aluno não leva composição nem gordura: isso não é "sem registro". */
function celula(medida: number | undefined, linha: LinhaComparada, lado: Lado): string {
  if (medida !== undefined) return `${numero(medida)} ${linha.unidade}`;
  const naoVai = lado.tipo === 'compartilhada' && (linha.medida.tipo === 'gordura' || linha.medida.tipo === 'dobra');
  return naoVai ? 'não compartilhado' : '—';
}

export function TabelaDaComparacao({ antes, depois }: { antes: Lado; depois: Lado }) {
  const linhas = compararAvaliacoes(antes.dados, depois.dados);
  const titulo = (nome: string, lado: Lado) => `${nome}: ${formatarDia(lado.dados.data)} · ${ORIGEM[lado.tipo]} · revisão ${lado.revisao}`;
  const semComum = linhas.some((linha) => linha.antes !== undefined) && linhas.some((linha) => linha.depois !== undefined)
    && linhas.every((linha) => linha.diferenca === undefined);
  return (
    <>
      {[antes, depois].some((lado) => lado.tipo === 'compartilhada') && (
        <p className="apoio">O compartilhamento do aluno não inclui dobras cutâneas, percentual de gordura nem fotos na avaliação.</p>
      )}
      {antes.dados.data === depois.dados.data && (
        <p className="apoio">As duas são do mesmo dia: a ordem das colunas não indica qual foi feita primeiro.</p>
      )}
      {semComum && <p className="aviso">As duas têm medidas, mas nenhuma em comum: não há variação a calcular.</p>}
      {linhas.length === 0 ? <p className="vazio">Nenhuma das duas avaliações tem medidas para comparar.</p> : (
        <div className="rolagem" role="region" aria-label="Tabela de medidas" tabIndex={0}>
          <table className="comparacao">
            <caption>Medidas das duas avaliações. “—” quer dizer sem registro.</caption>
            <thead>
              <tr>
                <th scope="col">Medida</th>
                <th scope="col">{titulo('Antes', antes)}</th>
                <th scope="col">{titulo('Depois', depois)}</th>
                <th scope="col">Variação</th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((linha) => (
                <tr key={linha.chave}>
                  <th scope="row">
                    {nomeDaMedida(linha)}
                    {linha.repetida && <span className="apoio"> (nome repetido numa avaliação: vale o primeiro valor)</span>}
                  </th>
                  <td>{celula(linha.antes, linha, antes)}</td>
                  <td>{celula(linha.depois, linha, depois)}</td>
                  <td>{linha.diferenca === undefined ? '—' : `${linha.diferenca > 0 ? '+' : ''}${numero(linha.diferenca)} ${linha.unidade}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

/** As fotos só são baixadas depois do pedido, uma de cada vez (a fila está na API). */
export function FotosDaComparacao({ api, vinculoId, antes, depois, abertas, onAbrir, onFechar }: {
  api: LeitorDeFotos; vinculoId: string; antes: Lado; depois: Lado;
  abertas: boolean; onAbrir: () => void; onFechar: () => void;
}) {
  const pares = fotosPorPose(antes.dados, depois.dados);
  const semFotos = [antes, depois].some((lado) => lado.tipo === 'compartilhada') && (
    <p className="apoio">
      As fotos que o aluno compartilha não informam pose nem avaliação, então não entram no par. Veja-as na lista acima.
    </p>
  );
  if (pares.length === 0) return <>{semFotos}<p className="vazio">Nenhuma foto com pose para comparar.</p></>;
  return (
    <>
      {semFotos}
      <button type="button" className="discreto" aria-expanded={abertas} onClick={abertas ? onFechar : onAbrir}>
        {abertas ? 'Fechar fotos' : 'Ver fotos'}
      </button>
      {abertas && pares.map((par) => (
        <div key={par.pose}>
          <h5>{ROTULOS_DAS_POSES[par.pose]}</h5>
          <ul className="fotos">
            {([['Antes', antes, par.antes], ['Depois', depois, par.depois]] as const).map(([coluna, lado, foto]) => (foto ? (
              <FotoProtegida key={`${vinculoId}/${lado.id}/${foto.id}`} automatica
                rotulo={`Foto · ${coluna} · ${ROTULOS_DAS_POSES[par.pose]} · ${formatarDia(lado.dados.data)}`}
                ler={(desnecessaria) => api.abrirFoto(vinculoId, lado.id, foto.id, desnecessaria)} />
            ) : <li key={`sem/${coluna}`} className="vazio">{coluna}: sem foto em {formatarDia(lado.dados.data)}</li>))}
          </ul>
        </div>
      ))}
    </>
  );
}

/** Leva o foco para a comparação quando ela abre ou o par muda, para quem não a vê aparecer. */
export function SecaoDaComparacao({ onFechar, children }: { onFechar: () => void; children: ReactNode }) {
  const secao = useRef<HTMLElement>(null);
  useEffect(() => { secao.current?.focus(); }, []);
  return (
    <section ref={secao} tabIndex={-1} aria-labelledby="titulo-comparacao">
      <h4 id="titulo-comparacao">Comparação</h4>
      <button type="button" className="discreto" onClick={onFechar}>Fechar comparação</button>
      {children}
    </section>
  );
}

/** `par` vem da mais antiga para a mais nova. Monte com `key` do par: troca de escolha recomeça. */
export function Comparacao({ api, fotos, vinculoId, par, revogacao }: {
  api: ApiDeAlunos; fotos?: LeitorDeFotos; vinculoId: string; par: [Registro, Registro]; revogacao: Revogacao;
}) {
  // A escolha é fixada ao montar: a lista pode recarregar sem refazer a leitura.
  const [registros] = useState(par);
  const [abertas, setAbertas] = useState(false);
  const ler = useCallback(() => Promise.all(registros.map(async (registro): Promise<Lado> => {
    if (registro.tipo === 'propria') {
      return { id: registro.avaliacao.id, tipo: 'propria', revisao: registro.avaliacao.revisao, dados: registro.avaliacao };
    }
    const { id } = registro.item;
    const dados = await lerConcedido(api.avaliacaoCompartilhada(vinculoId, id), registro.chave, revogacao);
    return { id, tipo: 'compartilhada', revisao: dados.revisao, dados };
  })), [api, vinculoId, registros, revogacao]);
  const { estado, carregar } = useConsulta(ler);
  return (
    <Situacao estado={estado} onTentar={() => void carregar()}>
      {([antes, depois]) => (
        <>
          <TabelaDaComparacao antes={antes} depois={depois} />
          {fotos && (
            <FotosDaComparacao api={fotos} vinculoId={vinculoId} antes={antes} depois={depois}
              abertas={abertas} onAbrir={() => setAbertas(true)} onFechar={() => setAbertas(false)} />
          )}
        </>
      )}
    </Situacao>
  );
}
