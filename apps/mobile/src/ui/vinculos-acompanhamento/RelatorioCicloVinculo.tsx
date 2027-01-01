import type { CompartilhamentoRelatorioCiclo, PapelNoVinculo, RelatorioCicloRecebido, RelatoriosCicloDoVinculo } from '@academia/contracts';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { RecusasDoEnvioDoRelatorio } from '../../application/plano/RecusasDoEnvioDoRelatorio';
import { lerNomeDoBloco, semanaSemPrevisto, temPrevistoDesconhecido } from '../../domain/plano/marcasDoRelatorio';
import type { RelatoriosCicloClient } from '../../infrastructure/plano/RelatoriosCicloApi';
import { muscleGroupLabel } from '../exercises/muscleGroupLabel';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale, useT } from '../shared/i18n';
import { useTheme } from '../shared/theme';

const textos = {
  'pt-BR': {
    titulo: 'Compartilhar o relatório do ciclo',
    descricao: 'Seu personal passa a ver a aderência, o volume, as cargas e o peso, o percentual de gordura e as medidas do ciclo do plano que ele publicou. Fotos não são enviadas.',
    ligado: 'Ligado desde', desligado: 'Desligado', ligar: 'Ligar compartilhamento', desligar: 'Desligar e apagar a cópia',
    encerrado: 'O vínculo terminou, mas a cópia do relatório continua guardada até você desligar.',
    encerradoSemSaber: 'O vínculo terminou. Se o compartilhamento ficou ligado, a cópia do relatório continua guardada até você desligar.',
    somenteLeitura: 'Este acompanhamento está somente para leitura no momento. O relatório do ciclo não está sendo enviado.',
    salvando: 'Salvando…', carregando: 'Consultando…', erro: 'Não foi possível consultar. Tente novamente com conexão.',
    erroSalvar: 'Não foi possível salvar. Tente novamente com conexão.', tentar: 'Tentar novamente',
    recebido: 'Relatório do ciclo', naoCompartilha: 'O aluno não compartilha o relatório do ciclo.',
    vazio: 'O aluno compartilha, mas nenhum relatório chegou ainda.', atualizado: 'Atualizado em',
    ver: 'Ver relatório', ocultar: 'Ocultar relatório', periodo: 'Período', semFim: 'sem fim previsto',
    aderencia: 'Aderência', de: 'de', dias: 'dias previstos', semPrevisto: 'nada previsto',
    semanas: 'Por semana', semana: 'Semana', parcial: 'em andamento', blocos: 'Por bloco', series: 'séries', futuro: 'ainda não começou',
    volume: 'Volume por grupo', total: 'Séries no ciclo', cargas: 'Evolução de carga', sessoes: 'sessões',
    medidas: 'Peso e medidas', semMedicao: 'sem medição',
    estado: { 'nao-iniciado': 'Ainda não começou', 'em-andamento': 'Em andamento', encerrado: 'Encerrado' },
    indisponivel: 'não disponível',
    marcas: {
      anterior: ' (antes da mudança do plano)', anteriorSemPrevistos: ' (antes da mudança do plano)',
      antesDaPosicao: ' (antes de onde o aluno continuou)', comecouAntes: '',
    },
  },
  en: {
    titulo: 'Share the cycle report',
    descricao: 'Your trainer will see adherence, volume, loads, weight, body fat percentage and measurements for the cycle of the plan they published. Photos are not sent.',
    ligado: 'On since', desligado: 'Off', ligar: 'Turn sharing on', desligar: 'Turn off and delete the copy',
    encerrado: 'This relationship ended, but the report copy stays stored until you turn sharing off.',
    encerradoSemSaber: 'This relationship ended. If sharing was left on, the report copy stays stored until you turn it off.',
    somenteLeitura: 'This coaching relationship is read-only right now. The cycle report is not being sent.',
    salvando: 'Saving…', carregando: 'Loading…', erro: 'Could not load. Try again while connected.',
    erroSalvar: 'Could not save. Try again while connected.', tentar: 'Try again',
    recebido: 'Cycle report', naoCompartilha: 'The client does not share the cycle report.',
    vazio: 'The client shares it, but no report has arrived yet.', atualizado: 'Updated on',
    ver: 'View report', ocultar: 'Hide report', periodo: 'Period', semFim: 'no planned end',
    aderencia: 'Adherence', de: 'of', dias: 'planned days', semPrevisto: 'nothing planned',
    semanas: 'By week', semana: 'Week', parcial: 'in progress', blocos: 'By block', series: 'sets', futuro: 'not started yet',
    volume: 'Volume by group', total: 'Sets in the cycle', cargas: 'Load progress', sessoes: 'sessions',
    medidas: 'Weight and measurements', semMedicao: 'no measurement',
    estado: { 'nao-iniciado': 'Not started', 'em-andamento': 'In progress', encerrado: 'Finished' },
    indisponivel: 'not available',
    marcas: {
      anterior: ' (before the plan change)', anteriorSemPrevistos: ' (before the plan change)',
      antesDaPosicao: ' (before where the client continued)', comecouAntes: '',
    },
  },
};
type Texto = typeof textos['pt-BR'];
type Recusas = Pick<RecusasDoEnvioDoRelatorio, 'recusado' | 'acompanhar'>;

/** O que o cartão do vínculo recebe para mostrar o relatório do ciclo. */
export interface RelatoriosCicloDoCartao { api: RelatoriosCicloClient; aoLigar?: () => void; recusas?: Recusas }

interface Props {
  api: RelatoriosCicloClient;
  vinculoId: string;
  papel: PapelNoVinculo;
  ativo: boolean;
  /** Chamado depois que o aluno liga: é a hora de mandar a primeira cópia. */
  aoLigar?: () => void;
  /** Os envios recusados porque o acompanhamento está só para leitura (#150). */
  recusas?: Recusas;
}

const semRecusas: Recusas = { recusado: () => false, acompanhar: () => () => undefined };

/** P5: o aluno escolhe compartilhar o relatório do ciclo neste vínculo; o personal lê a cópia recebida. */
export function RelatorioCicloVinculo(props: Props) {
  return props.papel === 'aluno' ? <EscolhaDoAluno {...props} /> : props.ativo ? <RecebidosDoPersonal {...props} /> : null;
}

/** Carrega de novo quando o vínculo muda e ignora a resposta que chega depois da troca. */
function useConsulta<T>(ler: () => Promise<T>) {
  const [dados, setDados] = useState<T | null>(null);
  const [erro, setErro] = useState(false);
  const pedido = useRef(0);
  const carregar = useCallback(async () => {
    const atual = ++pedido.current;
    setErro(false);
    try {
      const lido = await ler();
      if (atual === pedido.current) setDados(lido);
    } catch {
      if (atual === pedido.current) setErro(true);
    }
  }, [ler]);
  useEffect(() => {
    setDados(null);
    void carregar();
    return () => { pedido.current += 1; };
  }, [carregar]);
  return { dados, setDados, erro, carregar };
}

function EscolhaDoAluno({ api, vinculoId, ativo, aoLigar, recusas = semRecusas }: Props) {
  const locale = useLocale();
  const text = textos[locale === 'pt-BR' ? 'pt-BR' : 'en'];
  const styles = makeStyles(useTheme());
  const ler = useCallback(() => api.compartilhamento(vinculoId), [api, vinculoId]);
  const { dados, setDados, erro, carregar } = useConsulta<CompartilhamentoRelatorioCiclo>(ler);
  const [salvando, setSalvando] = useState(false);
  const [erroSalvar, setErroSalvar] = useState(false);
  const envioRecusado = useSyncExternalStore(recusas.acompanhar, () => recusas.recusado(vinculoId));

  async function alterar(compartilhando: boolean) {
    setSalvando(true);
    setErroSalvar(false);
    try {
      setDados(await api.alterar(vinculoId, compartilhando));
      if (compartilhando) aoLigar?.();
    } catch {
      setErroSalvar(true);
    } finally {
      setSalvando(false);
    }
  }

  // Vínculo encerrado com o compartilhamento desligado: não há o que mostrar nem o que ligar.
  // Enquanto consulta, nada aparece; se a consulta falha, o aviso fica, para o aluno poder tentar de novo e desligar.
  if (!ativo && !erro && !dados?.compartilhando) return null;
  return (
    <View style={styles.secao}>
      <Text accessibilityRole="header" style={styles.titulo}>{text.titulo}</Text>
      <Text style={styles.detalhe}>{ativo ? text.descricao : dados?.compartilhando ? text.encerrado : text.encerradoSemSaber}</Text>
      {erro ? (
        <>
          <Text accessibilityRole="alert" style={styles.erro}>{text.erro}</Text>
          <SecondaryButton label={text.tentar} onPress={() => { void carregar(); }} />
        </>
      ) : !dados ? <Text style={styles.detalhe}>{text.carregando}</Text> : (
        <>
          <Text accessibilityLiveRegion="polite" style={styles.estado}>
            {dados.compartilhando && dados.desde ? `${text.ligado} ${new Date(dados.desde).toLocaleDateString(locale)}` : text.desligado}
          </Text>
          {/* Só para leitura: repetir não muda a resposta, então o aviso vem sem botão; desligar segue disponível. */}
          {ativo && dados.compartilhando && envioRecusado ? <Text accessibilityRole="alert" style={styles.erro}>{text.somenteLeitura}</Text> : null}
          {erroSalvar ? <Text accessibilityRole="alert" style={styles.erro}>{text.erroSalvar}</Text> : null}
          <SecondaryButton
            label={salvando ? text.salvando : dados.compartilhando ? text.desligar : text.ligar}
            disabled={salvando}
            onPress={() => { void alterar(!dados.compartilhando); }}
          />
        </>
      )}
    </View>
  );
}

function RecebidosDoPersonal({ api, vinculoId }: Props) {
  const locale = useLocale();
  const text = textos[locale === 'pt-BR' ? 'pt-BR' : 'en'];
  const styles = makeStyles(useTheme());
  const ler = useCallback(() => api.recebidos(vinculoId), [api, vinculoId]);
  const { dados, erro, carregar } = useConsulta<RelatoriosCicloDoVinculo>(ler);
  const [aberto, setAberto] = useState<string | null>(null);

  return (
    <View style={styles.secao}>
      <Text accessibilityRole="header" style={styles.titulo}>{text.recebido}</Text>
      {erro ? (
        <>
          <Text accessibilityRole="alert" style={styles.erro}>{text.erro}</Text>
          <SecondaryButton label={text.tentar} onPress={() => { void carregar(); }} />
        </>
      ) : !dados ? <Text style={styles.detalhe}>{text.carregando}</Text>
        : !dados.compartilhando ? <Text style={styles.detalhe}>{text.naoCompartilha}</Text>
          : dados.relatorios.length === 0 ? <Text style={styles.detalhe}>{text.vazio}</Text>
            : dados.relatorios.map((relatorio) => (
              <View key={relatorio.planoId} style={styles.relatorio}>
                <Text style={styles.estado}>{relatorio.nomePlano || text.recebido}</Text>
                <Text style={styles.detalhe}>{text.atualizado} {new Date(relatorio.atualizadoEm).toLocaleString(locale)}</Text>
                <SecondaryButton
                  label={aberto === relatorio.planoId ? text.ocultar : text.ver}
                  onPress={() => setAberto(aberto === relatorio.planoId ? null : relatorio.planoId)}
                />
                {aberto === relatorio.planoId ? <Conteudo relatorio={relatorio} text={text} locale={locale} /> : null}
              </View>
            ))}
    </View>
  );
}

function dataCivil(valor: string, locale: string) {
  const [ano, mes, dia] = valor.split('-').map(Number);
  return new Date(ano, mes - 1, dia).toLocaleDateString(locale);
}

const numero = (valor: number, locale: string) => valor.toLocaleString(locale, { maximumFractionDigits: 1 });

function linhaDeAderencia(a: { previstos: number; cumpridos: number; percentual: number | null }, text: Texto) {
  return a.percentual === null ? text.semPrevisto : `${a.percentual}% (${a.cumpridos} ${text.de} ${a.previstos} ${text.dias})`;
}

/** O relatório recebido, só para leitura: os mesmos números que o aluno vê no aparelho dele. */
function Conteudo({ relatorio: r, text, locale }: { relatorio: RelatorioCicloRecebido; text: Texto; locale: string }) {
  const nomeDoBloco = (gravado: string) => {
    const { nome, marca } = lerNomeDoBloco(gravado);
    return marca ? `${nome}${text.marcas[marca]}` : nome;
  };
  const styles = makeStyles(useTheme());
  const t = useT();
  // Os mesmos nomes e unidades que o aluno vê no relatório dele.
  const nomeDaMedida = (chave: string) => (chave === 'peso' ? t('plano.relatorio.peso') : chave === 'gordura' ? t('medidas.gordura') : t(`medidas.${chave}` as Parameters<typeof t>[0]));
  const unidade = (chave: string) => (chave === 'peso' ? 'kg' : chave === 'gordura' ? '%' : chave.startsWith('dobra.') ? 'mm' : 'cm');
  const ponto = (p: { valor: number; data: string } | null, chave: string) => (p ? `${numero(p.valor, locale)} ${unidade(chave)} (${dataCivil(p.data, locale)})` : text.semMedicao);
  return (
    <View style={styles.conteudo}>
      <Text style={styles.detalhe}>{text.estado[r.estado]}</Text>
      <Text style={styles.detalhe}>{text.periodo}: {dataCivil(r.inicio, locale)} – {r.fim ? dataCivil(r.fim, locale) : text.semFim}</Text>
      <Text style={styles.detalhe}>{text.aderencia}: {temPrevistoDesconhecido(r.blocos) ? text.indisponivel : linhaDeAderencia(r.aderencia, text)}</Text>
      <Text style={styles.detalhe}>{text.total}: {r.totalSeries}</Text>
      {r.blocos.length ? <Text style={styles.subtitulo}>{text.blocos}</Text> : null}
      {r.blocos.map((b, i) => (
        <Text key={`b${i}`} style={styles.detalhe}>
          {nomeDoBloco(b.nome)}: {b.futuro ? text.futuro
            : `${temPrevistoDesconhecido([b]) ? text.indisponivel : linhaDeAderencia(b, text)} · ${b.series} ${text.series}`}
        </Text>
      ))}
      {r.semanas.length ? <Text style={styles.subtitulo}>{text.semanas}</Text> : null}
      {r.semanas.map((s) => (
        <Text key={`s${s.numero}`} style={styles.detalhe}>
          {text.semana} {s.numero}: {s.percentual === null && semanaSemPrevisto(r.blocos, s.numero) ? text.indisponivel : linhaDeAderencia(s, text)}{s.parcial ? ` · ${text.parcial}` : ''}
        </Text>
      ))}
      {r.volume.length ? <Text style={styles.subtitulo}>{text.volume}</Text> : null}
      {r.volume.map((v, i) => <Text key={`v${i}`} style={styles.detalhe}>{muscleGroupLabel(v.grupo, locale === 'pt-BR' ? 'pt-BR' : 'en-US')}: {v.series} {text.series}</Text>)}
      {r.cargas.length ? <Text style={styles.subtitulo}>{text.cargas}</Text> : null}
      {r.cargas.map((c, i) => (
        <Text key={`c${i}`} style={styles.detalhe}>
          {c.nome}: {numero(c.primeiraKg, locale)} kg → {numero(c.melhorKg, locale)} kg · {c.sessoes} {text.sessoes}
        </Text>
      ))}
      {r.medidas.length ? <Text style={styles.subtitulo}>{text.medidas}</Text> : null}
      {r.medidas.map((m) => <Text key={m.chave} style={styles.detalhe}>{nomeDaMedida(m.chave)}: {ponto(m.inicial, m.chave)} → {ponto(m.final, m.chave)}</Text>)}
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    secao: { gap: 6, marginTop: 12 },
    titulo: { color: c.textPrimary, fontSize: 16, fontWeight: '600' },
    subtitulo: { color: c.textPrimary, fontSize: 14, fontWeight: '600', marginTop: 8 },
    estado: { color: c.textPrimary, fontSize: 14, fontWeight: '500' },
    detalhe: { color: c.textSecondary, fontSize: 14 },
    erro: { color: c.error, fontSize: 14 },
    relatorio: { gap: 4, marginTop: 6 },
    conteudo: { gap: 2, marginTop: 6 },
  });
}
