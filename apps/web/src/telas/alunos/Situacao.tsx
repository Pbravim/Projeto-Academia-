import type { ReactNode } from 'react';

import type { EstadoDaConsulta } from './consulta';

/** Carregando, falha com nova tentativa e, quando há dados, o conteúdo. */
export function Situacao<T>({ estado, onTentar, children }: {
  estado: EstadoDaConsulta<T>; onTentar: () => void; children: (dados: T) => ReactNode;
}) {
  return (
    <>
      {estado.dados !== null && children(estado.dados)}
      <div aria-live="polite">{estado.carregando && <p className="vazio">Carregando…</p>}</div>
      {estado.falha && (
        <div className="falha">
          <p className="erro" role="alert">{estado.falha}</p>
          <button type="button" className="discreto" onClick={onTentar}>Tentar novamente</button>
        </div>
      )}
    </>
  );
}

export function Bloco({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="lista bloco" aria-label={titulo}>
      <h3>{titulo}</h3>
      {children}
    </section>
  );
}
