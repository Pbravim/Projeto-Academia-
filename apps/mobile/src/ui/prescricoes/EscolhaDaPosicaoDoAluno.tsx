import { Pressable, type StyleProp, Text, type TextStyle, View, type ViewStyle } from 'react-native';

import { useLocale, useT } from '../shared/i18n';

import type { BlocoEmRascunho } from './planoPrescritoModel';
import type { EscolhaDaPosicao, MudancaNoBloco, SituacaoDoAluno } from './posicaoDoAlunoModel';
import { CampoPrescricao, usePrescricaoUi } from './PrescricaoUi';

export interface EstilosDasOpcoes {
  linha: StyleProp<ViewStyle>; opcao: StyleProp<ViewStyle>; opcaoSelecionada: StyleProp<ViewStyle>;
  rotulo: StyleProp<TextStyle>; rotuloSelecionado: StyleProp<TextStyle>;
}

/** O personal diz em que bloco e semana o aluno continua: só aparece quando a versão nova mexe nos blocos. */
export function EscolhaDaPosicaoDoAluno({ situacao, mudancas, blocos, escolha, desabilitado, opcoes, escolher }: {
  situacao: SituacaoDoAluno; mudancas: MudancaNoBloco[]; blocos: BlocoEmRascunho[]; escolha: EscolhaDaPosicao | null;
  desabilitado: boolean; opcoes: EstilosDasOpcoes; escolher: (escolha: EscolhaDaPosicao) => void;
}) {
  const { texto, estilos } = usePrescricaoUi();
  const t = useT();
  const locale = useLocale();
  const posicao = texto.posicaoDoAluno;
  const atual = situacao.tipo !== 'posicao' ? posicao.situacao[situacao.tipo] : posicao.atual
    .replace('{bloco}', () => situacao.nome).replace('{semana}', String(situacao.semana ?? posicao.semanaDesconhecida))
    .replace('{data}', new Date(situacao.atualizadoEm).toLocaleDateString(locale));
  return (
    <View style={estilos.grupo}>
      <Text accessibilityRole="header" style={estilos.titulo}>{posicao.titulo}</Text>
      <Text style={estilos.texto}>{posicao.dica}</Text>
      {mudancas.map(({ indice, nome, tipo }) => (
        <Text key={`${indice}-${tipo}`} style={estilos.texto}>{`${t('plano.editor.bloco', { n: indice + 1 })} (${nome}): ${posicao.mudanca[tipo]}`}</Text>
      ))}
      <Text accessibilityLiveRegion="polite" style={estilos.texto}>{atual}</Text>
      <View style={opcoes.linha}>
        {blocos.map((bloco, indice) => {
          const selecionado = escolha?.chave === bloco.chave;
          return (
            <Pressable key={bloco.chave} testID={`posicao-${bloco.chave}`} accessibilityRole="button"
              accessibilityLabel={`${posicao.titulo} · ${t('plano.editor.bloco', { n: indice + 1 })}`}
              accessibilityState={{ selected: selecionado, disabled: desabilitado }} disabled={desabilitado}
              onPress={() => escolher({ chave: bloco.chave, semana: selecionado ? escolha.semana : '' })}
              style={[opcoes.opcao, selecionado ? opcoes.opcaoSelecionada : null]}>
              <Text style={[opcoes.rotulo, selecionado ? opcoes.rotuloSelecionado : null]}>{bloco.nome}</Text>
            </Pressable>
          );
        })}
      </View>
      {blocos.some((bloco) => bloco.chave === escolha?.chave) ? (
        <CampoPrescricao label={posicao.semana} value={escolha!.semana} maxLength={3} keyboardType="number-pad" editable={!desabilitado}
          onChangeText={(semana) => escolher({ chave: escolha!.chave, semana })} />
      ) : null}
    </View>
  );
}
