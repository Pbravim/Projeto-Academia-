import type { Avaliacao, SalvarAvaliacao } from '@academia/contracts';

import { generateId } from '../../shared/utils/generateId';

export const camposTexto = ['objetivos', 'experiencia', 'limitacoes', 'observacoes'] as const;
export const camposMedida = ['pesoKg', 'alturaCm'] as const;
export const limiteItens = 30;

interface LinhaCircunferencia { chave: string; nome: string; valor: string }
interface LinhaTeste { chave: string; nome: string; resultado: string; unidade: string }
export type CamposAvaliacao = Record<(typeof camposTexto)[number] | (typeof camposMedida)[number] | 'data', string> & {
  circunferencias: LinhaCircunferencia[];
  testes: LinhaTeste[];
};

function hoje() {
  const agora = new Date();
  const mes = String(agora.getMonth() + 1).padStart(2, '0');
  const dia = String(agora.getDate()).padStart(2, '0');
  return `${agora.getFullYear()}-${mes}-${dia}`;
}

export function iniciarFormulario(avaliacao?: Avaliacao): CamposAvaliacao {
  return {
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
