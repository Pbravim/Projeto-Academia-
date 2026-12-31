import type { Avaliacao, RevisaoAvaliacao } from '@academia/contracts';
import { useCallback, useState } from 'react';

import type { ApiDeAvaliacoes } from '../../api/avaliacoes';
import { type EstadoDaConsulta, useConsulta } from '../alunos/consulta';
import { formatarData, formatarDia, numero } from '../alunos/formato';
import { Situacao } from '../alunos/Situacao';

import { camposMedida, camposTexto, dobras, ROTULOS, ROTULOS_DAS_DOBRAS } from './formulario';
import { ListaDeFotos } from './Fotos';

type Dados = Pick<Avaliacao, 'objetivos' | 'experiencia' | 'limitacoes' | 'observacoes' | 'pesoKg' | 'alturaCm' | 'circunferencias'
  | 'testes' | 'composicao' | 'gordura'>;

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
  const { sexo, nascimento } = avaliacao.composicao ?? {};
  if (sexo) incluir('Sexo', sexo === 'masculino' ? 'Masculino' : 'Feminino');
  if (nascimento) incluir(ROTULOS.nascimento, formatarDia(nascimento));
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
  estado: EstadoDaConsulta<RevisaoAvaliacao[]>; onTentar: () => void; lerFoto: (fotoId: string) => Promise<Blob>;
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
    lerFoto={(fotoId) => api.abrirFoto(avaliacao.vinculoId, avaliacao.id, fotoId)} />;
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
        <ListaDeFotos fotos={avaliacao.fotos ?? []} ler={(fotoId) => api.abrirFoto(avaliacao.vinculoId, avaliacao.id, fotoId)} />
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
