import type {
  AvaliacaoTreinoIaConcluida, AvaliarTreinoIa as PedidoAvaliacao, DecidirPropostaAlteracaoIa, PropostaAlteracaoIa, RespostaPerguntaIa,
} from '@academia/contracts';
import { useCallback, useRef, useState } from 'react';
import { Text, View } from 'react-native';

import { type AvaliacaoTreinoIaApi, AvaliacaoTreinoIaApiError } from '../../infrastructure/ia-treino/AvaliacaoTreinoIaApi';
import { generateId } from '../../shared/utils/generateId';
import { CampoPrescricao, usePrescricaoUi } from '../prescricoes/PrescricaoUi';
import { useConsultaPrescricao } from '../prescricoes/useConsultaPrescricao';
import { ContentCard } from '../shared/components/ContentCard';
import { PrimaryButton } from '../shared/components/PrimaryButton';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { type AppLocale, useLocale } from '../shared/i18n';
import { formatNumber } from '../shared/i18n/formatters';

import { avaliacaoIaText, type MotivoErroAvaliacaoIa, type MotivoErroDecisaoIa } from './avaliacaoIaText';

export type AvaliacaoIaClient = Pick<AvaliacaoTreinoIaApi, 'avaliar' | 'recentes' | 'decidir'>;

interface Props {
  ia: AvaliacaoIaClient;
  vinculoId: string;
  aberto: boolean;
  abrir: (aberto: boolean) => void;
  /** Uma proposta aprovada publicou nova versão de uma ficha: quem lista as fichas deve recarregar. */
  aoAlterarFicha: () => void;
}

type Texto = (typeof avaliacaoIaText)['pt-BR'];
type Decisao = DecidirPropostaAlteracaoIa['decisao'];

const EM_CONSULTA = { VINCULO_EM_CONSULTA: 'emConsulta', ASSINATURA_EM_CONSULTA: 'emConsulta' } as const;
const MOTIVOS: Record<string, MotivoErroAvaliacaoIa> = {
  ...EM_CONSULTA,
  COTA_IA_SEM_ASSINATURA_VIGENTE: 'semAssinatura',
  COTA_IA_SEM_CREDITO: 'semCredito',
  AVALIACAO_IA_EM_ANDAMENTO: 'emAndamento',
  AVALIACAO_IA_ID_REUTILIZADO: 'idReutilizado',
  AVALIACAO_IA_SEM_FICHA: 'semFicha',
  IA_INDISPONIVEL: 'indisponivel',
  IA_PEDIDO_GRANDE_DEMAIS: 'pedidoGrande',
};
/** Recusas que chegam sem código próprio: pedido fora das regras (400), vínculo encerrado ou inexistente (404) e limite por minuto (429). */
const MOTIVOS_POR_STATUS: Record<number, MotivoErroAvaliacaoIa> = { 400: 'pedidoInvalido', 404: 'vinculoEncerrado', 429: 'limitePedidos' };
/** Com estes motivos o servidor nunca aceitará o mesmo id: a tentativa seguinte é um pedido novo. */
const MOTIVOS_QUE_TROCAM_O_ID: ReadonlySet<MotivoErroAvaliacaoIa> = new Set(['idReutilizado', 'pedidoInvalido']);
const MOTIVOS_DA_DECISAO: Record<string, MotivoErroDecisaoIa> = {
  ...EM_CONSULTA,
  FICHA_ALTERADA_DESDE_A_AVALIACAO: 'fichaAlterada',
  PROPOSTA_IA_JA_DECIDIDA: 'jaDecidida',
  PROPOSTA_IA_NAO_APLICAVEL: 'naoAplicavel',
};
const MOTIVOS_DA_DECISAO_POR_STATUS: Record<number, MotivoErroDecisaoIa> = { 400: 'pedidoInvalido', 404: 'naoEncontrada' };

function motivo<M extends string>(erro: unknown, porCodigo: Record<string, M>, porStatus: Record<number, M>): M | 'erro' {
  if (!(erro instanceof AvaliacaoTreinoIaApiError)) return 'erro';
  return (erro.code ? porCodigo[erro.code] : undefined) ?? porStatus[erro.status] ?? 'erro';
}

/** Avaliação com IA do treino do aluno do vínculo: pedir, responder as perguntas da IA, ler o relatório e decidir cada proposta. */
export function AvaliarTreinoIa(props: Props) {
  const texto = avaliacaoIaText[useLocale()];
  return props.aberto ? <FluxoAvaliacao {...props} fechar={() => props.abrir(false)} />
    : <SecondaryButton label={texto.abrir} onPress={() => props.abrir(true)} />;
}

function FluxoAvaliacao({ ia, vinculoId, aoAlterarFicha, fechar }: Pick<Props, 'ia' | 'vinculoId' | 'aoAlterarFicha'> & { fechar: () => void }) {
  const texto = avaliacaoIaText[useLocale()];
  const { estilos } = usePrescricaoUi();
  const [orientacoes, setOrientacoes] = useState('');
  const [respondidas, setRespondidas] = useState<RespostaPerguntaIa[]>([]);
  const [perguntas, setPerguntas] = useState<string[]>();
  const [rascunhos, setRascunhos] = useState<Record<number, string>>({});
  const [avaliacao, setAvaliacao] = useState<AvaliacaoTreinoIaConcluida>();
  const [envio, setEnvio] = useState<'enviando' | MotivoErroAvaliacaoIa>();
  // O mesmo id só se repete na nova tentativa do MESMO pedido; qualquer mudança é outro pedido.
  const id = useRef<string | undefined>(undefined);
  const emEnvio = useRef(false);

  const enviando = envio === 'enviando';
  // Repetir não muda a resposta do pedido grande demais: só alterar o pedido libera o envio.
  const semRepetir = envio === 'pedidoGrande';
  const respostasNovas = (perguntas ?? []).map((pergunta, posicao) => ({ pergunta, resposta: (rascunhos[posicao] ?? '').trim() }));
  const invalido = respostasNovas.some(({ resposta }) => !resposta);

  const mudar = (alterar: () => void) => {
    id.current = undefined;
    setEnvio(undefined);
    alterar();
  };

  const pedir = async () => {
    if (emEnvio.current || invalido) return;
    emEnvio.current = true;
    setEnvio('enviando');
    id.current ??= generateId();
    const respostas = [...respondidas, ...respostasNovas];
    const observar = orientacoes.trim();
    const dados: PedidoAvaliacao = { id: id.current, vinculoId, ...(observar ? { orientacoes: observar } : {}), ...(respostas.length ? { respostas } : {}) };
    try {
      const resultado = await ia.avaliar(dados);
      // Concluído (relatório ou perguntas): o próximo envio é outro pedido.
      id.current = undefined;
      setEnvio(undefined);
      setRespondidas(respostas);
      setRascunhos({});
      if (resultado.estado === 'perguntas') setPerguntas(resultado.perguntas);
      else {
        setPerguntas(undefined);
        setAvaliacao(resultado);
      }
    } catch (erro) {
      // O id fica: tentar de novo repete o mesmo pedido e nunca consome dois créditos.
      const falha = motivo(erro, MOTIVOS, MOTIVOS_POR_STATUS);
      if (MOTIVOS_QUE_TROCAM_O_ID.has(falha)) id.current = undefined;
      setEnvio(falha);
    } finally {
      emEnvio.current = false;
    }
  };

  if (avaliacao) {
    return (
      <ContentCard>
        <RelatorioAvaliacao key={avaliacao.id} ia={ia} avaliacao={avaliacao} atualizar={setAvaliacao} aoAlterarFicha={aoAlterarFicha} />
        <SecondaryButton label={texto.novaAvaliacao} onPress={() => { setAvaliacao(undefined); setRespondidas([]); }} />
        <SecondaryButton label={texto.cancelar} onPress={fechar} />
      </ContentCard>
    );
  }

  return (
    <ContentCard>
      <Text accessibilityRole="header" style={estilos.titulo}>{texto.titulo}</Text>
      <Text style={estilos.texto}>{texto.aviso}</Text>
      <Text style={estilos.texto}>{texto.dados}</Text>
      <Text style={estilos.texto}>{texto.custo}</Text>
      {perguntas ? (
        <>
          <Text accessibilityRole="header" style={estilos.titulo}>{texto.perguntasTitulo}</Text>
          <Text accessibilityLiveRegion="polite" style={estilos.texto}>{texto.perguntasAviso}</Text>
          {perguntas.map((pergunta, posicao) => (
            // A posição é a chave: o texto da pergunta vem da IA e pode se repetir.
            <CampoPrescricao key={posicao} label={pergunta} value={rascunhos[posicao] ?? ''} editable={!enviando} maxLength={1000} multiline
              onChangeText={(valor) => mudar(() => setRascunhos((atual) => ({ ...atual, [posicao]: valor })))} />
          ))}
        </>
      ) : <CampoPrescricao label={texto.orientacoes} value={orientacoes} editable={!enviando} maxLength={2000} multiline
        onChangeText={(valor) => mudar(() => setOrientacoes(valor))} />}
      <PrimaryButton label={rotuloDoEnvio(texto, envio, Boolean(perguntas))} disabled={enviando || semRepetir || invalido} onPress={() => { void pedir(); }} />
      {envio && !enviando ? <Text accessibilityRole="alert" style={estilos.erro}>{texto.erros[envio]}</Text> : null}
      {perguntas ? null : <AvaliacoesRecentes ia={ia} vinculoId={vinculoId} bloqueado={enviando} reabrir={setAvaliacao} />}
      <SecondaryButton label={texto.cancelar} disabled={enviando} onPress={fechar} />
    </ContentCard>
  );
}

function rotuloDoEnvio(texto: Texto, envio: 'enviando' | MotivoErroAvaliacaoIa | undefined, comPerguntas: boolean): string {
  if (envio === 'enviando') return texto.avaliando;
  if (envio && envio !== 'pedidoGrande') return texto.tentar;
  return comPerguntas ? texto.enviarRespostas : texto.avaliar;
}

/** O relatório em três partes. Cada proposta é decidida sozinha; só a aprovada altera a ficha, pelo servidor e em nome do personal. */
function RelatorioAvaliacao({ ia, avaliacao, atualizar, aoAlterarFicha }: {
  ia: AvaliacaoIaClient; avaliacao: AvaliacaoTreinoIaConcluida; atualizar: (avaliacao: AvaliacaoTreinoIaConcluida) => void; aoAlterarFicha: () => void;
}) {
  const texto = avaliacaoIaText[useLocale()];
  const { estilos } = usePrescricaoUi();
  const [decidindo, setDecidindo] = useState<number>();
  const [erros, setErros] = useState<Record<number, MotivoErroDecisaoIa>>({});
  const emEnvio = useRef(false);

  /** Relê esta avaliação do servidor. As fichas também são recarregadas: a decisão de fora pode ter sido uma aprovação. */
  const recarregar = async (): Promise<boolean> => {
    const atual = await ia.recentes(avaliacao.vinculoId).then((recentes) => recentes.find(({ id }) => id === avaliacao.id), () => undefined);
    if (!atual) return false;
    atualizar(atual);
    aoAlterarFicha();
    return true;
  };

  const decidir = async (numero: number, decisao: Decisao) => {
    if (emEnvio.current) return;
    emEnvio.current = true;
    setDecidindo(numero);
    setErros(({ [numero]: _, ...demais }) => demais);
    try {
      atualizar(await ia.decidir(avaliacao.id, numero, decisao));
      if (decisao === 'aprovar') aoAlterarFicha();
    } catch (erro) {
      let falha = motivo(erro, MOTIVOS_DA_DECISAO, MOTIVOS_DA_DECISAO_POR_STATUS);
      // Decidida por fora (outro aparelho): a tela está velha. Busca o estado real em vez de deixar os botões.
      if (falha === 'jaDecidida' && !await recarregar()) falha = 'jaDecididaSemAtualizar';
      setErros((atual) => ({ ...atual, [numero]: falha }));
    } finally {
      emEnvio.current = false;
      setDecidindo(undefined);
    }
  };

  return (
    <>
      <Text accessibilityRole="header" style={estilos.titulo}>{texto.relatorioTitulo}</Text>
      <Text style={estilos.texto}>{texto.relatorioAviso}</Text>
      <Text style={estilos.texto}>{texto.creditoUsado}</Text>
      <View style={estilos.grupo}>
        <Text accessibilityRole="header" style={estilos.titulo}>{texto.pontosFortes}</Text>
        {avaliacao.pontosFortes.length ? avaliacao.pontosFortes.map((ponto, posicao) => <Text key={posicao} style={estilos.texto}>{ponto}</Text>)
          : <Text style={estilos.texto}>{texto.semPontosFortes}</Text>}
      </View>
      <View style={estilos.grupo}>
        <Text accessibilityRole="header" style={estilos.titulo}>{texto.problemas}</Text>
        {avaliacao.problemas.length ? avaliacao.problemas.map(({ categoria, descricao }, posicao) => (
          <Text key={posicao} style={estilos.texto}>{`${texto.categorias[categoria]} · ${descricao}`}</Text>
        )) : <Text style={estilos.texto}>{texto.semProblemas}</Text>}
      </View>
      <View style={estilos.grupo}>
        <Text accessibilityRole="header" style={estilos.titulo}>{texto.propostas}</Text>
        {avaliacao.propostas.length ? null : <Text style={estilos.texto}>{texto.semPropostas}</Text>}
        {avaliacao.propostas.map((proposta) => (
          <PropostaDeAlteracao key={proposta.numero} proposta={proposta} bloqueado={decidindo !== undefined} decidindo={decidindo === proposta.numero}
            erro={erros[proposta.numero]} decidir={(decisao) => { void decidir(proposta.numero, decisao); }} />
        ))}
      </View>
    </>
  );
}

function PropostaDeAlteracao({ proposta, bloqueado, decidindo, erro, decidir }: {
  proposta: PropostaAlteracaoIa; bloqueado: boolean; decidindo: boolean; erro?: MotivoErroDecisaoIa; decidir: (decisao: Decisao) => void;
}) {
  const locale = useLocale();
  const texto = avaliacaoIaText[locale];
  const { estilos } = usePrescricaoUi();
  const recomendacao = resumoDaRecomendacao(texto, locale, proposta.recomendacao);
  return (
    <ContentCard>
      <Text accessibilityRole="header" style={estilos.titulo}>{texto.proposta(proposta.numero, proposta.nomeFicha)}</Text>
      <Text style={estilos.texto}>{[alteracao(texto, proposta), recomendacao].filter(Boolean).join(' · ')}</Text>
      <Text style={estilos.texto}>{`${texto.justificativa} · ${proposta.justificativa}`}</Text>
      {proposta.estado === 'pendente' ? (
        <>
          <PrimaryButton label={texto.aprovar(proposta.numero)} disabled={bloqueado} onPress={() => decidir('aprovar')} />
          <SecondaryButton label={texto.rejeitar(proposta.numero)} disabled={bloqueado} onPress={() => decidir('rejeitar')} />
        </>
      ) : <Text accessibilityLiveRegion="polite" style={estilos.texto}>{texto[proposta.estado]}</Text>}
      {decidindo ? <Text accessibilityLiveRegion="polite" style={estilos.texto}>{texto.decidindo}</Text> : null}
      {erro ? <Text accessibilityRole="alert" style={estilos.erro}>{texto.errosDecisao[erro]}</Text> : null}
    </ContentCard>
  );
}

function alteracao(texto: Texto, { tipo, exercicio, novoExercicio }: PropostaAlteracaoIa): string {
  const atual = exercicio?.nome ?? '';
  const novo = novoExercicio?.nome ?? '';
  if (tipo === 'ajustar') return texto.ajustar(atual);
  if (tipo === 'substituir') return texto.substituir(atual, novo);
  return tipo === 'adicionar' ? texto.adicionar(novo) : texto.remover(atual);
}

function resumoDaRecomendacao(texto: Texto, locale: AppLocale, recomendacao: PropostaAlteracaoIa['recomendacao']): string {
  const { series, repeticoes, cargaKg, duracaoSegundos, descansoSegundos } = recomendacao ?? {};
  const volume = [series, repeticoes ?? (duracaoSegundos === undefined ? undefined : `${duracaoSegundos} s`)].filter((valor) => valor !== undefined).join(' × ');
  return [volume, cargaKg === undefined ? '' : `${formatNumber(cargaKg, locale)} kg`, descansoSegundos === undefined ? '' : texto.descanso(descansoSegundos)].filter(Boolean).join(' · ');
}

/** Avaliações que já consumiram crédito neste vínculo. Se a consulta falhar, a lista só não aparece. */
function AvaliacoesRecentes({ ia, vinculoId, bloqueado, reabrir }: {
  ia: AvaliacaoIaClient; vinculoId: string; bloqueado: boolean; reabrir: (avaliacao: AvaliacaoTreinoIaConcluida) => void;
}) {
  const locale = useLocale();
  const texto = avaliacaoIaText[locale];
  const { estilos } = usePrescricaoUi();
  const consultar = useCallback(() => ia.recentes(vinculoId), [ia, vinculoId]);
  const { resultado } = useConsultaPrescricao(consultar);
  if (resultado.estado !== 'pronto' || !resultado.dados.length) return null;
  return (
    <>
      <Text accessibilityRole="header" style={estilos.titulo}>{texto.recentesTitulo}</Text>
      {resultado.dados.map((item) => <SecondaryButton key={item.id} disabled={bloqueado}
        label={texto.reabrir(new Date(item.concluidaEm).toLocaleString(locale))} onPress={() => reabrir(item)} />)}
    </>
  );
}
