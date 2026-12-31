import { CAMPOS, lerNumero } from './conteudo';
import { alterarCampo, alterarLinha, camposDoTipo, type Linha, metodosDoTipo, mover, type Rascunho, remover } from './rascunho';

const METODOS = { drop_set: 'Drop-set', piramide: 'Pirâmide', rest_pause: 'Rest-pause' } as const;

export function LinhaDaFicha({ linha, indice, total, agrupavel, bloqueado, onAlterar }: {
  linha: Linha;
  indice: number;
  total: number;
  /** Há antes deste um exercício com que ele pode ser feito em sequência. */
  agrupavel: boolean;
  bloqueado: boolean;
  onAlterar: (mudanca: (atual: Rascunho) => Rascunho) => void;
}) {
  const metodos = metodosDoTipo(linha.tipo);
  const id = (nome: string) => `ficha-${linha.id}-${nome}`;
  return (
    <li className="linha linha-parada">
      <fieldset className="exercicio" disabled={bloqueado}>
        <legend className="linha-nome">{indice + 1}. {linha.nome}{linha.proprio ? ' · Exercício próprio' : ''}</legend>
        {linha.agrupado && <p className="linha-apoio">Em sequência com o exercício anterior</p>}
        <div className="numeros">
          {camposDoTipo(linha.tipo).map((campo) => (
            <div key={campo} className="numero">
              <label htmlFor={id(campo)}>{CAMPOS[campo].rotulo}</label>
              <input id={id(campo)} inputMode={CAMPOS[campo].decimal ? 'decimal' : 'numeric'} value={linha.campos[campo] ?? ''}
                aria-invalid={lerNumero(campo, linha.campos[campo]) === null}
                onChange={(evento) => onAlterar((atual) => alterarCampo(atual, linha.id, campo, evento.target.value))} />
            </div>
          ))}
          {metodos.length > 0 && (
            <div className="numero">
              <label htmlFor={id('metodo')}>Método</label>
              <select id={id('metodo')} value={linha.metodo}
                onChange={(evento) => onAlterar((atual) => alterarLinha(atual, linha.id, { metodo: evento.target.value as Linha['metodo'] }))}>
                <option value="">Normal</option>
                {metodos.map((metodo) => <option key={metodo} value={metodo}>{METODOS[metodo]}</option>)}
              </select>
            </div>
          )}
        </div>
        {agrupavel && (
          <label className="marcar">
            <input type="checkbox" checked={linha.agrupado}
              onChange={(evento) => onAlterar((atual) => alterarLinha(atual, linha.id, { agrupado: evento.target.checked }))} />
            Fazer em sequência com o anterior (bi-set, tri-set ou circuito)
          </label>
        )}
        {(linha.proprio || linha.temInstrucoes || linha.instrucoes) && (
          <>
            <label htmlFor={id('instrucoes')}>Instruções de execução</label>
            <textarea id={id('instrucoes')} maxLength={2000} rows={3} value={linha.instrucoes}
              onChange={(evento) => onAlterar((atual) => alterarLinha(atual, linha.id, { instrucoes: evento.target.value }))} />
          </>
        )}
        <div className="confirmar">
          <button type="button" className="discreto" aria-label={`Mover ${linha.nome} para cima`} disabled={indice === 0}
            onClick={() => onAlterar((atual) => mover(atual, linha.id, -1))}>↑ Subir</button>
          <button type="button" className="discreto" aria-label={`Mover ${linha.nome} para baixo`} disabled={indice === total - 1}
            onClick={() => onAlterar((atual) => mover(atual, linha.id, 1))}>↓ Descer</button>
          <button type="button" className="discreto" aria-label={`Remover ${linha.nome}`}
            onClick={() => onAlterar((atual) => remover(atual, linha.id))}>Remover</button>
        </div>
      </fieldset>
    </li>
  );
}
