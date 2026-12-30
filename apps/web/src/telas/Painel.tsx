import { useState } from 'react';

import type { ApiDeCadastros } from '../api/cadastros';
import type { ContaAtual } from '../api/cliente';

import { Cadastros } from './cadastros/Cadastros';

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

export function Painel({ conta, onSair, cadastros }: { conta: ContaAtual; onSair: () => void; cadastros?: ApiDeCadastros }) {
  const [naFila, setNaFila] = useState(false);
  const podeRevisar = Boolean(cadastros) && conta.permissoes.revisarCadastros;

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

      {naFila && cadastros ? (
        <main className="tela">
          <button type="button" className="discreto" onClick={() => setNaFila(false)}>← Início</button>
          <h1>Cadastros de personal</h1>
          <Cadastros api={cadastros} />
        </main>
      ) : (
        <main className="areas">
          {areasDoPainel(conta).map((area, indice) => {
            const abre = indice === 0 && podeRevisar;
            return (
              <section key={area.titulo} className={area.liberada ? 'area' : 'area area-fechada'}>
                <h2>{area.titulo}</h2>
                <p>{area.descricao}</p>
                {abre
                  ? <button type="button" onClick={() => setNaFila(true)}>Abrir a fila</button>
                  : <p className="estado">{area.liberada ? 'Tela em construção — chega na próxima entrega.' : 'Sua conta não tem esta permissão.'}</p>}
              </section>
            );
          })}
        </main>
      )}
    </div>
  );
}
