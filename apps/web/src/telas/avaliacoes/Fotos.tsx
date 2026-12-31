import type { FotoAvaliacao, PoseFotoAvaliacao } from '@academia/contracts';
import { useEffect, useState, useSyncExternalStore } from 'react';

import type { Envio } from './edicao';
import { poses, ROTULOS_DAS_POSES } from './formulario';
import { type EstadoDaFoto, FotoAberta, TIPOS_ACEITOS } from './imagem';

export function QuadroDaFoto({ estado, rotulo, onAbrir, onFechar }: {
  estado: EstadoDaFoto; rotulo: string; onAbrir: () => void; onFechar: () => void;
}) {
  return (
    <li className="foto">
      {estado.tipo === 'aberta' ? (
        <>
          <img src={estado.url} alt={rotulo} />
          <button type="button" className="discreto" aria-label={`Fechar ${rotulo}`} onClick={onFechar}>Fechar foto</button>
        </>
      ) : (
        <button type="button" className="discreto" disabled={estado.tipo === 'carregando'} onClick={onAbrir}>
          {estado.tipo === 'carregando' ? 'Carregando foto…' : `Ver ${rotulo}`}
        </button>
      )}
      <span aria-live="polite" className="erro-campo">{estado.tipo === 'erro' && estado.mensagem}</span>
    </li>
  );
}

function FotoProtegida({ rotulo, ler }: { rotulo: string; ler: () => Promise<Blob> }) {
  const [foto] = useState(() => new FotoAberta(ler));
  const estado = useSyncExternalStore(foto.acompanhar, () => foto.estado, () => foto.estado);
  // Fora da tela, o endereço local é revogado.
  useEffect(() => foto.fechar, [foto]);
  return <QuadroDaFoto estado={estado} rotulo={rotulo} onAbrir={() => void foto.abrir()} onFechar={foto.fechar} />;
}

/** Na ordem das poses; as sem pose ficam por último. Baixadas só quando a pessoa pede. */
export function ListaDeFotos({ fotos, ler }: { fotos: FotoAvaliacao[]; ler: (fotoId: string) => Promise<Blob> }) {
  if (!fotos.length) return <p className="vazio">Nenhuma foto.</p>;
  const posicao = (foto: FotoAvaliacao) => (foto.pose ? poses.indexOf(foto.pose) : poses.length);
  const ordenadas = [...fotos].sort((a, b) => posicao(a) - posicao(b));
  return (
    <ul className="fotos">
      {ordenadas.map((foto, indice) => (
        <FotoProtegida key={foto.id} ler={() => ler(foto.id)}
          rotulo={`foto ${indice + 1} · ${foto.pose ? ROTULOS_DAS_POSES[foto.pose] : 'sem pose'}`} />
      ))}
    </ul>
  );
}

export function EnvioDeFotos({ envios, salva, bloqueado, onAnexar, onRepetir, onDesistir }: {
  envios: Envio[];
  /** A API só recebe foto de avaliação que já existe. */
  salva: boolean;
  bloqueado: boolean;
  onAnexar: (arquivos: File[], pose?: PoseFotoAvaliacao) => void;
  onRepetir: (chave: string) => void;
  onDesistir: (chave: string) => void;
}) {
  const [pose, setPose] = useState<PoseFotoAvaliacao | ''>('');
  return (
    <div className="campos">
      {!salva && <p className="aviso">Salve o rascunho antes de enviar fotos.</p>}
      <label htmlFor="av-pose">Pose das próximas fotos</label>
      <select id="av-pose" value={pose} disabled={!salva || bloqueado}
        onChange={(evento) => setPose(evento.target.value as PoseFotoAvaliacao | '')}>
        <option value="">Sem pose</option>
        {poses.map((opcao) => <option key={opcao} value={opcao}>{ROTULOS_DAS_POSES[opcao]}</option>)}
      </select>
      <label htmlFor="av-fotos">Adicionar fotos (JPEG ou PNG, até 20 MiB por arquivo escolhido)</label>
      <input id="av-fotos" type="file" accept={TIPOS_ACEITOS.join(',')} multiple disabled={!salva || bloqueado}
        onChange={(evento) => {
          onAnexar([...(evento.target.files ?? [])], pose || undefined);
          // Escolher o mesmo arquivo de novo precisa disparar outra vez.
          evento.target.value = '';
        }} />
      <ul aria-live="polite">
        {envios.map((envio) => (
          <li key={envio.chave} className="linha linha-parada">
            <span>{envio.nome} · {envio.pose ? ROTULOS_DAS_POSES[envio.pose] : 'sem pose'}</span>
            {envio.estado === 'enviando' ? <span className="linha-apoio">Enviando foto…</span> : (
              <>
                <span className="erro-campo">{envio.erro}</span>
                <div className="confirmar">
                  <button type="button" className="discreto" disabled={bloqueado} aria-label={`Tentar enviar ${envio.nome} de novo`}
                    onClick={() => onRepetir(envio.chave)}>Tentar de novo</button>
                  <button type="button" className="discreto" aria-label={`Desistir de ${envio.nome}`}
                    onClick={() => onDesistir(envio.chave)}>Desistir</button>
                </div>
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
