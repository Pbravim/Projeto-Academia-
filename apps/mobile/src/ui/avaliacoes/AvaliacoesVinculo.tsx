import type { Avaliacao, PapelNoVinculo } from '@academia/contracts';
import { type ReactNode, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { AvaliacoesClient } from '../../infrastructure/avaliacoes/AvaliacoesApi';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale } from '../shared/i18n';
import { formatNumber } from '../shared/i18n/formatters';
import { useTheme } from '../shared/theme';

import { camposMedida, camposTexto } from './avaliacaoFormulario';
import { EditarAvaliacao } from './EditarAvaliacao';
import { avaliacaoText } from './translations';

interface Props { api: AvaliacoesClient; vinculoId: string; papel: PapelNoVinculo }
type Consulta = { estado: 'carregando' } | { estado: 'erro' } | { estado: 'pronto'; avaliacoes: Avaliacao[] };

export function AvaliacoesVinculo({ api, vinculoId, papel }: Props) {
  const [aberto, setAberto] = useState(false);
  const text = avaliacaoText[useLocale()];
  const styles = estilos(useTheme());
  const titulo = papel === 'personal' ? text.avaliacoes : text.recebidas;
  return (
    <View style={styles.grupo}>
      <Alternar label={aberto ? text.fechar : titulo} aberto={aberto} onPress={() => setAberto(!aberto)} />
      {aberto ? <AvaliacoesConteudo {...{ api, vinculoId, papel }} /> : null}
    </View>
  );
}

function AvaliacoesConteudo({ api, vinculoId, papel }: Props) {
  const text = avaliacaoText[useLocale()];
  const styles = estilos(useTheme());
  const [tentativa, setTentativa] = useState(0);
  const [consulta, setConsulta] = useState<Consulta>({ estado: 'carregando' });
  const [selecao, setSelecao] = useState<{ avaliacao?: Avaliacao } | null>(null);
  const [publicada, setPublicada] = useState(false);
  const personal = papel === 'personal';

  useEffect(() => {
    let atual = true;
    void api.listar(vinculoId, papel).then(
      (avaliacoes) => { if (atual) setConsulta({ estado: 'pronto', avaliacoes }); },
      () => { if (atual) setConsulta({ estado: 'erro' }); },
    );
    return () => { atual = false; };
  }, [api, papel, tentativa, vinculoId]);

  if (consulta.estado === 'carregando') {
    return <Text accessibilityLiveRegion="polite" style={styles.texto}>{text.carregar}</Text>;
  }
  if (consulta.estado === 'erro') {
    return (
      <>
        <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.texto}>{text.erroConsulta}</Text>
        <SecondaryButton label={text.repetir} onPress={() => {
          setConsulta({ estado: 'carregando' });
          setTentativa((n) => n + 1);
        }} />
      </>
    );
  }

  function guardar(avaliacao: Avaliacao) {
    setConsulta((atual) => {
      if (atual.estado !== 'pronto') return atual;
      const lista = [...atual.avaliacoes.filter((item) => item.id !== avaliacao.id), avaliacao];
      lista.sort((a, b) => b.data.localeCompare(a.data) || a.id.localeCompare(b.id));
      return { estado: 'pronto', avaliacoes: lista };
    });
  }

  if (selecao) {
    return <EditarAvaliacao api={api} vinculoId={vinculoId} avaliacao={selecao.avaliacao} onSalvar={guardar}
      onVoltar={() => setSelecao(null)}
      onPublicar={(avaliacao) => { guardar(avaliacao); setSelecao(null); setPublicada(true); }} />;
  }
  return (
    <>
      {publicada ? <Text accessibilityLiveRegion="polite" style={styles.status}>{text.publicada}</Text> : null}
      {consulta.avaliacoes.length === 0 ? (
        <Text accessibilityLiveRegion="polite" style={styles.texto}>{personal ? text.vazias : text.vaziasAluno}</Text>
      ) : null}
      {consulta.avaliacoes.map((avaliacao) => (
        <ItemAvaliacao key={avaliacao.id} avaliacao={avaliacao} onEditar={() => {
          setPublicada(false);
          setSelecao({ avaliacao });
        }} />
      ))}
      {personal ? <SecondaryButton label={text.nova} onPress={() => { setPublicada(false); setSelecao({}); }} /> : null}
    </>
  );
}

function ItemAvaliacao({ avaliacao, onEditar }: { avaliacao: Avaliacao; onEditar: () => void }) {
  const [aberto, setAberto] = useState(false);
  const locale = useLocale();
  const text = avaliacaoText[locale];
  const data = new Date(avaliacao.data).toLocaleDateString(locale, {
    day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC',
  });
  if (!avaliacao.publicadaEm) {
    return <SecondaryButton label={`${text.rascunho} · ${data}`} onPress={onEditar} />;
  }
  return (
    <>
      <Alternar label={`${text.avaliacao} · ${data}`} aberto={aberto} onPress={() => setAberto(!aberto)} />
      {aberto ? <Detalhes avaliacao={avaliacao} /> : null}
    </>
  );
}

function Detalhes({ avaliacao }: { avaliacao: Avaliacao }) {
  const locale = useLocale();
  const text = avaliacaoText[locale];
  const styles = estilos(useTheme());
  const itens: ReactNode[] = [];
  for (const campo of camposTexto) {
    const valor = avaliacao[campo];
    if (valor) itens.push(<Dado key={campo} label={text[campo]} valor={valor} />);
  }
  for (const campo of camposMedida) {
    const valor = avaliacao[campo];
    if (valor !== undefined) {
      const unidade = campo === 'pesoKg' ? 'kg' : 'cm';
      itens.push(<Dado key={campo} label={text[campo]} valor={`${formatNumber(valor, locale)} ${unidade}`} />);
    }
  }
  avaliacao.circunferencias?.forEach(({ nome, valorCm }, i) => {
    itens.push(<Dado key={`circunferencia-${i}`} label={nome} valor={`${formatNumber(valorCm, locale)} cm`} />);
  });
  avaliacao.testes?.forEach(({ nome, resultado, unidade }, i) => {
    itens.push(<Dado key={`teste-${i}`} label={nome} valor={`${resultado} ${unidade}`} />);
  });
  return <View style={styles.detalhes}>{itens.length ? itens : <Text style={styles.texto}>{text.dadosVazios}</Text>}</View>;
}

function Dado({ label, valor }: { label: string; valor: string }) {
  const styles = estilos(useTheme());
  return (
    <View>
      <Text style={styles.status}>{label}</Text>
      <Text style={styles.texto}>{valor}</Text>
    </View>
  );
}

function Alternar({ label, aberto, onPress }: { label: string; aberto: boolean; onPress: () => void }) {
  const c = useTheme();
  const styles = estilos(c);
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: aberto }} onPress={onPress}
      style={({ pressed }) => [styles.botao, pressed ? { opacity: c.pressedOpacity } : null]}>
      <Text style={styles.botaoTexto}>{label}</Text>
    </Pressable>
  );
}

function estilos(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    grupo: { gap: 8 },
    detalhes: { gap: 8, padding: 12, backgroundColor: c.card, borderRadius: 12 },
    texto: { color: c.textPrimary, fontSize: 15 },
    status: { color: c.textPrimary, fontSize: 15, fontWeight: '700' },
    botao: {
      minHeight: 48, padding: 12, borderRadius: 14, borderWidth: 1.5,
      borderColor: c.textPrimary, alignItems: 'center', justifyContent: 'center',
    },
    botaoTexto: { color: c.textPrimary, fontSize: 14, fontWeight: '700', textAlign: 'center' },
  });
}
