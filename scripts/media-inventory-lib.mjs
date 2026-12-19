// Inventário de mídia do catálogo de exercícios (#30): funções puras, sem E/S.
// O CLI que lê os arquivos do repo é `scripts/media-inventory.mjs`.
//
// Como o app liga exercício → mídia (ver `apps/mobile/src/ui/shared/exerciseMedia.ts`):
// a coluna `media_local` guarda uma CHAVE do pacote ('PEITORAL (1)/Supino barra.gif'),
// resolvida por `gifAssets` (GIF cheio) e `thumbAssets` (jpeg da lista). Essas chaves
// são gravadas pelas migrations (`migrations.ts`). O loader de seeds
// (`ExerciseSeedLoader` + `upsertCatalogExercise`) NÃO altera a mídia de uma linha que já
// existe: `media_local`/`media_online` do seed só valem para exercício inserido pela
// primeira vez. E, quando o id do seed não existe mas o nome normalizado já existe sob
// outro id, o loader reaproveita essa linha (com a mídia dela).

const SEM_GRUPO = '(sem grupo)';

/** Compara strings por code point — independe de locale/ICU (saída determinística). */
function compararTexto(a, b) {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

/** Réplica de `apps/mobile/src/shared/utils/normalizeText.ts`. */
export function normalizarNome(valor) {
  return valor
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

/** Ordena ids como 'seed-ex-009' < 'seed-ex-010' < 'seed-ex-100' (prefixo, depois número). */
export function compararIds(a, b) {
  const ma = /^(.*?)(\d+)$/.exec(a);
  const mb = /^(.*?)(\d+)$/.exec(b);
  if (ma && mb && ma[1] === mb[1]) return Number(ma[2]) - Number(mb[2]) || compararTexto(a, b);
  return compararTexto(a, b);
}

/** Chaves de um mapa gerado (`gifAssets.ts` / `thumbAssets.ts`): `'chave': require(...)`. */
export function extrairChavesDeAssets(fonteTs) {
  const chaves = [];
  const re = /^\s*'((?:[^'\\]|\\.)*)'\s*:\s*require\(/gm;
  for (const m of fonteTs.matchAll(re)) chaves.push(m[1].replace(/\\(.)/g, '$1'));
  return chaves;
}

/** Lê uma tupla SQL `( 'a', 1, NULL, 'it''s' )` a partir de `inicio` (posição do `(`). */
function lerTupla(sql, inicio) {
  const valores = [];
  let i = inicio + 1;
  let atual = '';
  let ehTexto = false;
  const fechar = () => {
    const cru = atual.trim();
    valores.push(ehTexto ? atual : /^null$/i.test(cru) ? null : cru);
    atual = '';
    ehTexto = false;
  };
  while (i < sql.length) {
    const c = sql[i];
    if (c === "'") {
      ehTexto = true;
      atual = '';
      i += 1;
      while (i < sql.length) {
        if (sql[i] === "'" && sql[i + 1] === "'") {
          atual += "'";
          i += 2;
        } else if (sql[i] === "'") {
          break;
        } else {
          atual += sql[i];
          i += 1;
        }
      }
      i += 1;
    } else if (c === ',') {
      fechar();
      i += 1;
    } else if (c === ')') {
      fechar();
      return { valores, fim: i + 1 };
    } else {
      if (!ehTexto) atual += c;
      i += 1;
    }
  }
  throw new Error(`Tupla SQL sem fechamento a partir da posição ${inicio}`);
}

function eventosDeInsert(sql) {
  const eventos = [];
  const re = /INSERT\s+(?:OR\s+\w+\s+)?INTO\s+exercises\s*\(([^)]*)\)\s*VALUES/gi;
  for (const m of sql.matchAll(re)) {
    const colunas = m[1].split(',').map((c) => c.trim());
    const iId = colunas.indexOf('id');
    const iMidia = colunas.indexOf('media_local');
    const iNome = colunas.indexOf('normalized_name');
    if (iId < 0) continue;
    let pos = m.index + m[0].length;
    for (;;) {
      const resto = /^\s*,?\s*\(/.exec(sql.slice(pos));
      if (!resto) break;
      const abre = pos + resto[0].length - 1;
      const { valores, fim } = lerTupla(sql, abre);
      eventos.push({
        pos: abre,
        tipo: 'insert',
        id: valores[iId],
        nomeNormalizado: iNome < 0 ? null : valores[iNome],
        mediaLocal: iMidia < 0 ? null : valores[iMidia],
      });
      pos = fim;
    }
  }
  return eventos;
}

function eventosDeUpdate(sql) {
  const eventos = [];
  const re =
    /UPDATE\s+exercises\s+SET\s+media_local\s*=\s*'((?:[^']|'')*)'\s+WHERE\s+id\s*=\s*'([^']+)'(\s+AND\s+media_local\s+IS\s+NULL)?/gi;
  for (const m of sql.matchAll(re)) {
    eventos.push({
      pos: m.index,
      tipo: 'update',
      id: m[2],
      mediaLocal: m[1].replace(/''/g, "'"),
      soSeNulo: Boolean(m[3]),
    });
  }
  return eventos;
}

function eventosDeDelete(sql) {
  const eventos = [];
  const re = /DELETE\s+FROM\s+exercises\s+WHERE\s+id\s+IN\s*\(([^)]*)\)/gi;
  for (const m of sql.matchAll(re)) {
    for (const id of m[1].matchAll(/'([^']+)'/g)) {
      eventos.push({ pos: m.index, tipo: 'delete', id: id[1] });
    }
  }
  return eventos;
}

/**
 * Reproduz, na ordem do arquivo, o efeito das migrations sobre a tabela `exercises`.
 * Devolve Map id → { nomeNormalizado, mediaLocal } do catálogo embutido que sobrevive.
 * `INSERT OR IGNORE` não sobrescreve linha existente; `UPDATE ... AND media_local IS NULL`
 * só preenche vazio; `DELETE` remove a linha.
 */
export function extrairMidiaDasMigrations(fonteTs) {
  const eventos = [
    ...eventosDeInsert(fonteTs),
    ...eventosDeUpdate(fonteTs),
    ...eventosDeDelete(fonteTs),
  ].sort((a, b) => a.pos - b.pos);
  const linhas = new Map();
  for (const ev of eventos) {
    if (ev.tipo === 'insert') {
      if (!linhas.has(ev.id)) {
        linhas.set(ev.id, { nomeNormalizado: ev.nomeNormalizado, mediaLocal: ev.mediaLocal ?? null });
      }
    } else if (ev.tipo === 'update') {
      const linha = linhas.get(ev.id);
      if (linha && !(ev.soSeNulo && linha.mediaLocal !== null)) linha.mediaLocal = ev.mediaLocal;
    } else {
      linhas.delete(ev.id);
    }
  }
  return linhas;
}

function ehMidiaExterna(valor) {
  return valor.startsWith('file://') || valor.startsWith('http');
}

function classificar(mediaLocal, mediaOnline, gifs) {
  if (mediaLocal && (ehMidiaExterna(mediaLocal) || gifs.has(mediaLocal))) return 'local';
  if (mediaOnline) return 'online';
  return mediaLocal ? 'ponteiro_morto' : 'sem_midia';
}

/**
 * Cruza seeds × migrations × mapas de assets, simulando o loader de seeds sobre o
 * catálogo embutido (instalação limpa, seeds na ordem recebida).
 *
 * @param {object} entrada
 * @param {{arquivo: string, exercises: object[]}[]} entrada.seeds  arquivos de seed já parseados
 * @param {Map<string, {nomeNormalizado: string|null, mediaLocal: string|null}>} entrada.midiaMigrations
 *        saída de extrairMidiaDasMigrations
 * @param {string[]} entrada.chavesGif                              chaves de gifAssets
 * @param {string[]} entrada.chavesThumb                            chaves de thumbAssets
 */
export function montarInventario({ seeds, midiaMigrations, chavesGif, chavesThumb }) {
  const gifs = new Set(chavesGif);
  const thumbs = new Set(chavesThumb);
  const vistos = new Set();
  const exercicios = [];
  // Estado simulado do banco: id → { nomeNormalizado, mediaLocal, mediaOnline }.
  const banco = new Map();
  for (const [id, linha] of midiaMigrations) banco.set(id, { mediaOnline: null, ...linha });
  const idPorNome = () => new Map([...banco].map(([id, l]) => [l.nomeNormalizado, id]));
  const cobertos = new Set();

  for (const seed of seeds) {
    for (const entry of seed.exercises) {
      if (vistos.has(entry.id)) throw new Error(`Id duplicado nos seeds: ${entry.id}`);
      vistos.add(entry.id);
      const nomeNormalizado = normalizarNome(entry.name);
      let idEfetivo = entry.id;
      if (banco.has(entry.id)) {
        banco.get(entry.id).nomeNormalizado = nomeNormalizado;
      } else {
        const mesmoNome = idPorNome().get(nomeNormalizado);
        if (mesmoNome) idEfetivo = mesmoNome;
        else {
          banco.set(entry.id, {
            nomeNormalizado,
            mediaLocal: entry.media_local ?? null,
            mediaOnline: entry.media_online ?? null,
          });
        }
      }
      cobertos.add(idEfetivo);
      const { mediaLocal, mediaOnline } = banco.get(idEfetivo);
      const status = classificar(mediaLocal, mediaOnline, gifs);
      exercicios.push({
        id: entry.id,
        nome: entry.name,
        grupo: entry.group_muscles?.[0] ?? SEM_GRUPO,
        arquivo: seed.arquivo,
        reaproveitaId: idEfetivo === entry.id ? null : idEfetivo,
        mediaLocal,
        mediaOnline,
        status,
        temMidia: status === 'local' || status === 'online',
        semThumb: Boolean(mediaLocal) && gifs.has(mediaLocal) && !thumbs.has(mediaLocal),
      });
    }
  }
  exercicios.sort((a, b) => compararIds(a.id, b.id));

  const porGrupo = new Map();
  for (const ex of exercicios) {
    const g = porGrupo.get(ex.grupo) ?? { grupo: ex.grupo, total: 0, comMidia: 0, semMidia: 0 };
    g.total += 1;
    if (ex.temMidia) g.comMidia += 1;
    else g.semMidia += 1;
    porGrupo.set(ex.grupo, g);
  }
  const grupos = [...porGrupo.values()].sort((a, b) => compararTexto(a.grupo, b.grupo));

  const usadas = new Set([...banco.values()].map((l) => l.mediaLocal).filter(Boolean));
  const foraDosSeeds = [...midiaMigrations.keys()].filter((id) => !cobertos.has(id)).sort(compararIds);
  const foraComMidia = foraDosSeeds.filter((id) => {
    const midia = banco.get(id).mediaLocal;
    return Boolean(midia) && gifs.has(midia);
  }).length;

  const comMidia = exercicios.filter((e) => e.temMidia).length;
  return {
    total: exercicios.length,
    comMidia,
    semMidia: exercicios.length - comMidia,
    totalGifs: gifs.size,
    totalThumbs: thumbs.size,
    grupos,
    exercicios,
    semMidiaLista: exercicios.filter((e) => !e.temMidia),
    ponteirosMortos: exercicios.filter((e) => e.status === 'ponteiro_morto'),
    semThumb: exercicios.filter((e) => e.semThumb),
    gifsOrfaos: [...gifs].filter((k) => !usadas.has(k)).sort(compararTexto),
    reaproveitados: exercicios.filter((e) => e.reaproveitaId),
    foraDosSeeds,
    foraComMidia,
  };
}

function celula(texto) {
  return String(texto).replace(/\|/g, '\\|');
}

function tabela(cabecalho, linhas) {
  return [
    `| ${cabecalho.join(' | ')} |`,
    `| ${cabecalho.map(() => '---').join(' | ')} |`,
    ...linhas.map((l) => `| ${l.map(celula).join(' | ')} |`),
  ];
}

/** Markdown de `docs/exercises/media-inventory.md`. Sem data/hora: mesma entrada → mesma saída. */
export function renderizarMarkdown(inv) {
  const pct = (n) => (inv.total === 0 ? '0,0' : ((n / inv.total) * 100).toFixed(1).replace('.', ','));
  const out = [
    '# Inventário de mídia do catálogo de exercícios',
    '',
    '> **Arquivo gerado — não edite à mão.** Rode `node scripts/media-inventory.mjs` para atualizar',
    '> (`--check` falha se este arquivo estiver desatualizado). Issue #30.',
    '',
    'Cruza os seeds (`apps/mobile/src/infrastructure/exercises/seeds/*.json`) com a mídia que o app',
    'consegue exibir: a chave `media_local` de cada exercício (gravada pelas migrations em',
    '`apps/mobile/src/infrastructure/persistence/sqlite/migrations.ts`, ou pelo próprio seed) precisa',
    'existir em `gifAssets.ts`. Exercício **com mídia** = chave resolvida em `gifAssets`, ou',
    '`media_online` preenchido no seed. Os demais exibem `exercise-placeholder.png`.',
    '',
    '## Resumo',
    '',
    ...tabela(
      ['Métrica', 'Valor'],
      [
        ['Exercícios no catálogo (seeds)', inv.total],
        ['Com mídia', `${inv.comMidia} (${pct(inv.comMidia)}%)`],
        ['Sem mídia', `${inv.semMidia} (${pct(inv.semMidia)}%)`],
        ['GIFs no pacote (`gifAssets.ts`)', inv.totalGifs],
        ['Thumbs no pacote (`thumbAssets.ts`)', inv.totalThumbs],
        ['GIFs do pacote sem exercício apontando', inv.gifsOrfaos.length],
        ['Ponteiros mortos (`media_local` fora de `gifAssets`)', inv.ponteirosMortos.length],
        ['Exercícios com GIF mas sem thumb', inv.semThumb.length],
        ['Seeds que reaproveitam linha das migrations pelo nome', inv.reaproveitados.length],
        [
          'Exercícios só das migrations, sem seed (fora dos totais acima)',
          `${inv.foraDosSeeds.length} (${inv.foraComMidia} com mídia)`,
        ],
        [
          'Catálogo no app em instalação limpa (seeds + só-migrations)',
          `${inv.total + inv.foraDosSeeds.length} (${inv.comMidia + inv.foraComMidia} com mídia)`,
        ],
      ],
    ),
    '',
    '## Por grupo muscular',
    '',
    'Grupo = primeiro item de `group_muscles` (o mesmo critério de agrupamento do catálogo no app).',
    '',
    ...tabela(
      ['Grupo', 'Total', 'Com mídia', 'Sem mídia'],
      [
        ...inv.grupos.map((g) => [g.grupo, g.total, g.comMidia, g.semMidia]),
        ['**Total**', inv.total, inv.comMidia, inv.semMidia],
      ],
    ),
    '',
    '## GIFs de baixa qualidade',
    '',
    'Não há métrica de qualidade por arquivo. Por decisão registrada em',
    '`docs/exercises/catalog-maintenance.md` §5, **todos** os GIFs do pacote são considerados de',
    `baixa qualidade e serão substituídos — ou seja, os ${inv.comMidia} exercícios "com mídia" acima também`,
    'entram no escopo de substituição da issue #30, com prioridade menor que os sem mídia.',
    '',
    `## Exercícios sem mídia (${inv.semMidiaLista.length})`,
    '',
  ];

  for (const g of inv.grupos) {
    const itens = inv.semMidiaLista.filter((e) => e.grupo === g.grupo);
    if (itens.length === 0) continue;
    out.push(`### ${g.grupo} (${itens.length})`, '');
    out.push(...tabela(['Id', 'Nome', 'Seed'], itens.map((e) => [e.id, e.nome, e.arquivo])), '');
  }

  out.push(`## Ponteiros mortos (${inv.ponteirosMortos.length})`, '');
  if (inv.ponteirosMortos.length === 0) out.push('Nenhum.', '');
  else {
    out.push(
      ...tabela(
        ['Id', 'Nome', '`media_local`'],
        inv.ponteirosMortos.map((e) => [e.id, e.nome, e.mediaLocal]),
      ),
      '',
    );
  }

  out.push(`## Exercícios com GIF mas sem thumb (${inv.semThumb.length})`, '');
  if (inv.semThumb.length === 0) out.push('Nenhum.', '');
  else {
    out.push(
      ...tabela(['Id', 'Nome', '`media_local`'], inv.semThumb.map((e) => [e.id, e.nome, e.mediaLocal])),
      '',
    );
  }

  out.push(`## GIFs do pacote sem exercício apontando (${inv.gifsOrfaos.length})`, '');
  if (inv.gifsOrfaos.length === 0) out.push('Nenhum.', '');
  else out.push(...inv.gifsOrfaos.map((k) => `- \`${k}\``), '');

  out.push(`## Seeds que reaproveitam linha das migrations pelo nome (${inv.reaproveitados.length})`, '');
  if (inv.reaproveitados.length === 0) out.push('Nenhum.', '');
  else {
    out.push(
      'O id do seed não existe nas migrations, mas o nome normalizado já existe sob outro id: o',
      'loader reaproveita essa linha, e o exercício aparece no app com a mídia dela.',
      '',
      ...tabela(
        ['Id do seed', 'Nome', 'Linha reaproveitada', 'Com mídia'],
        inv.reaproveitados.map((e) => [e.id, e.nome, e.reaproveitaId, e.temMidia ? 'sim' : 'não']),
      ),
      '',
    );
  }

  out.push(`## Exercícios só das migrations, sem seed (${inv.foraDosSeeds.length})`, '');
  if (inv.foraDosSeeds.length === 0) out.push('Nenhum.', '');
  else {
    out.push(
      'Existem no banco do app (catálogo embutido), mas nenhum seed os cobre; ficam fora dos totais',
      `por grupo. ${inv.foraComMidia} de ${inv.foraDosSeeds.length} têm mídia no pacote.`,
      '',
      ...inv.foraDosSeeds.map((id) => `- \`${id}\``),
      '',
    );
  }

  return `${out.join('\n').trimEnd()}\n`;
}
