import { useState } from 'react';

import type { ApiDeAlunos } from '../api/alunos';
import type { ApiDeAvaliacoes } from '../api/avaliacoes';
import type { ApiDeCadastros } from '../api/cadastros';
import type { ContaAtual } from '../api/cliente';
import type { ApiDoPiloto } from '../api/piloto';
import type { ApiDePrescricoes } from '../api/prescricoes';

import { Alunos } from './alunos/Alunos';
import type { EdicoesGuardadas } from './avaliacoes/guardadas';
import { montagemDeAvaliacoes, podeSair } from './avaliacoes/montagem';
import { Cadastros } from './cadastros/Cadastros';
import { montagemDeFichas, sairDaConta } from './fichas/montagem';
import type { Armazenamento } from './fichas/rascunhos';
import { Voltar } from './fichas/Voltar';
import { Piloto } from './piloto/Piloto';

type Tela = 'inicio' | 'cadastros' | 'piloto' | 'alunos';
interface Area { tela: Exclude<Tela, 'inicio'>; titulo: string; descricao: string; liberada: boolean }

export function areasDoPainel(conta: ContaAtual): Area[] {
  const areas: Area[] = [
    {
      tela: 'cadastros',
      titulo: 'Cadastros de personal',
      descricao: 'Fila de pedidos, conferência da CIP e revalidação de CREF.',
      liberada: conta.permissoes.revisarCadastros,
    },
    {
      tela: 'piloto',
      titulo: 'Piloto profissional',
      descricao: 'Liberar e revogar o acesso de contas ao piloto.',
      liberada: conta.permissoes.administrarPiloto,
    },
  ];
  // A área do personal só aparece para quem atende: para a equipe ela não é uma permissão que falta.
  if (conta.permissoes.acompanharAlunos) {
    areas.push({ tela: 'alunos', titulo: 'Alunos', descricao: 'Seus alunos e o que cada um compartilha com você.', liberada: true });
  }
  // Quem é só personal vê só o que é dele: as áreas da equipe não são uma permissão que falta.
  const daEquipe = conta.papel === 'administrador' || conta.permissoes.revisarCadastros || conta.permissoes.administrarPiloto;
  return conta.permissoes.acompanharAlunos && !daEquipe ? areas.filter((area) => area.tela === 'alunos') : areas;
}

function perfil(conta: ContaAtual): string {
  if (conta.papel === 'administrador') return 'Administrador';
  return conta.permissoes.revisarCadastros || conta.permissoes.administrarPiloto ? 'Equipe' : 'Personal';
}

export function Painel({ conta, onSair, cadastros, piloto, alunos, prescricoes, rascunhos, avaliacoes, guardadas }: {
  conta: ContaAtual; onSair: () => void; cadastros?: ApiDeCadastros; piloto?: ApiDoPiloto; alunos?: ApiDeAlunos;
  prescricoes?: ApiDePrescricoes; rascunhos?: Armazenamento; avaliacoes?: ApiDeAvaliacoes;
  guardadas?: EdicoesGuardadas;
}) {
  const [tela, setTela] = useState<Tela>('inicio');
  const [publicando, setPublicando] = useState(false);
  const [naoSalvo, setNaoSalvo] = useState(false);
  const perguntar = (pergunta: string) => window.confirm(pergunta);
  const voltarAoInicio = () => {
    if (!podeSair(naoSalvo, perguntar)) return;
    if (naoSalvo) guardadas?.descartarAberta();
    setTela('inicio');
  };
  const sair = () => {
    if (!podeSair(naoSalvo || Boolean(guardadas?.pendentes().length), perguntar)) return;
    guardadas?.limpar();
    sairDaConta(conta, rascunhos, onSair);
  };
  // Na tela inicial nenhum editor está aberto: o que houver ficou de uma sessão que acabou.
  const interrompidas = tela === 'inicio' && conta.permissoes.acompanharAlunos ? (guardadas?.pendentes() ?? []) : [];
  const areas = areasDoPainel(conta);
  const ligada = { cadastros: Boolean(cadastros), piloto: Boolean(piloto), alunos: Boolean(alunos) };

  return (
    <div className="painel">
      <header className="topo">
        <div>
          <p className="sobretitulo">Academia · Painel</p>
          <p className="quem">{conta.name?.trim() || conta.email}</p>
        </div>
        <div className="topo-acoes">
          <span className="selo">{perfil(conta)}</span>
          <button type="button" className="secundario" disabled={publicando}
            title={publicando ? 'Enviando: aguarde a resposta antes de sair.' : undefined}
            onClick={sair}>Sair</button>
        </div>
      </header>

      {tela === 'inicio' ? (
        <main className="areas">
          {interrompidas.length > 0 && (
            <p className="aviso" role="status">
              Há uma avaliação não salva de {interrompidas.join(', ')}. O que você digitou continua nesta aba: abra o aluno para
              continuar. Recarregar ou fechar a aba apaga.
            </p>
          )}
          {areas.map((area) => {
            const destino = area.liberada && ligada[area.tela] ? area.tela : null;
            return (
              <section key={area.titulo} className={area.liberada ? 'area' : 'area area-fechada'}>
                <h2>{area.titulo}</h2>
                <p>{area.descricao}</p>
                {destino
                  ? <button type="button" onClick={() => setTela(destino)}>Abrir</button>
                  : <p className="estado">{area.liberada ? 'Indisponível nesta instalação do painel.' : 'Sua conta não tem esta permissão.'}</p>}
              </section>
            );
          })}
        </main>
      ) : (
        <main className="tela">
          <Voltar rotulo="← Início" bloqueado={publicando} onVoltar={voltarAoInicio} />
          <h1>{areas.find((area) => area.tela === tela)?.titulo}</h1>
          {tela === 'cadastros' && cadastros && <Cadastros api={cadastros} />}
          {tela === 'piloto' && piloto && <Piloto api={piloto} />}
          {tela === 'alunos' && alunos && <Alunos api={alunos} montagem={montagemDeFichas(conta, prescricoes, rascunhos, setPublicando)}
            avaliacoes={montagemDeAvaliacoes(conta, avaliacoes, { aoEnviar: setPublicando, aoMudarPendencia: setNaoSalvo, guardadas })} />}
        </main>
      )}
    </div>
  );
}
