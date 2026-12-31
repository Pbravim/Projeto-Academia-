import { useCallback, useState } from 'react';

import type { ApiDePrescricoes, ExercicioDoCatalogo } from '../../api/prescricoes';
import { type EstadoDaConsulta, useConsulta } from '../alunos/consulta';
import { grupoMuscular } from '../alunos/formato';
import { Situacao } from '../alunos/Situacao';

import { filtrarCatalogo, gruposDoCatalogo, RESULTADOS_VISIVEIS } from './busca';

export function ResultadosDoCatalogo({ estado, onTentar, nome, grupo, onGrupo, escolhidos, bloqueado, onAdicionar }: {
  estado: EstadoDaConsulta<ExercicioDoCatalogo[]>;
  onTentar: () => void;
  nome: string;
  grupo: string;
  onGrupo: (grupo: string) => void;
  escolhidos: string[];
  bloqueado: boolean;
  onAdicionar: (item: ExercicioDoCatalogo) => void;
}) {
  return (
    <Situacao estado={estado} onTentar={onTentar}>
      {(catalogo) => {
        const achados = filtrarCatalogo(catalogo, nome, grupo);
        return (
          <>
            <label htmlFor="ficha-grupo">Grupo muscular</label>
            <select id="ficha-grupo" value={grupo} onChange={(evento) => onGrupo(evento.target.value)}>
              <option value="">Todos</option>
              {gruposDoCatalogo(catalogo).map((valor) => <option key={valor} value={valor}>{grupoMuscular(valor)}</option>)}
            </select>
            {achados.length === 0 && <p className="vazio">Nenhum exercício encontrado.</p>}
            {achados.length > RESULTADOS_VISIVEIS && (
              <p className="vazio">Mostrando {RESULTADOS_VISIVEIS} de {achados.length}. Refine a busca para ver os demais.</p>
            )}
            <ul>
              {achados.slice(0, RESULTADOS_VISIVEIS).map((item) => (
                <li key={item.id} className="linha linha-parada linha-com-acao">
                  <div className="linha-texto">
                    <span className="linha-nome">{item.nome}</span>
                    <span className="linha-apoio">{item.grupos.map(grupoMuscular).join(', ')}</span>
                  </div>
                  <button type="button" className="acao" aria-label={`Adicionar ${item.nome}`}
                    disabled={bloqueado || escolhidos.includes(item.id)} onClick={() => onAdicionar(item)}>
                    {escolhidos.includes(item.id) ? 'Na ficha' : 'Adicionar'}
                  </button>
                </li>
              ))}
            </ul>
          </>
        );
      }}
    </Situacao>
  );
}

export function Catalogo({ api, ...props }: {
  api: ApiDePrescricoes; escolhidos: string[]; bloqueado: boolean; onAdicionar: (item: ExercicioDoCatalogo) => void;
}) {
  const ler = useCallback(() => api.catalogo(), [api]);
  const { estado, carregar } = useConsulta(ler);
  const [nome, setNome] = useState('');
  const [grupo, setGrupo] = useState('');
  return (
    <section className="lista bloco campos" aria-label="Catálogo de exercícios">
      <h3>Catálogo de exercícios</h3>
      <label htmlFor="ficha-busca">Nome do exercício</label>
      <input id="ficha-busca" type="search" value={nome} onChange={(evento) => setNome(evento.target.value)} />
      <ResultadosDoCatalogo estado={estado} onTentar={() => void carregar()} nome={nome} grupo={grupo} onGrupo={setGrupo} {...props} />
    </section>
  );
}
