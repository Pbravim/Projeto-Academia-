import type { RegistroVinculoAcompanhamento } from '@academia/contracts';
import type { ReactNode } from 'react';

import type { EstadoDaConsulta } from './consulta';
import { dividirVinculos, formatarData, nomeDoAluno } from './formato';
import { Situacao } from './Situacao';

export function ListaDeAlunos({ estado, onAtualizar, onAbrir, plano }: {
  estado: EstadoDaConsulta<RegistroVinculoAcompanhamento[]>;
  onAtualizar: () => void;
  onAbrir: (vinculo: RegistroVinculoAcompanhamento) => void;
  /** O plano publicado de cada aluno ativo, consultado à parte. */
  plano: (vinculoId: string) => ReactNode;
}) {
  return (
    <section className="lista lista-larga" aria-label="Alunos">
      <div className="lista-topo">
        <h2>Alunos ativos</h2>
        <button type="button" className="discreto" onClick={onAtualizar}>Atualizar</button>
      </div>
      <Situacao estado={estado} onTentar={onAtualizar}>
        {(vinculos) => {
          const { ativos, encerrados } = dividirVinculos(vinculos);
          return (
            <>
              {ativos.length === 0 && <p className="vazio">Nenhum vínculo ativo.</p>}
              <ul>
                {ativos.map((vinculo) => (
                  <li key={vinculo.id} className="linha linha-parada linha-com-acao">
                    <div className="linha-texto">
                      <span className="linha-nome">{nomeDoAluno(vinculo)}</span>
                      <span className="linha-apoio">Início · {formatarData(vinculo.iniciadoEm)}</span>
                      {vinculo.emConsulta && <span className="linha-apoio">Em modo de consulta: o limite de alunos ativos foi reduzido.</span>}
                      {plano(vinculo.id)}
                    </div>
                    <button type="button" className="acao" aria-label={`Abrir o resumo de ${nomeDoAluno(vinculo)}`} onClick={() => onAbrir(vinculo)}>
                      Abrir
                    </button>
                  </li>
                ))}
              </ul>
              {encerrados.length > 0 && <Encerrados vinculos={encerrados} />}
            </>
          );
        }}
      </Situacao>
    </section>
  );
}

function Encerrados({ vinculos }: { vinculos: RegistroVinculoAcompanhamento[] }) {
  return (
    <details className="bloco">
      <summary>Vínculos encerrados ({vinculos.length})</summary>
      <ul>
        {vinculos.map((vinculo) => (
          <li key={vinculo.id} className="linha linha-parada">
            <span className="linha-nome">{nomeDoAluno(vinculo)}</span>
            <span className="linha-apoio">Início · {formatarData(vinculo.iniciadoEm)}</span>
            {vinculo.encerradoEm && <span className="linha-apoio">Encerramento · {formatarData(vinculo.encerradoEm)}</span>}
            {vinculo.encerradoPor && (
              <span className="linha-apoio">Encerrado pelo {vinculo.encerradoPor === 'aluno' ? 'aluno' : 'personal'}</span>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}
