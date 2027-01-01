import { dadosDaVersao } from './prescricao-dados';

it('o tipo obriga a versão anterior a trazer os campos que serão mantidos', () => {
  const completa = { objetivo: 'Força', vigenciaInicio: null, vigenciaFim: null };
  expect(dadosDaVersao({}, completa)).toEqual(completa);
  // @ts-expect-error Uma consulta que esquecesse as datas as apagaria na versão seguinte.
  dadosDaVersao({}, { objetivo: 'Força' });
});
