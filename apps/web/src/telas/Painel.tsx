import { useState } from 'react';

import type { ApiDeCadastros } from '../api/cadastros';
import type { ContaAtual } from '../api/cliente';
import type { ApiDoPiloto } from '../api/piloto';

import { Cadastros } from './cadastros/Cadastros';
import { Piloto } from './piloto/Piloto';

interface Area { titulo: string; descricao: string; liberada: boolean }

export function areasDoPainel(conta: ContaAtual): Area[] {
  return [
    {
      titulo: 'Cadastros de personal',
      descricao: 'Fila de pedidos, conferência da CIP e revalidação de CREF.',
      liberada: conta.permissoes.revisarCadastros,
    },
    {
      titulo: 'Piloto profissional',
      descricao: 'Liberar e revogar o acesso de contas ao piloto.',
      liberada: conta.permissoes.administrarPiloto,
    },
  ];
}

type Tela = 'inicio' | 'cadastros' | 'piloto';

export function Painel({ conta, onSair, cadastros, piloto }: {
  conta: ContaAtual; onSair: () => void; cadastros?: ApiDeCadastros; piloto?: ApiDoPiloto;
}) {
  const [tela, setTela] = useState<Tela>('inicio');
  // Na ordem de `areasDoPainel`: a tela que cada área abre, quando a conta pode e a API foi ligada.
  const destinos: (Tela | null)[] = [
    cadastros && conta.permissoes.revisarCadastros ? 'cadastros' : null,
    piloto && conta.permissoes.administrarPiloto ? 'piloto' : null,
  ];

  return (
    <div className="painel">
      <header className="topo">
        <div>
          <p className="sobretitulo">Academia · Painel</p>
          <p className="quem">{conta.name?.trim() || conta.email}</p>
        </div>
        <div className="topo-acoes">
          <span className="selo">{conta.papel === 'administrador' ? 'Administrador' : 'Equipe'}</span>
          <button type="button" className="secundario" onClick={onSair}>Sair</button>
        </div>
      </header>

      {tela === 'inicio' ? (
        <main className="areas">
          {areasDoPainel(conta).map((area, indice) => {
            const destino = destinos[indice];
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
          <button type="button" className="discreto" onClick={() => setTela('inicio')}>← Início</button>
          <h1>{tela === 'cadastros' ? 'Cadastros de personal' : 'Piloto profissional'}</h1>
          {tela === 'cadastros' && cadastros && <Cadastros api={cadastros} />}
          {tela === 'piloto' && piloto && <Piloto api={piloto} />}
        </main>
      )}
    </div>
  );
}
