import type { Avaliacao, RevisaoAvaliacao } from '@academia/contracts';
import { useCallback, useState } from 'react';

import type { ApiDeAvaliacoes } from '../../api/avaliacoes';
import { type EstadoDaConsulta, useConsulta } from '../alunos/consulta';
import { formatarData, formatarDia, numero } from '../alunos/formato';
import { Situacao } from '../alunos/Situacao';

import { camposMedida, camposTexto, dobras, idadeNaData, ROTULOS, ROTULOS_DAS_DOBRAS } from './formulario';
import { type LerFoto, leitorDaAvaliacao, ListaDeFotos } from './Fotos';

type Dados = Pick<Avaliacao, 'data' | 'objetivos' | 'experiencia' | 'limitacoes' | 'observacoes' | 'pesoKg' | 'alturaCm' | 'circunferencias'
  | 'testes' | 'composicao' | 'gordura'>;

/** Sexo e nascimento gravados na avaliação, com a idade no dia dela (não a de hoje). */
export function linhasDaPessoa({ data, composicao }: Pick<Avaliacao, 'data' | 'composicao'>): { nome: string; valor: string }[] {
  const { sexo, nascimento } = composicao ?? {};
  const linhas: { nome: string; valor: string }[] = [];
  if (sexo) linhas.push({ nome: 'Sexo', valor: sexo === 'masculino' ? 'Masculino' : 'Feminino' });
  if (nascimento) {
    const idade = idadeNaData(nascimento, data);
    const anos = idade === null ? '' : ` · ${idade} ${idade === 1 ? 'ano' : 'anos'} na data da avaliação`;
    linhas.push({ nome: ROTULOS.nascimento, valor: `${formatarDia(nascimento)}${anos}` });
  }
  return linhas;
}

/** Portado de `apps/mobile/src/ui/avaliacoes/DadosAvaliacao.tsx`. */
export function linhasDaAvaliacao(avaliacao: Dados): { nome: string; valor: string }[] {
  const linhas: { nome: string; valor: string }[] = [];
  const incluir = (nome: string, valor: string) => linhas.push({ nome, valor });
  for (const campo of camposTexto) {
    const valor = avaliacao[campo];
    if (valor) incluir(ROTULOS[campo], valor);
  }
  for (const campo of camposMedida) {
    const valor = avaliacao[campo];
    if (valor !== undefined) incluir(ROTULOS[campo], `${numero(valor)} ${campo === 'pesoKg' ? 'kg' : 'cm'}`);
  }
  for (const { nome, valorCm } of avaliacao.circunferencias ?? []) incluir(nome, `${numero(valorCm)} cm`);
  const { gordura } = avaliacao;
  if (gordura) incluir('Gordura corporal', `${numero(gordura.percentual)} % · ${gordura.protocolo === 'jp7' ? '7' : '3'} dobras`);
  for (const dobra of dobras) {
    const valor = avaliacao.composicao?.dobrasMm?.[dobra];
    if (valor !== undefined) incluir(`Dobra: ${ROTULOS_DAS_DOBRAS[dobra].toLowerCase()}`, `${numero(valor)} mm`);
  }
  linhas.push(...linhasDaPessoa(avaliacao));
  for (const { nome, resultado, unidade } of avaliacao.testes ?? []) incluir(nome, `${resultado} ${unidade}`);
  return linhas;
}

export function DadosDaAvaliacao({ avaliacao }: { avaliacao: Dados }) {
  const linhas = linhasDaAvaliacao(avaliacao);
  if (!linhas.length) return <p className="vazio">Nenhuma informação adicional foi registrada.</p>;
  return (
    <dl className="dados">
      {linhas.map((linha, indice) => (
        <div key={indice}>
          <dt>{linha.nome}</dt>
          <dd>{linha.valor}</dd>
        </div>
      ))}
    </dl>
  );
}

export function VersoesAnteriores({ estado, onTentar, lerFoto }: {
  estado: EstadoDaConsulta<RevisaoAvaliacao[]>; onTentar: () => void; lerFoto: LerFoto;
}) {
  return (
    <Situacao estado={estado} onTentar={onTentar}>
      {(versoes) => (versoes.length === 0 ? <p className="vazio">Esta avaliação nunca foi corrigida.</p> : (
        <ul>
          {versoes.map((versao) => (
            <li key={versao.revisao} className="linha linha-parada">
              <span className="linha-nome">Versão {versao.revisao} · corrigida em {formatarData(versao.corrigidaEm)}</span>
              <DadosDaAvaliacao avaliacao={versao} />
              <ListaDeFotos fotos={versao.fotos} ler={lerFoto} />
            </li>
          ))}
        </ul>
      ))}
    </Situacao>
  );
}

function Historico({ api, avaliacao }: { api: ApiDeAvaliacoes; avaliacao: Avaliacao }) {
  const ler = useCallback(() => api.historico(avaliacao.vinculoId, avaliacao.id), [api, avaliacao.vinculoId, avaliacao.id]);
  const { estado, carregar } = useConsulta(ler);
  return <VersoesAnteriores estado={estado} onTentar={() => void carregar()}
    lerFoto={leitorDaAvaliacao(api, avaliacao.vinculoId, avaliacao.id)} />;
}

export function AvaliacaoAberta({ api, avaliacao, onCorrigir, onSair }: {
  api: ApiDeAvaliacoes; avaliacao: Avaliacao;
  /** Ausente em modo de consulta. */
  onCorrigir?: () => void;
  onSair: () => void;
}) {
  const [historico, setHistorico] = useState(false);
  return (
    <div className="resumo">
      <button type="button" className="discreto" onClick={onSair}>← Voltar ao aluno</button>
      <section className="lista bloco" aria-label="Avaliação">
        <h3>Avaliação de {formatarDia(avaliacao.data)}{avaliacao.publicadaEm ? '' : ' · Rascunho'}</h3>
        {avaliacao.publicadaEm && (
          <p className="apoio">Versão atual: {avaliacao.revisao}{avaliacao.revisao > 1 ? ' · esta avaliação foi corrigida.' : ' · sem correções.'}</p>
        )}
        <DadosDaAvaliacao avaliacao={avaliacao} />
        <h4>Fotos</h4>
        <ListaDeFotos fotos={avaliacao.fotos ?? []} ler={leitorDaAvaliacao(api, avaliacao.vinculoId, avaliacao.id)} />
        {avaliacao.publicadaEm && (
          <>
            {onCorrigir && <button type="button" className="acao" onClick={onCorrigir}>Corrigir avaliação</button>}
            <button type="button" className="discreto" aria-expanded={historico} onClick={() => setHistorico(!historico)}>
              {historico ? 'Ocultar versões anteriores' : 'Ver versões anteriores'}
            </button>
            {historico && <Historico api={api} avaliacao={avaliacao} />}
          </>
        )}
      </section>
    </div>
  );
}
