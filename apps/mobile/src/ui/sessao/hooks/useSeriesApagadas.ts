import { useEffect, useRef, useState } from 'react';

import type { SerieComSegmentos } from '../../../application/sessoes/use-cases/GetSessaoDetalheUseCase';

export const DURACAO_AVISO_MS = 6000;

/** Uma exclusão que ainda pode ser desfeita (no bi-set, uma exclusão leva várias séries). */
export interface ExclusaoPendente {
  id: string;
  series: SerieComSegmentos[];
  falhou: boolean;
}

interface Options {
  restaurar: (serie: SerieComSegmentos) => Promise<void>;
  onRestaurada: (series: SerieComSegmentos[]) => void;
  onErro: (error: unknown) => void;
}

/** Fila das séries recém-apagadas: cada aviso expira sozinho ou é desfeito. */
export function useSeriesApagadas({ restaurar, onRestaurada, onErro }: Options) {
  const [pendentes, setPendentes] = useState<ExclusaoPendente[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const restaurando = useRef(new Set<string>());
  const proximoId = useRef(0);

  useEffect(() => {
    const ativos = timers.current;
    return () => ativos.forEach(clearTimeout);
  }, []);

  const descartar = (id: string) => {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setPendentes((prev) => prev.filter((p) => p.id !== id));
  };

  const agendar = (id: string) => {
    timers.current.set(id, setTimeout(() => descartar(id), DURACAO_AVISO_MS));
  };

  const registrar = (series: SerieComSegmentos[]) => {
    if (series.length === 0) return;
    proximoId.current += 1;
    const id = String(proximoId.current);
    setPendentes((prev) => [...prev, { id, series, falhou: false }]);
    agendar(id);
  };

  const desfazer = async (id: string) => {
    const pendente = pendentes.find((p) => p.id === id);
    if (!pendente || restaurando.current.has(id)) return;
    restaurando.current.add(id);
    clearTimeout(timers.current.get(id));
    try {
      for (const serie of pendente.series) await restaurar(serie);
      onRestaurada(pendente.series);
      descartar(id);
    } catch (error) {
      onErro(error);
      setPendentes((prev) => prev.map((p) => (p.id === id ? { ...p, falhou: true } : p)));
      agendar(id);
    } finally {
      restaurando.current.delete(id);
    }
  };

  const descartarDoExercicio = (sessaoExercicioId: string) => {
    pendentes
      .filter((p) => p.series.some((s) => s.sessaoExercicioId === sessaoExercicioId))
      .forEach((p) => descartar(p.id));
  };

  return { pendentes, registrar, desfazer, descartarDoExercicio };
}
