# Pesquisa: Desenvolvimento com Halteres em Pé (seed-ex-424)

> Notas da pesquisa de 2027-01-01 (#301). Informativo: NÃO lido pelo app.
> Não é auditoria de universo: cobre um registro, criado por decisão do dono. Até aqui o catálogo o tratava como
> variante de estabilidade do sentado (`seed-ex-016`).

## Achados por fonte

**Lidas pela página ou pelo arquivo:**
- **Saeterbakken e Fimland 2013** (J Strength Cond Res 27(7):1824-31, DOI 10.1519/jsc.0b013e318276b873; resumo via
  Europe PMC, ID 23096062): EMG e 1RM de desenvolvimento com barra e halteres, sentado e em pé, 15 homens saudáveis.
  Halteres em pé, o de maior exigência de estabilidade, teve a maior atividade do deltoide e o menor 1RM.
- **Breaking Muscle**, resumo do mesmo estudo: em pé x sentado, com halteres, +8% no deltoide anterior, +24% no
  posterior e +23% no bíceps. Percentuais NÃO conferidos no artigo original; não contam como segunda fonte.
- **Universidade de Sussex**, "Standing Dumbbell Press" (PDF): primários deltoide anterior, tríceps e trapézio;
  secundários deltoide lateral, supraespinal, transverso e reto do abdome, eretores da espinha. Pés na largura dos
  ombros, coluna reta, core ativo, palmas para a frente, cotovelos sob os punhos. Erros: arquear as costas, mover o
  quadril para ajudar, amplitude diferente entre os ombros.
- **PureGym**, `dumbbell-shoulder-press`: deltoide anterior; secundários tríceps, peitoral superior e trapézio. Na
  versão em pé, glúteos e core também trabalham, para dar estabilidade e proteger a lombar. Pés na largura dos ombros.
- **Healthline**, `overhead-press-muscles`: em pé, usa também abdome e lombar; sentado, ombros e tríceps fazem o
  trabalho. Glúteos e abdome contraídos do início ao fim; lombar neutra, sem arquear; pés no mínimo na largura do quadril.
- **Garage Gym Reviews**, `dumbbell-shoulder-press`: deltoides, tríceps, trapézio, peitoral; em pé, também core e
  membros inferiores, em isometria. Erros: arquear as costas, quadril à frente ou tronco para trás, impulso do quadril,
  não estender os cotovelos, punhos dobrados. Com impulso das pernas vira push press, outro exercício.
- **Breaking Muscle**, `overhead-dumbbell-press`: contrair os glúteos antes de empurrar, coluna neutra. Erros: inclinar
  o tronco para trás, empurrar com as pernas, encurtar a amplitude. Sentado reduz a exigência de lombar e core.
- **BarBend**, `standing-vs-sitting-dumbbell-shoulder-press`: em pé ou sem encosto, o core estabiliza o tronco;
  inclinar demais aproxima o movimento de um supino inclinado. O impulso das pernas é próprio do push press.
- **BOXROX**, strict press x push press (barra): no estrito, pernas paradas, abdome firme e glúteos contraídos.
- **Tua Saúde**, `desenvolvimento-com-halteres`: em pé trabalha ombros e estabilizadores, principalmente o core, e pode
  limitar a carga; cita trapézio, tríceps e serrátil. Pés na largura dos ombros.

**Só por trecho de busca:** Fitbod (core, trapézio e manguito rotador estabilizam) e Fitwill (nome "Desenvolvimento Com
Halteres Em Pé").

**Sem acesso:** PubMed (pede cookies), BISp-Surf, Fitbod, Fitwill e Muscle & Strength (403), Yahoo (404), Tom's Guide
(texto cortado). ExRx não apareceu na busca e não foi aberto.

## Campos e sustentação

| Campo | Valor | Fontes |
|-------|-------|--------|
| `musculo_alvo` | deltoide anterior e lateral | Sussex, Garage Gym Reviews, Breaking Muscle. Sussex põe o lateral como secundário; segue a convenção da sessão `ombros_press` |
| `group_muscles` | Ombros, Triceps | Sussex, PureGym, Healthline, Garage Gym Reviews |
| `stabilizers`: core | acrescentado ao do sentado | Sussex, PureGym, Healthline, BarBend, Tua Saúde |
| `stabilizers`: gluteos | acrescentado ao do sentado | PureGym (atuam na versão em pé); Healthline e Breaking Muscle (contrair ao empurrar) |
| `stabilizers`: trapezio | igual ao sentado | Sussex, PureGym, Garage Gym Reviews, Tua Saúde |
| `stabilizers`: serratus_anterior | igual ao sentado | só Tua Saúde; mantido do `seed-ex-016` |
| `stabilizers`: rotador_externo | igual ao sentado | só trecho do Fitbod; mantido do `seed-ex-016` |
| `secondary_equipment` | nenhum | sem banco |
| `equivalent_alternatives` | seed-ex-016, seed-ex-015 | decisão do dono (#301); o estudo de 2013 compara essas posições e cargas. Gravada nos dois sentidos |

Os eretores da espinha (Sussex) e a lombar (Healthline) ficam dentro de `core`, como no `seed-ex-015`.
Não foi encontrada medida de EMG dos glúteos neste exercício: a base é orientação técnica.

## Execução e erros comuns

O catálogo não tem campo para instruções nem erros comuns (nenhum exercício tem). O conteúdo fica aqui até existir.

**Execução**
1. Em pé, pés na largura do quadril ou pouco mais, um halter em cada mão na altura dos ombros, palmas para a frente.
2. Contraia abdome e glúteos; coluna neutra.
3. Empurre os halteres para cima até estender os cotovelos, com pernas e quadril parados.
4. Desça com controle até a altura dos ombros.

**Erros comuns**
- Arquear a lombar ou inclinar o tronco para trás (Sussex, Healthline, Garage Gym Reviews, Breaking Muscle).
- Dar impulso com as pernas ou o quadril: vira push press (Garage Gym Reviews, Breaking Muscle, BarBend).
- Encurtar a amplitude (Breaking Muscle, Garage Gym Reviews).

**Largura dos pés:** a maioria das fontes diz largura dos ombros; só a Healthline cita a do quadril, como mínimo.

## Mídia

Sem mídia própria. A animação produzida no Blender espera a aprovação do dono; até lá o app mostra a imagem neutra.
