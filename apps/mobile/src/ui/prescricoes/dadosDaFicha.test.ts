import { describe, expect, it } from 'vitest';

import { dadosParaEditar, errosDosDados, lerDados, mascararData } from './dadosDaFicha';

const completos = { objetivo: 'Ganhar força', vigenciaInicio: '2027-01-05', vigenciaFim: '2027-02-01' };

describe('objetivo e período da ficha no editor', () => {
  it('abre com as datas no formato do idioma e volta às mesmas datas', () => {
    expect(dadosParaEditar(completos, 'pt-BR')).toEqual({ objetivo: 'Ganhar força', vigenciaInicio: '05/01/2027', vigenciaFim: '01/02/2027' });
    expect(dadosParaEditar(completos, 'en-US')).toMatchObject({ vigenciaInicio: '01/05/2027', vigenciaFim: '02/01/2027' });
    for (const idioma of ['pt-BR', 'en-US'] as const) expect(lerDados(dadosParaEditar(completos, idioma), idioma)).toEqual(completos);
    expect(dadosParaEditar({}, 'pt-BR')).toEqual({});
  });

  it('o que não foi tocado não vai; o apagado vai como null; o objetivo vai aparado', () => {
    expect(lerDados({}, 'pt-BR')).toEqual({});
    expect(lerDados({ objetivo: '  ', vigenciaFim: '' }, 'pt-BR')).toEqual({ objetivo: null, vigenciaFim: null });
    expect(lerDados({ objetivo: ' Força ' }, 'pt-BR')).toEqual({ objetivo: 'Força' });
  });

  it('põe as barras enquanto se digita e deixa apagar', () => {
    expect(['0', '05', '050', '05012', '05/01/2027', '05/'].map(mascararData)).toEqual(['0', '05', '05/0', '05/01/2', '05/01/2027', '05']);
  });

  it('recusa data incompleta ou fora do calendário e fim antes do início', () => {
    expect(errosDosDados({}, 'pt-BR')).toEqual({});
    expect(errosDosDados({ vigenciaInicio: '05/01' }, 'pt-BR')).toEqual({ vigenciaInicio: 'data' });
    expect(errosDosDados({ vigenciaFim: '30/02/2027' }, 'pt-BR')).toEqual({ vigenciaFim: 'data' });
    expect(errosDosDados({ vigenciaFim: '05/01/0020' }, 'pt-BR')).toEqual({ vigenciaFim: 'data' });
    expect(errosDosDados({ vigenciaInicio: '02/02/2027', vigenciaFim: '01/02/2027' }, 'pt-BR')).toEqual({ vigenciaFim: 'ordem' });
    expect(errosDosDados({ vigenciaInicio: '01/02/2027', vigenciaFim: '01/02/2027' }, 'pt-BR')).toEqual({});
    expect(lerDados({ vigenciaInicio: '05/01' }, 'pt-BR')).toBeNull();
  });
});
