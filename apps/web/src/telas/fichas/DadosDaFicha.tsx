import { useEffect, useRef } from 'react';

import { type CampoDeDados, DATA_INCOMPLETA, type DadosEmRascunho, errosDosDados, lerDataDaFicha, MAXIMO_DO_OBJETIVO } from './dados';

/** Para que serve a ficha e em que período ela vale: tudo opcional. */
export function DadosDaFicha({ dados, bloqueado, onMudar }: {
  dados: DadosEmRascunho; bloqueado: boolean; onMudar: (campo: CampoDeDados, valor: string) => void;
}) {
  const erros = errosDosDados(dados);
  return (
    <>
      <label htmlFor="ficha-objetivo">Para que serve (opcional)</label>
      <textarea id="ficha-objetivo" rows={2} maxLength={MAXIMO_DO_OBJETIVO} disabled={bloqueado} value={dados.objetivo ?? ''}
        placeholder="Ex.: ganhar força no supino antes do próximo bloco" aria-invalid={Boolean(erros.objetivo)} aria-describedby="ficha-objetivo-erro"
        onChange={(evento) => onMudar('objetivo', evento.target.value)} />
      <span id="ficha-objetivo-erro" className="erro-campo">{erros.objetivo}</span>
      <fieldset className="exercicio">
        <legend>Período da ficha</legend>
        <div className="numeros">
          <CampoDeData campo="vigenciaInicio" rotulo="Início (opcional)" valor={dados.vigenciaInicio} erro={erros.vigenciaInicio}
            bloqueado={bloqueado} onMudar={onMudar} />
          <CampoDeData campo="vigenciaFim" rotulo="Fim (opcional)" valor={dados.vigenciaFim} erro={erros.vigenciaFim} min={dados.vigenciaInicio}
            bloqueado={bloqueado} onMudar={onMudar} />
        </div>
      </fieldset>
    </>
  );
}

function CampoDeData({ campo, rotulo, valor = '', erro, min, bloqueado, onMudar }: {
  campo: 'vigenciaInicio' | 'vigenciaFim'; rotulo: string; valor?: string; erro?: string; min?: string; bloqueado: boolean;
  onMudar: (campo: CampoDeDados, valor: string) => void;
}) {
  const entrada = useRef<HTMLInputElement>(null);
  // Uma data pela metade não muda o valor do campo: por isso também se olha ao teclar e ao sair.
  const conferir = () => {
    const lido = entrada.current && lerDataDaFicha(entrada.current);
    if (lido !== null && lido !== valor) onMudar(campo, lido);
  };
  // O rascunho retomado não traz o pedaço digitado: o campo volta vazio, sem erro preso.
  useEffect(() => {
    if (valor === DATA_INCOMPLETA) conferir();
  }, []);
  return (
    <div className="numero">
      <label htmlFor={`ficha-${campo}`}>{rotulo}</label>
      <input ref={entrada} id={`ficha-${campo}`} type="date" min={min && min !== DATA_INCOMPLETA ? min : '2000-01-01'} max="2099-12-31"
        value={valor === DATA_INCOMPLETA ? '' : valor} disabled={bloqueado} aria-invalid={Boolean(erro)} aria-describedby={`ficha-${campo}-erro`}
        onChange={conferir} onKeyUp={conferir} onBlur={conferir} />
      <span id={`ficha-${campo}-erro`} className="erro-campo">{erro}</span>
    </div>
  );
}
