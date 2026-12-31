import type { PontoMedidaRelatorioCiclo, RelatorioCicloRecebido, RelatoriosCicloDoVinculo } from '@academia/contracts';
import { useCallback } from 'react';

import type { ApiDeAlunos } from '../../api/alunos';

import { type EstadoDaConsulta, useConsulta } from './consulta';
import { formatarDataHora, formatarDia, grupoMuscular, linhaDeAderencia, medidaDoRelatorio, numeroDoRelatorio } from './formato';
import { Bloco, Situacao } from './Situacao';

const ESTADOS = { 'nao-iniciado': 'Ainda não começou', 'em-andamento': 'Em andamento', encerrado: 'Encerrado' } as const;

export function ConteudoDosRelatorios({ estado, onTentar }: { estado: EstadoDaConsulta<RelatoriosCicloDoVinculo>; onTentar: () => void }) {
  return (
    <Bloco titulo="Relatório do ciclo">
      <Situacao estado={estado} onTentar={onTentar}>
        {({ compartilhando, relatorios }) => {
          if (!compartilhando) return <p className="vazio">O aluno não compartilha o relatório do ciclo.</p>;
          if (relatorios.length === 0) return <p className="vazio">O aluno compartilha, mas nenhum relatório chegou ainda.</p>;
          return <ul>{relatorios.map((relatorio) => <Relatorio key={relatorio.planoId} relatorio={relatorio} />)}</ul>;
        }}
      </Situacao>
    </Bloco>
  );
}

function ponto(p: PontoMedidaRelatorioCiclo | null, unidade: string) {
  return p ? `${numeroDoRelatorio(p.valor)} ${unidade} (${formatarDia(p.data)})` : 'sem medição';
}

/** Os mesmos números que o aluno vê no aparelho dele. */
function Relatorio({ relatorio: r }: { relatorio: RelatorioCicloRecebido }) {
  return (
    <li className="linha linha-parada">
      <span className="linha-nome">{r.nomePlano || 'Relatório do ciclo'}</span>
      <span className="linha-apoio">Atualizado em {formatarDataHora(r.atualizadoEm)}</span>
      <details>
        <summary>Ver relatório</summary>
        <p>{ESTADOS[r.estado]}</p>
        <p>Período: {formatarDia(r.inicio)} – {r.fim ? formatarDia(r.fim) : 'sem fim previsto'}</p>
        <p>Aderência: {linhaDeAderencia(r.aderencia)}</p>
        <p>Séries no ciclo: {r.totalSeries}</p>
        <Grupo titulo="Por bloco" linhas={r.blocos.map((b) =>
          `${b.nome}: ${b.futuro ? 'ainda não começou' : `${linhaDeAderencia(b)} · ${b.series} séries`}`)} />
        <Grupo titulo="Por semana" linhas={r.semanas.map((s) =>
          `Semana ${s.numero}: ${linhaDeAderencia(s)}${s.parcial ? ' · em andamento' : ''}`)} />
        <Grupo titulo="Volume por grupo" linhas={r.volume.map((v) => `${grupoMuscular(v.grupo)}: ${v.series} séries`)} />
        <Grupo titulo="Evolução de carga" linhas={r.cargas.map((c) =>
          `${c.nome}: ${numeroDoRelatorio(c.primeiraKg)} kg → ${numeroDoRelatorio(c.melhorKg)} kg · ${c.sessoes} sessões`)} />
        <Grupo titulo="Peso e medidas" linhas={r.medidas.map((m) => {
          const { nome, unidade } = medidaDoRelatorio(m.chave);
          return `${nome}: ${ponto(m.inicial, unidade)} → ${ponto(m.final, unidade)}`;
        })} />
      </details>
    </li>
  );
}

function Grupo({ titulo, linhas }: { titulo: string; linhas: string[] }) {
  if (linhas.length === 0) return null;
  return (
    <>
      <h4>{titulo}</h4>
      <ul className="compacta">{linhas.map((linha, indice) => <li key={indice}>{linha}</li>)}</ul>
    </>
  );
}

export function BlocoRelatorio({ api, vinculoId }: { api: ApiDeAlunos; vinculoId: string }) {
  const ler = useCallback(() => api.relatorios(vinculoId), [api, vinculoId]);
  const { estado, carregar } = useConsulta(ler);
  return <ConteudoDosRelatorios estado={estado} onTentar={() => void carregar()} />;
}
