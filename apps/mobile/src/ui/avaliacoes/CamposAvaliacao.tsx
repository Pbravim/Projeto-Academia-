import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { generateId } from '../../shared/utils/generateId';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale } from '../shared/i18n';
import { useTheme } from '../shared/theme';

import {
  type CamposAvaliacao as Campos, camposMedida, camposTexto, dataValida, dobras, limiteItens, nascimentoValido, numeroDobra, numeroMedida,
} from './avaliacaoFormulario';
import { avaliacaoText } from './translations';

interface Props {
  campos: Campos;
  trocar: <K extends keyof Campos>(campo: K, valor: Campos[K]) => void;
  validar: boolean;
  bloqueado: boolean;
  ocultarData?: boolean;
}

export function CamposAvaliacao({ campos, trocar, validar, bloqueado, ocultarData }: Props) {
  const text = avaliacaoText[useLocale()];
  const styles = estilos(useTheme());
  return (
    <>
      {!ocultarData ? <Campo label={text.data} valor={campos.data} mudar={(valor) => trocar('data', valor)} max={10}
        erro={dataValida(campos.data.trim()) ? undefined : text.dataInvalida} {...{ validar, bloqueado }} /> : null}
      <Text accessibilityRole="header" style={styles.titulo}>{text.opcional}</Text>
      {camposTexto.map((campo) => (
        <Campo key={campo} label={text[campo]} valor={campos[campo]} mudar={(valor) => trocar(campo, valor)}
          max={4000} multiline {...{ validar, bloqueado }} />
      ))}
      <Text accessibilityRole="header" style={styles.titulo}>{text.medidas}</Text>
      {camposMedida.map((campo) => (
        <Campo key={campo} label={text[campo]} valor={campos[campo]} mudar={(valor) => trocar(campo, valor)}
          erro={campos[campo].trim() && numeroMedida(campos[campo]) === undefined ? text.medidaInvalida : undefined}
          numerico {...{ validar, bloqueado }} />
      ))}
      <Circunferencias {...{ campos, trocar, validar, bloqueado }} />
      <Composicao {...{ campos, trocar, validar, bloqueado }} />
      <Testes {...{ campos, trocar, validar, bloqueado }} />
    </>
  );
}

function substituir<T>(itens: T[], posicao: number, novo: T) {
  return itens.map((item, i) => i === posicao ? novo : item);
}

function Circunferencias({ campos, trocar, validar, bloqueado }: Props) {
  const { circunferencias } = campos;
  const text = avaliacaoText[useLocale()];
  const styles = estilos(useTheme());
  return (
    <View style={styles.grupo}>
      <Text accessibilityRole="header" style={styles.titulo}>{text.circunferencias}</Text>
      {circunferencias.map((linha, i) => (
        <View key={linha.chave} style={styles.linha}>
          <Campo label={`${text.nomeMedida} ${i + 1}`} valor={linha.nome} max={100}
            mudar={(nome) => trocar('circunferencias', substituir(circunferencias, i, { ...linha, nome }))}
            erro={linha.nome.trim() ? undefined : text.obrigatorio} {...{ validar, bloqueado }} />
          <Campo label={`${text.valorMedida} ${i + 1}`} valor={linha.valor} numerico
            mudar={(valor) => trocar('circunferencias', substituir(circunferencias, i, { ...linha, valor }))}
            erro={numeroMedida(linha.valor) === undefined ? text.medidaInvalida : undefined} {...{ validar, bloqueado }} />
          <SecondaryButton label={`${text.removerMedida} ${i + 1}`} disabled={bloqueado}
            onPress={() => trocar('circunferencias', circunferencias.filter((_, posicao) => posicao !== i))} />
        </View>
      ))}
      <SecondaryButton label={text.adicionarMedida} disabled={bloqueado || circunferencias.length >= limiteItens}
        onPress={() => trocar('circunferencias', [...circunferencias, { chave: generateId(), nome: '', valor: '' }])} />
    </View>
  );
}

/** Dobras cutâneas e o que a conta do % de gordura precisa: sexo e nascimento. Tudo opcional. */
function Composicao({ campos, trocar, validar, bloqueado }: Props) {
  const text = avaliacaoText[useLocale()];
  const styles = estilos(useTheme());
  return (
    <View style={styles.grupo}>
      <Text accessibilityRole="header" style={styles.titulo}>{text.dobras}</Text>
      <Text style={styles.label}>{text.dobrasDica}</Text>
      {dobras.map((dobra) => (
        <Campo key={dobra} label={`${text.dobra[dobra]} (mm)`} valor={campos.dobras[dobra]} numerico
          mudar={(valor) => trocar('dobras', { ...campos.dobras, [dobra]: valor })}
          erro={campos.dobras[dobra].trim() && numeroDobra(campos.dobras[dobra]) === undefined ? text.dobraInvalida : undefined}
          {...{ validar, bloqueado }} />
      ))}
      <Text style={styles.label}>{text.sexo}</Text>
      {(['masculino', 'feminino'] as const).map((sexo) => (
        <SecondaryButton key={sexo} disabled={bloqueado}
          label={campos.sexo === sexo ? `${text[sexo]} · ${text.selecionado}` : text[sexo]}
          onPress={() => trocar('sexo', campos.sexo === sexo ? '' : sexo)} />
      ))}
      <Campo label={text.nascimento} valor={campos.nascimento} mudar={(valor) => trocar('nascimento', valor)} max={10}
        erro={nascimentoValido(campos.nascimento, campos.data) ? undefined : text.nascimentoInvalido} {...{ validar, bloqueado }} />
    </View>
  );
}

const colunasTeste = [
  ['nome', 'nomeTeste', 100], ['resultado', 'resultado', 200], ['unidade', 'unidade', 40],
] as const;

function Testes({ campos, trocar, validar, bloqueado }: Props) {
  const { testes } = campos;
  const text = avaliacaoText[useLocale()];
  const styles = estilos(useTheme());
  return (
    <View style={styles.grupo}>
      <Text accessibilityRole="header" style={styles.titulo}>{text.testes}</Text>
      {testes.map((linha, i) => (
        <View key={linha.chave} style={styles.linha}>
          {colunasTeste.map(([campo, rótulo, max]) => (
            <Campo key={campo} label={`${text[rótulo]} ${i + 1}`} valor={linha[campo]} max={max}
              mudar={(atualizado) => trocar('testes', substituir(testes, i, { ...linha, [campo]: atualizado }))}
              erro={linha[campo].trim() ? undefined : text.obrigatorio} {...{ validar, bloqueado }} />
          ))}
          <SecondaryButton label={`${text.removerTeste} ${i + 1}`} disabled={bloqueado}
            onPress={() => trocar('testes', testes.filter((_, posicao) => posicao !== i))} />
        </View>
      ))}
      <SecondaryButton label={text.adicionarTeste} disabled={bloqueado || testes.length >= limiteItens}
        onPress={() => trocar('testes', [...testes, { chave: generateId(), nome: '', resultado: '', unidade: '' }])} />
    </View>
  );
}

function Campo({ label, valor, mudar, erro, validar, bloqueado, max, multiline, numerico }: {
  label: string;
  valor: string;
  mudar: (valor: string) => void;
  erro?: string;
  validar: boolean;
  bloqueado: boolean;
  max?: number;
  multiline?: boolean;
  numerico?: boolean;
}) {
  const [visitado, visitar] = useState(false);
  const c = useTheme();
  const styles = estilos(c);
  return (
    <View style={styles.campo}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        value={valor}
        editable={!bloqueado}
        onChangeText={mudar}
        onBlur={() => visitar(true)}
        maxLength={max}
        multiline={multiline}
        keyboardType={numerico ? 'decimal-pad' : 'default'}
        selectionColor={c.accentInk}
        style={[styles.input, multiline ? styles.multiline : null]}
      />
      {(validar || visitado) && erro ? (
        <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.label}>{erro}</Text>
      ) : null}
    </View>
  );
}

function estilos(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    campo: { gap: 4 },
    grupo: { gap: 8 },
    linha: { padding: 8, borderRadius: 12, borderWidth: 1, borderColor: c.cardBorder, gap: 8 },
    titulo: { color: c.textPrimary, fontSize: 16, fontWeight: '700' },
    label: { color: c.textPrimary, fontSize: 15 },
    input: {
      minHeight: 48, borderWidth: 1, borderColor: c.textSecondary, borderRadius: 12,
      paddingHorizontal: 10, paddingVertical: 8, fontSize: 16, color: c.textPrimary, backgroundColor: c.card,
    },
    multiline: { minHeight: 68, textAlignVertical: 'top' },
  });
}
