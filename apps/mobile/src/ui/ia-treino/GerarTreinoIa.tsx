import type {
  EnviarPropostaPlanoSemanal, GeracaoTreinoIaConcluida, GerarTreinoIa as PedidoGeracao, RespostaPerguntaIa, TipoGeracaoTreinoIa,
} from '@academia/contracts';
import { useCallback, useRef, useState } from 'react';
import { Text } from 'react-native';

import { type GeracaoTreinoIaApi, GeracaoTreinoIaApiError } from '../../infrastructure/ia-treino/GeracaoTreinoIaApi';
import { generateId } from '../../shared/utils/generateId';
import { CampoPrescricao, usePrescricaoUi } from '../prescricoes/PrescricaoUi';
import { useConsultaPrescricao } from '../prescricoes/useConsultaPrescricao';
import { ContentCard } from '../shared/components/ContentCard';
import { PrimaryButton } from '../shared/components/PrimaryButton';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale } from '../shared/i18n';

import { geracaoIaText, type MotivoErroGeracaoIa } from './geracaoIaText';
import { type EditorDaProposta, PropostaTreinoIa } from './PropostaTreinoIa';

export type GeracaoIaClient = Pick<GeracaoTreinoIaApi, 'gerar' | 'recentes'>;

interface Props {
  ia: GeracaoIaClient;
  vinculoId: string;
  aberto: boolean;
  abrir: (aberto: boolean) => void;
  editor: EditorDaProposta;
  enviarPlano: (dados: EnviarPropostaPlanoSemanal) => Promise<unknown>;
}

const MOTIVOS: Record<string, MotivoErroGeracaoIa> = {
  COTA_IA_SEM_ASSINATURA_VIGENTE: 'semAssinatura',
  COTA_IA_SEM_CREDITO: 'semCredito',
  GERACAO_IA_EM_ANDAMENTO: 'emAndamento',
  IA_INDISPONIVEL: 'indisponivel',
  GERACAO_IA_ID_REUTILIZADO: 'idReutilizado',
  VINCULO_EM_CONSULTA: 'emConsulta',
  ASSINATURA_EM_CONSULTA: 'emConsulta',
  IA_PEDIDO_GRANDE_DEMAIS: 'pedidoGrande',
};
/** Recusas que chegam sem código próprio: pedido fora das regras (400), vínculo encerrado ou inexistente (404) e limite por minuto (429). */
const MOTIVOS_POR_STATUS: Record<number, MotivoErroGeracaoIa> = { 400: 'pedidoInvalido', 404: 'vinculoEncerrado', 429: 'limitePedidos' };
/** Com estes motivos o servidor nunca aceitará o mesmo id: a tentativa seguinte é um pedido novo. */
const MOTIVOS_QUE_TROCAM_O_ID: ReadonlySet<MotivoErroGeracaoIa> = new Set(['idReutilizado', 'pedidoInvalido']);

function motivoDoErro(erro: unknown): MotivoErroGeracaoIa {
  if (!(erro instanceof GeracaoTreinoIaApiError)) return 'erro';
  return (erro.code ? MOTIVOS[erro.code] : undefined) ?? MOTIVOS_POR_STATUS[erro.status] ?? 'erro';
}

/** Campo numérico opcional: vazio é "não informado"; fora da faixa é inválido (nulo). */
function numero(textoDigitado: string, minimo: number, maximo: number): number | undefined | null {
  const valor = textoDigitado.trim();
  if (!valor) return undefined;
  const lido = Number(valor);
  return /^\d+$/.test(valor) && lido >= minimo && lido <= maximo ? lido : null;
}

/** Geração de treino com IA para o aluno do vínculo: pedir, responder as perguntas da IA e revisar a proposta. */
export function GerarTreinoIa(props: Props) {
  const texto = geracaoIaText[useLocale()];
  return props.aberto ? <FluxoGeracao {...props} fechar={() => props.abrir(false)} />
    : <SecondaryButton label={texto.abrir} onPress={() => props.abrir(true)} />;
}

function FluxoGeracao({ ia, vinculoId, editor, enviarPlano, fechar }: Pick<Props, 'ia' | 'vinculoId' | 'editor' | 'enviarPlano'> & { fechar: () => void }) {
  const texto = geracaoIaText[useLocale()];
  const { estilos } = usePrescricaoUi();
  const [tipo, setTipo] = useState<TipoGeracaoTreinoIa>('ficha');
  const [campos, setCampos] = useState({ disponibilidade: '', duracao: '', equipamentos: '', orientacoes: '' });
  const [respondidas, setRespondidas] = useState<RespostaPerguntaIa[]>([]);
  const [perguntas, setPerguntas] = useState<string[]>();
  const [rascunhos, setRascunhos] = useState<Record<number, string>>({});
  const [geracao, setGeracao] = useState<GeracaoTreinoIaConcluida>();
  const [envio, setEnvio] = useState<'enviando' | MotivoErroGeracaoIa>();
  // O mesmo id só se repete na nova tentativa do MESMO pedido; qualquer mudança é outro pedido.
  const id = useRef<string | undefined>(undefined);
  const emEnvio = useRef(false);

  const disponibilidadeDias = numero(campos.disponibilidade, 1, 7);
  const duracaoSessaoMinutos = numero(campos.duracao, 5, 600);
  const enviando = envio === 'enviando';
  // Repetir não muda a resposta do pedido grande demais: só alterar o pedido libera o envio.
  const semRepetir = envio === 'pedidoGrande';
  const respostasNovas = (perguntas ?? []).map((pergunta, posicao) => ({ pergunta, resposta: (rascunhos[posicao] ?? '').trim() }));
  const invalido = disponibilidadeDias === null || duracaoSessaoMinutos === null || respostasNovas.some(({ resposta }) => !resposta);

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
    const equipamentos = campos.equipamentos.trim();
    const orientacoes = campos.orientacoes.trim();
    const dados: PedidoGeracao = {
      id: id.current, vinculoId, tipo,
      ...(disponibilidadeDias === undefined ? {} : { disponibilidadeDias }), ...(duracaoSessaoMinutos === undefined ? {} : { duracaoSessaoMinutos }),
      ...(equipamentos ? { equipamentos } : {}), ...(orientacoes ? { orientacoes } : {}), ...(respostas.length ? { respostas } : {}),
    };
    try {
      const resultado = await ia.gerar(dados);
      // Concluído (proposta ou perguntas): o próximo envio é outro pedido.
      id.current = undefined;
      setEnvio(undefined);
      setRespondidas(respostas);
      setRascunhos({});
      if (resultado.estado === 'perguntas') setPerguntas(resultado.perguntas);
      else {
        setPerguntas(undefined);
        setGeracao(resultado);
      }
    } catch (erro) {
      // O id fica: tentar de novo repete o mesmo pedido e nunca consome dois créditos.
      const motivo = motivoDoErro(erro);
      if (MOTIVOS_QUE_TROCAM_O_ID.has(motivo)) id.current = undefined;
      setEnvio(motivo);
    } finally {
      emEnvio.current = false;
    }
  };

  if (geracao) {
    return (
      <ContentCard>
        <PropostaTreinoIa key={geracao.id} geracao={geracao} editor={editor} enviarPlano={enviarPlano} />
        <SecondaryButton label={texto.novaGeracao} onPress={() => { setGeracao(undefined); setRespondidas([]); }} />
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
      {perguntas
        ? <PerguntasDaIa perguntas={perguntas} respostas={rascunhos} bloqueado={enviando}
          responder={(posicao, valor) => mudar(() => setRascunhos((atual) => ({ ...atual, [posicao]: valor })))} />
        : <CamposDoPedido tipo={tipo} campos={campos} bloqueado={enviando} escolherTipo={(opcao) => mudar(() => setTipo(opcao))}
          alterar={(campo, valor) => mudar(() => setCampos((atual) => ({ ...atual, [campo]: valor })))} />}
      <PrimaryButton label={rotuloDoEnvio(texto, envio, Boolean(perguntas))} disabled={enviando || semRepetir || invalido} onPress={() => { void pedir(); }} />
      {envio && !enviando ? <Text accessibilityRole="alert" style={estilos.erro}>{texto.erros[envio]}</Text> : null}
      {perguntas ? null : <PropostasRecentes ia={ia} vinculoId={vinculoId} bloqueado={enviando} reabrir={setGeracao} />}
      <SecondaryButton label={texto.cancelar} disabled={enviando} onPress={fechar} />
    </ContentCard>
  );
}

type Texto = (typeof geracaoIaText)['pt-BR'];
type Campos = Record<'disponibilidade' | 'duracao' | 'equipamentos' | 'orientacoes', string>;

function rotuloDoEnvio(texto: Texto, envio: 'enviando' | MotivoErroGeracaoIa | undefined, comPerguntas: boolean): string {
  if (envio === 'enviando') return texto.gerando;
  if (envio && envio !== 'pedidoGrande') return texto.tentar;
  return comPerguntas ? texto.enviarRespostas : texto.gerar;
}

function CamposDoPedido({ tipo, campos, bloqueado, escolherTipo, alterar }: {
  tipo: TipoGeracaoTreinoIa; campos: Campos; bloqueado: boolean;
  escolherTipo: (tipo: TipoGeracaoTreinoIa) => void; alterar: (campo: keyof Campos, valor: string) => void;
}) {
  const texto = geracaoIaText[useLocale()];
  const rotulos = { ficha: texto.tipoFicha, conjunto: texto.tipoConjunto };
  return (
    <>
      {(['ficha', 'conjunto'] as const).map((opcao) => (
        <SecondaryButton key={opcao} disabled={bloqueado} label={opcao === tipo ? `${rotulos[opcao]} · ${texto.selecionado}` : rotulos[opcao]}
          onPress={() => escolherTipo(opcao)} />
      ))}
      <CampoPrescricao label={texto.disponibilidade} value={campos.disponibilidade} editable={!bloqueado} maxLength={1} keyboardType="number-pad"
        onChangeText={(valor) => alterar('disponibilidade', valor)} />
      <CampoPrescricao label={texto.duracao} value={campos.duracao} editable={!bloqueado} maxLength={3} keyboardType="number-pad"
        onChangeText={(valor) => alterar('duracao', valor)} />
      <CampoPrescricao label={texto.equipamentos} value={campos.equipamentos} editable={!bloqueado} maxLength={500}
        onChangeText={(valor) => alterar('equipamentos', valor)} />
      <CampoPrescricao label={texto.orientacoes} value={campos.orientacoes} editable={!bloqueado} maxLength={2000} multiline
        onChangeText={(valor) => alterar('orientacoes', valor)} />
    </>
  );
}

function PerguntasDaIa({ perguntas, respostas, bloqueado, responder }: {
  perguntas: string[]; respostas: Record<number, string>; bloqueado: boolean; responder: (posicao: number, valor: string) => void;
}) {
  const texto = geracaoIaText[useLocale()];
  const { estilos } = usePrescricaoUi();
  return (
    <>
      <Text accessibilityRole="header" style={estilos.titulo}>{texto.perguntasTitulo}</Text>
      <Text accessibilityLiveRegion="polite" style={estilos.texto}>{texto.perguntasAviso}</Text>
      {perguntas.map((pergunta, posicao) => (
        // A posição é a chave: o texto da pergunta vem da IA e pode se repetir.
        <CampoPrescricao key={posicao} label={pergunta} value={respostas[posicao] ?? ''} editable={!bloqueado} maxLength={1000} multiline
          onChangeText={(valor) => responder(posicao, valor)} />
      ))}
    </>
  );
}

/** Propostas que já consumiram crédito neste vínculo. Se a consulta falhar, a lista só não aparece. */
function PropostasRecentes({ ia, vinculoId, bloqueado, reabrir }: {
  ia: GeracaoIaClient; vinculoId: string; bloqueado: boolean; reabrir: (geracao: GeracaoTreinoIaConcluida) => void;
}) {
  const locale = useLocale();
  const texto = geracaoIaText[locale];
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
