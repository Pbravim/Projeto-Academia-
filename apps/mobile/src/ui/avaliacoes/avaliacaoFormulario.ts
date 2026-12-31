import type { Avaliacao, ComposicaoAvaliacao, DobraAvaliacao, PoseFotoAvaliacao, SalvarAvaliacao, SexoAvaliacao } from '@academia/contracts';

import { generateId } from '../../shared/utils/generateId';

export const camposTexto = ['objetivos', 'experiencia', 'limitacoes', 'observacoes'] as const;
export const camposMedida = ['pesoKg', 'alturaCm'] as const;
export const limiteItens = 30;
/** As sete dobras de Jackson e Pollock, na ordem em que aparecem no formulário. */
export const dobras: readonly DobraAvaliacao[] = ['peito', 'axilar_media', 'triceps', 'subescapular', 'abdomen', 'supra_iliaca', 'coxa'];
export const limiteDobraMm = 150;
export const poses: readonly PoseFotoAvaliacao[] = ['frente', 'costas', 'ladoDireito', 'ladoEsquerdo'];

interface LinhaCircunferencia { chave: string; nome: string; valor: string }
interface LinhaTeste { chave: string; nome: string; resultado: string; unidade: string }
export type CamposAvaliacao = Record<(typeof camposTexto)[number] | (typeof camposMedida)[number] | 'data', string> & {
  circunferencias: LinhaCircunferencia[];
  testes: LinhaTeste[];
  /** Dobras em milímetros, como texto digitado. */
  dobras: Record<DobraAvaliacao, string>;
  sexo: SexoAvaliacao | '';
  nascimento: string;
  /** A avaliação aberta já tinha dobras, sexo ou nascimento: esvaziar tudo passa a ser apagar. */
  tinhaComposicao: boolean;
};

function hoje() {
  const agora = new Date();
  const mes = String(agora.getMonth() + 1).padStart(2, '0');
  const dia = String(agora.getDate()).padStart(2, '0');
  return `${agora.getFullYear()}-${mes}-${dia}`;
}

/**
 * Campos para editar `avaliacao`, ou para uma avaliação nova. Na nova, sexo e nascimento já vêm
 * da avaliação `anterior` do mesmo aluno, para o personal não digitar de novo.
 */
export function iniciarFormulario(avaliacao?: Avaliacao, anterior?: Avaliacao): CamposAvaliacao {
  const composicao = avaliacao ? avaliacao.composicao : { sexo: anterior?.composicao?.sexo, nascimento: anterior?.composicao?.nascimento };
  return {
    dobras: Object.fromEntries(dobras.map((dobra) => [dobra, composicao?.dobrasMm?.[dobra]?.toString() ?? ''])) as Record<DobraAvaliacao, string>,
    sexo: composicao?.sexo ?? '',
    nascimento: composicao?.nascimento ?? '',
    tinhaComposicao: Boolean(avaliacao?.composicao),
    data: avaliacao?.data ?? hoje(),
    objetivos: avaliacao?.objetivos ?? '',
    experiencia: avaliacao?.experiencia ?? '',
    limitacoes: avaliacao?.limitacoes ?? '',
    observacoes: avaliacao?.observacoes ?? '',
    pesoKg: avaliacao?.pesoKg?.toString() ?? '',
    alturaCm: avaliacao?.alturaCm?.toString() ?? '',
    circunferencias: (avaliacao?.circunferencias ?? []).map(({ nome, valorCm }) => ({
      chave: generateId(), nome, valor: valorCm.toString(),
    })),
    testes: (avaliacao?.testes ?? []).map((teste) => ({ chave: generateId(), ...teste })),
  };
}

export function dataValida(data: string) {
  if (!/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(data)) return false;
  const calendario = new Date(data);
  return Number.isFinite(calendario.getTime()) && calendario.toISOString().slice(0, 10) === data;
}

export function numeroMedida(valor: string) {
  const limpo = valor.trim();
  if (!/^(?:\d+(?:[.,]\d+)?|[.,]\d+)(?:e[+-]?\d+)?$/i.test(limpo)) return undefined;
  const numero = Number(limpo.replace(',', '.'));
  return Number.isFinite(numero) && numero > 0 ? numero : undefined;
}

export function numeroDobra(valor: string) {
  const numero = numeroMedida(valor);
  return numero !== undefined && numero <= limiteDobraMm ? numero : undefined;
}

/** Nascimento vazio é aceito (o campo é opcional); preenchido, precisa ser uma data real. */
export const nascimentoValido = (valor: string) => !valor.trim() || dataValida(valor.trim());

/**
 * Dobras, sexo e nascimento para enviar. `undefined` = não mandar o campo (nada foi informado e a
 * avaliação não tinha composição); `{}` = apagar a que havia; `'invalida'` = algum campo não serve.
 */
function composicaoDosCampos(campos: CamposAvaliacao): ComposicaoAvaliacao | undefined | 'invalida' {
  const dobrasMm: NonNullable<ComposicaoAvaliacao['dobrasMm']> = {};
  for (const dobra of dobras) {
    const texto = campos.dobras?.[dobra]?.trim();
    if (!texto) continue;
    const valor = numeroDobra(texto);
    if (valor === undefined) return 'invalida';
    dobrasMm[dobra] = valor;
  }
  const nascimento = campos.nascimento?.trim();
  if (nascimento && !dataValida(nascimento)) return 'invalida';
  const composicao: ComposicaoAvaliacao = {
    ...(Object.keys(dobrasMm).length ? { dobrasMm } : {}),
    ...(campos.sexo ? { sexo: campos.sexo } : {}),
    ...(nascimento ? { nascimento } : {}),
  };
  return Object.keys(composicao).length || campos.tinhaComposicao ? composicao : undefined;
}

export function montarDados(campos: CamposAvaliacao): SalvarAvaliacao | undefined {
  const data = campos.data.trim();
  if (!dataValida(data)) return undefined;
  const dados: SalvarAvaliacao = { data };
  for (const campo of camposTexto) {
    const valor = campos[campo].trim();
    if (valor) dados[campo] = valor;
  }
  for (const campo of camposMedida) {
    if (!campos[campo].trim()) continue;
    const valor = numeroMedida(campos[campo]);
    if (valor === undefined) return undefined;
    dados[campo] = valor;
  }
  const composicao = composicaoDosCampos(campos);
  if (composicao === 'invalida') return undefined;
  if (composicao) dados.composicao = composicao;
  return colecoes(dados, campos);
}

function colecoes(dados: SalvarAvaliacao, campos: CamposAvaliacao): SalvarAvaliacao | undefined {
  const circunferencias = [];
  const testes = [];
  for (const medida of campos.circunferencias) {
    const nome = medida.nome.trim();
    const valorCm = numeroMedida(medida.valor);
    if (!nome || valorCm === undefined) return undefined;
    circunferencias.push({ nome, valorCm });
  }
  for (const teste of campos.testes) {
    const nome = teste.nome.trim();
    const resultado = teste.resultado.trim();
    const unidade = teste.unidade.trim();
    if (!nome || !resultado || !unidade) return undefined;
    testes.push({ nome, resultado, unidade });
  }
  if (circunferencias.length) dados.circunferencias = circunferencias;
  if (testes.length) dados.testes = testes;
  return dados;
}
