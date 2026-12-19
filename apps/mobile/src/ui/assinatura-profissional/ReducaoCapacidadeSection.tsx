import type { ConsultaReducaoCapacidade, VinculoNaReducaoCapacidade } from '@academia/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { type ReducaoCapacidadeApi, ReducaoCapacidadeApiError } from '../../infrastructure/assinatura-profissional/ReducaoCapacidadeApi';
import { PrimaryButton } from '../shared/components/PrimaryButton';
import { useLocale } from '../shared/i18n';
import { useTheme } from '../shared/theme';

import { reducaoCapacidadeText } from './reducaoCapacidadeText';

export type ReducaoCapacidadeClient = Pick<ReducaoCapacidadeApi, 'consultar' | 'escolher'>;
type Texto = (typeof reducaoCapacidadeText)['pt-BR'];
type Gravacao = 'salvando' | 'salva' | 'erroSalvar' | keyof Texto['recusa'];

const escolhidosDe = (consulta: ConsultaReducaoCapacidade) => consulta.vinculos.filter(({ escolhido }) => escolhido).map(({ id }) => id);
const mesmos = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id) => b.includes(id));

/**
 * Redução do limite de alunos ativos: o resultado (vínculos em Modo de consulta), a capacidade
 * futura e a escolha prévia de quem continua ativo. Tudo como o servidor informa; sem redução
 * aplicada nem programada, a seção não aparece.
 */
export function ReducaoCapacidadeSection({ api }: { api: ReducaoCapacidadeClient }) {
  const locale = useLocale();
  const text = reducaoCapacidadeText[locale];
  const styles = makeStyles(useTheme());
  const [consulta, setConsulta] = useState<ConsultaReducaoCapacidade | 'carregando' | 'erro'>('carregando');
  const [escolhidos, setEscolhidos] = useState<string[]>([]);
  const [gravacao, setGravacao] = useState<Gravacao>();
  // Resposta de uma montagem (ou de um `api`) anterior é descartada.
  const geracao = useRef(0);

  const receber = useCallback((resposta: ConsultaReducaoCapacidade) => {
    setConsulta(resposta);
    setEscolhidos(escolhidosDe(resposta));
  }, []);

  const consultar = useCallback(async () => {
    const minha = geracao.current;
    try {
      const resposta = await api.consultar();
      if (geracao.current === minha) receber(resposta);
    } catch {
      if (geracao.current === minha) setConsulta('erro');
    }
  }, [api, receber]);

  useEffect(() => {
    void consultar();
    return () => { geracao.current += 1; };
  }, [consultar]);

  const salvar = async () => {
    const minha = geracao.current;
    setGravacao('salvando');
    try {
      const resposta = await api.escolher(escolhidos);
      if (geracao.current !== minha) return;
      receber(resposta);
      setGravacao('salva');
    } catch (erro) {
      if (geracao.current !== minha) return;
      const recusa = erro instanceof ReducaoCapacidadeApiError ? erro.code : undefined;
      setGravacao(recusa ?? 'erroSalvar');
      // A recusa quer dizer que a lista mudou no servidor: recarrega o que vale agora.
      if (recusa) void consultar();
    }
  };

  if (consulta === 'carregando') return null;
  if (consulta === 'erro') {
    return (
      <View style={styles.section}>
        <Text accessibilityRole="alert" style={styles.message}>{text.erro}</Text>
        <PrimaryButton label={text.tentar} onPress={() => { void consultar(); }} />
      </View>
    );
  }

  const { limiteAlunosAtivos: limite, limiteFuturo, vinculosAtivos, vinculosEmConsulta } = consulta;
  if (limite == null || limiteFuturo == null) return null;
  const programada = limiteFuturo < limite;
  if (!programada && vinculosEmConsulta === 0) return null;

  const alternar = (id: string) => {
    setGravacao(undefined);
    setEscolhidos((atuais) => (atuais.includes(id) ? atuais.filter((outro) => outro !== id) : [...atuais, id]));
  };

  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={styles.title}>{text.titulo}</Text>
      {vinculosEmConsulta > 0 ? <ResultadoDaReducao consulta={consulta} limite={limite} /> : null}
      {programada ? <CapacidadeFutura consulta={consulta} limiteFuturo={limiteFuturo} cabe={vinculosAtivos <= limiteFuturo} /> : null}
      {programada && vinculosAtivos > limiteFuturo ? (
        <EscolhaDosVinculos
          consulta={consulta}
          limiteFuturo={limiteFuturo}
          escolhidos={escolhidos}
          gravacao={gravacao}
          onAlternar={alternar}
          onSalvar={() => { void salvar(); }}
        />
      ) : null}
    </View>
  );
}

/** Texto, estilos e formatação compartilhados pelas partes da seção. */
function useApresentacao() {
  const locale = useLocale();
  const text = reducaoCapacidadeText[locale];
  return {
    text,
    styles: makeStyles(useTheme()),
    data: (iso: string) => new Date(iso).toLocaleDateString(locale),
    nome: (vinculo: VinculoNaReducaoCapacidade) => vinculo.nome ?? text.semNome,
  };
}

/** Resultado da redução já aplicada: quem está em Modo de consulta e a prioridade de reativação. */
function ResultadoDaReducao({ consulta, limite }: { consulta: ConsultaReducaoCapacidade; limite: number }) {
  const { text, styles, nome } = useApresentacao();
  return (
    <>
      <Text accessibilityRole="alert" style={styles.warning}>{text.emConsulta(consulta.vinculosEmConsulta, limite)}</Text>
      {consulta.vinculos.filter((vinculo) => vinculo.emConsulta).map((vinculo) => (
        <Text key={vinculo.id} style={styles.message}>{`${nome(vinculo)} · ${text.situacaoEmConsulta}`}</Text>
      ))}
      <Text style={styles.meta}>{text.prioridade}</Text>
    </>
  );
}

/** Redução programada: o limite que passa a valer e a partir de quando. */
function CapacidadeFutura({ consulta, limiteFuturo, cabe }: { consulta: ConsultaReducaoCapacidade; limiteFuturo: number; cabe: boolean }) {
  const { text, styles, data } = useApresentacao();
  return (
    <>
      <Text style={styles.warning}>{text.capacidadeFutura(limiteFuturo, consulta.reducaoEm && data(consulta.reducaoEm))}</Text>
      {cabe ? <Text style={styles.message}>{text.semExcedente}</Text> : null}
    </>
  );
}

interface EscolhaProps {
  consulta: ConsultaReducaoCapacidade;
  limiteFuturo: number;
  escolhidos: readonly string[];
  gravacao: Gravacao | undefined;
  onAlternar: (id: string) => void;
  onSalvar: () => void;
}

const ANDAMENTO: readonly Gravacao[] = ['salvando', 'salva', 'erroSalvar'];

/** Escolha prévia de quem continua ativo; a previsão de cada vínculo é a que o servidor devolveu. */
function EscolhaDosVinculos({ consulta, limiteFuturo, escolhidos, gravacao, onAlternar, onSalvar }: EscolhaProps) {
  const { text, styles, data, nome } = useApresentacao();
  const mensagem = gravacao === undefined ? undefined
    : ANDAMENTO.includes(gravacao) ? text[gravacao as 'salvando' | 'salva' | 'erroSalvar'] : text.recusa[gravacao as keyof Texto['recusa']];
  return (
    <>
      <Text style={styles.message}>{text.escolha(limiteFuturo)}</Text>
      {consulta.vinculos.filter((vinculo) => !vinculo.emConsulta).map((vinculo) => {
        const marcado = escolhidos.includes(vinculo.id);
        const cheio = !marcado && escolhidos.length >= limiteFuturo;
        return (
          <Pressable
            key={vinculo.id}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: marcado, disabled: cheio }}
            accessibilityLabel={nome(vinculo)}
            disabled={cheio}
            onPress={() => onAlternar(vinculo.id)}
            style={[styles.row, cheio ? styles.disabled : null]}
          >
            <Text style={styles.check}>{marcado ? '☑' : '☐'}</Text>
            <View style={styles.rowText}>
              <Text style={styles.name}>{nome(vinculo)}</Text>
              <Text style={styles.meta}>
                {`${text.desde(data(vinculo.iniciadoEm))} · ${vinculo.ativoNoLimiteFuturo ? text.continuaAtivo : text.passaParaConsulta}`}
              </Text>
            </View>
          </Pressable>
        );
      })}
      <Text accessibilityLiveRegion="polite" style={styles.message}>{text.escolhidos(escolhidos.length, limiteFuturo)}</Text>
      {mensagem ? <Text accessibilityLiveRegion="polite" style={styles.message}>{mensagem}</Text> : null}
      <PrimaryButton
        label={text.salvar}
        disabled={gravacao === 'salvando' || mesmos(escolhidos, escolhidosDe(consulta))}
        onPress={onSalvar}
      />
    </>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    section: { gap: 8, marginTop: 8 },
    title: { fontSize: 17, fontWeight: '700', color: c.textPrimary },
    message: { fontSize: 15, color: c.textSecondary },
    warning: { fontSize: 15, fontWeight: '700', color: c.textPrimary },
    meta: { fontSize: 13, color: c.textMeta },
    row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
    rowText: { flex: 1, gap: 2 },
    check: { fontSize: 20, color: c.textPrimary },
    name: { fontSize: 15, color: c.textPrimary },
    disabled: { opacity: 0.5 },
  });
}
