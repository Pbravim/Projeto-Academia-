// O catálogo guarda os nomes sem acento ("Panturrilha em Pe", "Elevacao Lateral"),
// e a busca usa a forma normalizada, que não muda. Aqui só a exibição ganha acento,
// palavra por palavra; palavra fora da tabela aparece como foi gravada. Só entra
// aqui troca que mantém a forma normalizada: quem lê o nome na tela e o digita
// na busca tem de achar o exercício.
const ACENTOS: Record<string, string> = {
  abdomen: 'abdômen', abducao: 'abdução', abraco: 'abraço', aducao: 'adução',
  antebraco: 'antebraço', ativacao: 'ativação', avancada: 'avançada', avancado: 'avançado', avanco: 'avanço',
  aviao: 'avião', balanco: 'balanço', bastao: 'bastão', biceps: 'bíceps', bonus: 'bônus', braco: 'braço',
  bracos: 'braços', bulgaro: 'búlgaro', cabeca: 'cabeça', chao: 'chão', circulo: 'círculo', circulos: 'círculos',
  contracao: 'contração', crianca: 'criança', decubito: 'decúbito', dinamico: 'dinâmico', distracao: 'distração',
  dobradica: 'dobradiça', elastico: 'elástico', elevacao: 'elevação', elevacoes: 'elevações', eliptico: 'elíptico',
  equilibrio: 'equilíbrio', ergometrica: 'ergométrica', ergometro: 'ergômetro', escapula: 'escápula',
  escorpiao: 'escorpião', excentrica: 'excêntrica', extensao: 'extensão', flexao: 'flexão', flexoes: 'flexões',
  forca: 'força', frances: 'francês', gastrocnemio: 'gastrocnêmio', gluteo: 'glúteo', gluteos: 'glúteos',
  hiperextensao: 'hiperextensão', inclinacao: 'inclinação', isometrica: 'isométrica', isometrico: 'isométrico',
  maos: 'mãos', maquina: 'máquina', media: 'média', nordica: 'nórdica', obliquo: 'oblíquo', pe: 'pé', pes: 'pés',
  pelvica: 'pélvica', pendulo: 'pêndulo', pescoco: 'pescoço', portao: 'portão', posicao: 'posição',
  pronacao: 'pronação', quadriceps: 'quadríceps', quadrupede: 'quadrúpede', reabilitacao: 'reabilitação',
  repeticoes: 'repetições', retracao: 'retração', rotacao: 'rotação', rotacoes: 'rotações', serratil: 'serrátil',
  soleo: 'sóleo', supinacao: 'supinação', sustentacao: 'sustentação', toracica: 'torácica', torcao: 'torção',
  tracao: 'tração', tras: 'trás', trapezio: 'trapézio', triangulo: 'triângulo', triceps: 'tríceps',
  variacao: 'variação',
};

function comACaixaDe(original: string, acentuada: string): string {
  if (original.length > 1 && original === original.toUpperCase()) return acentuada.toUpperCase();
  if (original[0] === original[0].toUpperCase()) return acentuada[0].toUpperCase() + acentuada.slice(1);
  return acentuada;
}

/** Nome de exercício como deve aparecer na tela, com os acentos que o catálogo não guarda. */
export function exerciseNameLabel(name: string): string {
  return name.replace(/[A-Za-z]+/g, (palavra, posicao: number) => {
    // Palavra colada em letra acentuada já foi escrita com acento por quem a digitou.
    const vizinhas = `${name[posicao - 1] ?? ''}${name[posicao + palavra.length] ?? ''}`;
    if (/[À-ÿ]/.test(vizinhas)) return palavra;
    const acentuada = ACENTOS[palavra.toLowerCase()];
    return acentuada ? comACaixaDe(palavra, acentuada) : palavra;
  });
}
