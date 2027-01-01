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
import { fotosConcedidas, fotosParaComparar, ORIGEM, type Registro } from './registros';

export type LeitorDeFotos = Pick<ApiDeAvaliacoes, 'abrirFoto' | 'abrirFotoCompartilhada'>;
export interface Lado { id: string; tipo: Registro['tipo']; revisao?: number; dados: Comparavel }

/** Deste lado só entram as fotos: a falta da medida não é "sem registro". */
function celula(medida: number | undefined, linha: LinhaComparada, lado: Lado): string {
  if (medida !== undefined) return `${numero(medida)} ${linha.unidade}`;
  return lado.tipo === 'fotos' ? 'só fotos' : '—';
}

export function TabelaDaComparacao({ antes, depois }: { antes: Lado; depois: Lado }) {
  const linhas = compararAvaliacoes(antes.dados, depois.dados);
  const titulo = (nome: string, lado: Lado) => `${nome}: ${formatarDia(lado.dados.data)} · ${ORIGEM[lado.tipo]}${lado.revisao === undefined ? '' : ` · revisão ${lado.revisao}`}`;
  const soFotos = [antes, depois].filter((lado) => lado.tipo === 'fotos');
  const semComum = linhas.some((linha) => linha.antes !== undefined) && linhas.some((linha) => linha.depois !== undefined)
    && linhas.every((linha) => linha.diferenca === undefined);
  return (
    <>
      {soFotos.length > 0 && (
        <p className="apoio">
          Só as fotos de {soFotos.map((lado) => formatarDia(lado.dados.data)).join(' e de ')} entram na comparação, sem as medidas.
        </p>
      )}
      {antes.dados.data === depois.dados.data && (
        <p className="apoio">As duas são do mesmo dia: a ordem das colunas não indica qual foi feita primeiro.</p>
      )}
      {semComum && <p className="aviso">As duas têm medidas, mas nenhuma em comum: não há variação a calcular.</p>}
      {linhas.length === 0 ? (soFotos.length === 0 && <p className="vazio">Nenhuma das duas avaliações tem medidas para comparar.</p>) : (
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
export function FotosDaComparacao({ api, vinculoId, antes, depois, abertas, onAbrir, onFechar, revogacao }: {
  api: LeitorDeFotos; vinculoId: string; antes: Lado; depois: Lado;
  abertas: boolean; onAbrir: () => void; onFechar: () => void; revogacao?: Revogacao;
}) {
  const pares = fotosPorPose(antes.dados, depois.dados);
  const semPose = [antes, depois].some((lado) => lado.tipo !== 'propria' && lado.dados.fotos?.some((foto) => !foto.pose)) && (
    <p className="apoio">Fotos compartilhadas sem pose não entram no par. Veja-as na lista acima.</p>
  );
  const ler = (lado: Lado, fotoId: string, desnecessaria: AbortSignal) => {
    if (lado.tipo === 'propria') return api.abrirFoto(vinculoId, lado.id, fotoId, desnecessaria);
    const pedido = api.abrirFotoCompartilhada(vinculoId, fotoId, desnecessaria);
    return revogacao ? lerConcedido(pedido, `foto/${fotoId}`, revogacao) : pedido;
  };
  if (pares.length === 0) return <>{semPose}<p className="vazio">Nenhuma foto com pose para comparar.</p></>;
  return (
    <>
      {semPose}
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
                ler={(desnecessaria) => ler(lado, foto.id, desnecessaria)} />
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
    if (registro.tipo === 'fotos') return { id: registro.chave, tipo: 'fotos', dados: { data: registro.data } };
    const { id } = registro.item;
    const dados = await lerConcedido(api.avaliacaoCompartilhada(vinculoId, id), registro.chave, revogacao);
    return { id, tipo: 'compartilhada', revisao: dados.revisao, dados };
  })), [api, vinculoId, registros, revogacao]);
  const { estado, carregar } = useConsulta(ler);
  // As fotos concedidas vêm da lista de agora: outra página pode trazer mais, e a revogada sai.
  const comFotos = (lado: Lado, registro: Registro): Lado =>
    (fotosConcedidas(registro).length ? { ...lado, dados: { ...lado.dados, fotos: fotosParaComparar(registro) } } : lado);
  return (
    <Situacao estado={estado} onTentar={() => void carregar()}>
      {([antes, depois]) => (
        <>
          <TabelaDaComparacao antes={antes} depois={depois} />
          {fotos && (
            <FotosDaComparacao api={fotos} vinculoId={vinculoId} revogacao={revogacao}
              antes={comFotos(antes, par[0])} depois={comFotos(depois, par[1])}
              abertas={abertas} onAbrir={() => setAbertas(true)} onFechar={() => setAbertas(false)} />
          )}
        </>
      )}
    </Situacao>
  );
}
