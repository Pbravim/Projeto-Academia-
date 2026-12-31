import { useCallback, useState } from 'react';

import type { ApiDeAlunos } from '../../api/alunos';
import type { ApiDeAvaliacoes } from '../../api/avaliacoes';
import { useConsulta } from '../alunos/consulta';
import { formatarDia, numero } from '../alunos/formato';
import { Situacao } from '../alunos/Situacao';

import { type Comparavel, compararAvaliacoes, fotosPorPose, nomeDaMedida } from './medidasComparadas';
import { conferirRevogacao, lerCompartilhada } from './compartilhado';
import { ROTULOS_DAS_POSES } from './formulario';
import { FotoProtegida } from './Fotos';
import { ORIGEM, type Registro } from './registros';

export type LeitorDeFotos = Pick<ApiDeAvaliacoes, 'abrirFoto' | 'abrirFotoCompartilhada'>;
export interface Lado { id: string; tipo: Registro['tipo']; dados: Comparavel }

export function TabelaDaComparacao({ antes, depois }: { antes: Lado; depois: Lado }) {
  const linhas = compararAvaliacoes(antes.dados, depois.dados);
  const valor = (medida: number | undefined, unidade: string) => (medida === undefined ? '—' : `${numero(medida)} ${unidade}`);
  const titulo = (nome: string, lado: Lado) => `${nome}: ${formatarDia(lado.dados.data)} · ${ORIGEM[lado.tipo]}`;
  return (
    <>
      {[antes, depois].some((lado) => lado.tipo === 'compartilhada') && (
        <p className="apoio">
          O compartilhamento do aluno não inclui dobras cutâneas, percentual de gordura nem fotos na avaliação: nesses campos,
          “—” quer dizer não compartilhado.
        </p>
      )}
      {linhas.length === 0 ? <p className="vazio">Estas avaliações não têm medidas em comum para comparar.</p> : (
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
                <th scope="row">{nomeDaMedida(linha)}</th>
                <td>{valor(linha.antes, linha.unidade)}</td>
                <td>{valor(linha.depois, linha.unidade)}</td>
                <td>{linha.diferenca === undefined ? '—' : `${linha.diferenca > 0 ? '+' : ''}${valor(linha.diferenca, linha.unidade)}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

/** As fotos só são baixadas depois do pedido, uma de cada vez (a fila está na API). */
export function FotosDaComparacao({ api, vinculoId, antes, depois, aoRevogar, abertas, onAbrir, onFechar }: {
  api: LeitorDeFotos; vinculoId: string; antes: Lado; depois: Lado; aoRevogar: () => void;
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
            {([[antes, par.antes], [depois, par.depois]] as const).map(([lado, foto]) => (foto ? (
              <FotoProtegida key={`${vinculoId}/${lado.id}/${foto.id}`} automatica
                rotulo={`Foto · ${ROTULOS_DAS_POSES[par.pose]} · ${formatarDia(lado.dados.data)}`}
                ler={(desnecessaria) => conferirRevogacao(api.abrirFoto(vinculoId, lado.id, foto.id, desnecessaria), aoRevogar)} />
            ) : <li key={`sem/${lado.id}`} className="vazio">— sem foto em {formatarDia(lado.dados.data)}</li>))}
          </ul>
        </div>
      ))}
    </>
  );
}

/** `par` vem da mais antiga para a mais nova. Monte com `key` do par: troca de escolha recomeça. */
export function Comparacao({ api, fotos, vinculoId, par, aoRevogar }: {
  api: ApiDeAlunos; fotos?: LeitorDeFotos; vinculoId: string; par: [Registro, Registro]; aoRevogar: () => void;
}) {
  // A escolha é fixada ao montar: a lista pode recarregar sem refazer a leitura.
  const [registros] = useState(par);
  const [abertas, setAbertas] = useState(false);
  const ler = useCallback(() => Promise.all(registros.map(async (registro): Promise<Lado> => {
    if (registro.tipo === 'propria') return { id: registro.avaliacao.id, tipo: 'propria', dados: registro.avaliacao };
    const dados = await lerCompartilhada(api, vinculoId, registro.item.id, aoRevogar);
    return { id: registro.item.id, tipo: 'compartilhada', dados };
  })), [api, vinculoId, registros, aoRevogar]);
  const { estado, carregar } = useConsulta(ler);
  return (
    <Situacao estado={estado} onTentar={() => void carregar()}>
      {([antes, depois]) => (
        <>
          <TabelaDaComparacao antes={antes} depois={depois} />
          {fotos && (
            <FotosDaComparacao api={fotos} vinculoId={vinculoId} antes={antes} depois={depois} aoRevogar={aoRevogar}
              abertas={abertas} onAbrir={() => setAbertas(true)} onFechar={() => setAbertas(false)} />
          )}
        </>
      )}
    </Situacao>
  );
}
