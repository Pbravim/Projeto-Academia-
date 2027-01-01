import { useState } from 'react';
import { Text, View } from 'react-native';

import { useLocale } from '../shared/i18n';

import { type DadosEmEdicao, errosDosDados, mascararData, MAXIMO_DO_OBJETIVO } from './dadosDaFicha';
import { CampoPrescricao, usePrescricaoUi } from './PrescricaoUi';

const DATA_COMPLETA = 10;

/** Para que serve a ficha e em que período ela vale: tudo opcional. */
export function EditarDadosDaFicha({ dados, bloqueado, mudar }: {
  dados: DadosEmEdicao; bloqueado: boolean; mudar: (campos: DadosEmEdicao) => void;
}) {
  const { texto } = usePrescricaoUi();
  const erros = errosDosDados(dados, useLocale());
  return (
    <>
      <CampoPrescricao label={texto.objetivoOpcional} value={dados.objetivo ?? ''} maxLength={MAXIMO_DO_OBJETIVO} multiline editable={!bloqueado}
        onChangeText={(objetivo) => mudar({ objetivo })} />
      <CampoDeData rotulo={texto.vigenciaInicioOpcional} valor={dados.vigenciaInicio} erro={erros.vigenciaInicio} bloqueado={bloqueado}
        mudar={(vigenciaInicio) => mudar({ vigenciaInicio })} />
      <CampoDeData rotulo={texto.vigenciaFimOpcional} valor={dados.vigenciaFim} erro={erros.vigenciaFim} bloqueado={bloqueado}
        mudar={(vigenciaFim) => mudar({ vigenciaFim })} />
    </>
  );
}

function CampoDeData({ rotulo, valor = '', erro, bloqueado, mudar }: {
  rotulo: string; valor?: string; erro?: 'data' | 'ordem'; bloqueado: boolean; mudar: (valor: string) => void;
}) {
  const { texto, estilos } = usePrescricaoUi();
  const [digitando, setDigitando] = useState(false);
  // A data pela metade só é erro quando a pessoa sai do campo.
  const mensagem = erro && (erro === 'ordem' ? texto.erroPeriodo : texto.erroDataDaFicha);
  const visivel = mensagem && !(digitando && valor.length < DATA_COMPLETA);
  return (
    <View style={estilos.grupo}>
      <CampoPrescricao label={rotulo} value={valor} placeholder={texto.formatoDaData} keyboardType="number-pad" maxLength={DATA_COMPLETA}
        accessibilityHint={mensagem} editable={!bloqueado} onFocus={() => setDigitando(true)} onBlur={() => setDigitando(false)}
        onChangeText={(novo) => mudar(mascararData(novo))} />
      {visivel ? <Text accessibilityRole="alert" style={estilos.erro}>{mensagem}</Text> : null}
    </View>
  );
}
