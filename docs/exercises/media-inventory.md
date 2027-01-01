# Inventário de mídia do catálogo de exercícios

> **Arquivo gerado — não edite à mão.** Rode `node scripts/media-inventory.mjs` para atualizar
> (`--check` falha se este arquivo estiver desatualizado). Issue #30.

Cruza os seeds (`apps/mobile/src/infrastructure/exercises/seeds/*.json`) com a mídia que o app
consegue exibir: a chave `media_local` de cada exercício (gravada pelas migrations em
`apps/mobile/src/infrastructure/persistence/sqlite/migrations.ts`, ou pelo próprio seed) precisa
existir em `gifAssets.ts`. Exercício **com mídia** = chave resolvida em `gifAssets`, ou
`media_online` preenchido no seed. Os demais exibem `exercise-placeholder.png`.

## Resumo

| Métrica | Valor |
| --- | --- |
| Exercícios no catálogo (seeds) | 531 |
| Com mídia | 200 (37,7%) |
| Sem mídia | 331 (62,3%) |
| GIFs no pacote (`gifAssets.ts`) | 206 |
| Thumbs no pacote (`thumbAssets.ts`) | 206 |
| GIFs do pacote sem exercício apontando | 0 |
| Ponteiros mortos (`media_local` fora de `gifAssets`) | 0 |
| Exercícios com GIF mas sem thumb | 0 |
| Seeds que reaproveitam linha das migrations pelo nome | 1 |
| Exercícios só das migrations, sem seed (fora dos totais acima) | 15 (15 com mídia) |
| Catálogo no app em instalação limpa (seeds + só-migrations) | 546 (215 com mídia) |

## Por grupo muscular

Grupo = primeiro item de `group_muscles` (o mesmo critério de agrupamento do catálogo no app).

| Grupo | Total | Com mídia | Sem mídia |
| --- | --- | --- | --- |
| Abdomen | 34 | 21 | 13 |
| Adutores | 2 | 2 | 0 |
| Alongamento | 24 | 0 | 24 |
| Aquecimento | 23 | 0 | 23 |
| Biceps | 27 | 14 | 13 |
| Cardio | 34 | 0 | 34 |
| Costas | 52 | 35 | 17 |
| Gluteos | 16 | 9 | 7 |
| Lombar | 1 | 1 | 0 |
| Mobilidade | 39 | 0 | 39 |
| Ombros | 45 | 22 | 23 |
| Panturrilha | 6 | 4 | 2 |
| Peito | 69 | 34 | 35 |
| Posterior | 19 | 11 | 8 |
| Quadriceps | 37 | 20 | 17 |
| Reabilitacao | 65 | 0 | 65 |
| Trapezio | 1 | 0 | 1 |
| Triceps | 37 | 27 | 10 |
| **Total** | 531 | 200 | 331 |

## GIFs de baixa qualidade

Não há métrica de qualidade por arquivo. Por decisão registrada em
`docs/exercises/catalog-maintenance.md` §5, **todos** os GIFs do pacote são considerados de
baixa qualidade e serão substituídos — ou seja, os 200 exercícios "com mídia" acima também
entram no escopo de substituição da issue #30, com prioridade menor que os sem mídia.

## Exercícios sem mídia (331)

### Abdomen (13)

| Id | Nome | Seed |
| --- | --- | --- |
| seed-ex-122 | Elevacao de Pernas Suspensa | abdome.json |
| seed-ex-123 | Rollout na Roda Abdominal | abdome.json |
| seed-ex-124 | Pallof Press | abdome.json |
| seed-ex-125 | Abdominal Russo | abdome.json |
| seed-ex-126 | Lenhador no Cabo | abdome.json |
| seed-ex-127 | Prancha Lateral | abdome.json |
| seed-ex-128 | Abdominal Bicicleta | abdome.json |
| seed-ex-134 | Kettlebell Windmill | forca_kettlebell.json |
| seed-ex-137 | Suitcase Carry | forca_kettlebell.json |
| seed-ex-318 | Rotacao Landmine 180 | forca_landmine.json |
| seed-ex-331 | Pike TRX | forca_suspension_trainer.json |
| seed-ex-332 | Abdominal Grupado TRX | forca_suspension_trainer.json |
| seed-ex-333 | Fallout TRX | forca_suspension_trainer.json |

### Alongamento (24)

| Id | Nome | Seed |
| --- | --- | --- |
| seed-ex-172 | Alongamento Lateral do Pescoco | alongamento_estatico.json |
| seed-ex-173 | Alongamento Posterior do Pescoco | alongamento_estatico.json |
| seed-ex-174 | Alongamento do Ombro Cruzado | alongamento_estatico.json |
| seed-ex-175 | Alongamento de Dorsais Acima da Cabeca | alongamento_estatico.json |
| seed-ex-176 | Postura da Crianca | alongamento_estatico.json |
| seed-ex-177 | Alongamento de Triceps Acima da Cabeca | alongamento_estatico.json |
| seed-ex-178 | Alongamento de Peito na Porta | alongamento_estatico.json |
| seed-ex-179 | Alongamento de Biceps na Parede | alongamento_estatico.json |
| seed-ex-180 | Alongamento de Flexores do Punho | alongamento_estatico.json |
| seed-ex-181 | Alongamento de Extensores do Punho | alongamento_estatico.json |
| seed-ex-182 | Torcao Espinhal Sentado | alongamento_estatico.json |
| seed-ex-183 | Alongamento de Flexores do Quadril Ajoelhado | alongamento_estatico.json |
| seed-ex-184 | Alongamento de Quadriceps em Pe | alongamento_estatico.json |
| seed-ex-185 | Alongamento de Gluteos Figura Quatro | alongamento_estatico.json |
| seed-ex-186 | Alongamento Joelho ao Peito | alongamento_estatico.json |
| seed-ex-187 | Alongamento de Isquiotibiais Sentado | alongamento_estatico.json |
| seed-ex-188 | Alongamento de Isquiotibiais Deitado com Faixa | alongamento_estatico.json |
| seed-ex-189 | Alongamento Borboleta | alongamento_estatico.json |
| seed-ex-190 | Alongamento do Sapo | alongamento_estatico.json |
| seed-ex-191 | Alongamento Lateral de Adutores em Pe | alongamento_estatico.json |
| seed-ex-192 | Alongamento da Banda Iliotibial em Pe | alongamento_estatico.json |
| seed-ex-193 | Alongamento de Gastrocnemio na Parede | alongamento_estatico.json |
| seed-ex-194 | Alongamento de Soleo Joelho Flexionado | alongamento_estatico.json |
| seed-ex-195 | Alongamento de Canela em Pe | alongamento_estatico.json |

### Aquecimento (23)

| Id | Nome | Seed |
| --- | --- | --- |
| seed-ex-196 | Balanco de Perna Frontal | aquecimento_dinamico.json |
| seed-ex-197 | Balanco de Perna Lateral | aquecimento_dinamico.json |
| seed-ex-198 | Afundo Caminhando | aquecimento_dinamico.json |
| seed-ex-199 | Afundo com Rotacao | aquecimento_dinamico.json |
| seed-ex-200 | Inchworm (Caminhada das Maos) | aquecimento_dinamico.json |
| seed-ex-201 | World's Greatest Stretch | aquecimento_dinamico.json |
| seed-ex-202 | Afundo Spiderman | aquecimento_dinamico.json |
| seed-ex-203 | Circulo de Quadril (Abre-Portao) | aquecimento_dinamico.json |
| seed-ex-204 | Circulos de Braco | aquecimento_dinamico.json |
| seed-ex-205 | Balanco de Bracos (Abraco) | aquecimento_dinamico.json |
| seed-ex-206 | Passagem de Ombro com Faixa | aquecimento_dinamico.json |
| seed-ex-207 | Rotacao de Tronco em Pe | aquecimento_dinamico.json |
| seed-ex-208 | Rotacao Toracica em Pe | aquecimento_dinamico.json |
| seed-ex-209 | Soldadinho (Chute Perna Estendida) | aquecimento_dinamico.json |
| seed-ex-210 | Chute no Gluteo (Butt Kick) | aquecimento_dinamico.json |
| seed-ex-211 | Joelho Alto (Drill) | aquecimento_dinamico.json |
| seed-ex-212 | A-Skip | aquecimento_dinamico.json |
| seed-ex-213 | Abraco de Joelho Caminhando | aquecimento_dinamico.json |
| seed-ex-214 | Puxada de Calcanhar Caminhando | aquecimento_dinamico.json |
| seed-ex-215 | Gato-Camelo Dinamico | aquecimento_dinamico.json |
| seed-ex-216 | Saltito de Tornozelo (Pogo) | aquecimento_dinamico.json |
| seed-ex-217 | Deslocamento Lateral | aquecimento_dinamico.json |
| seed-ex-218 | Afundo Lateral Dinamico | aquecimento_dinamico.json |

### Biceps (13)

| Id | Nome | Seed |
| --- | --- | --- |
| seed-ex-096 | Rosca Direta com Barra W | biceps.json |
| seed-ex-097 | Rosca Inclinada com Halteres | biceps.json |
| seed-ex-098 | Rosca Martelo com Halteres | biceps.json |
| seed-ex-099 | Rosca Martelo na Corda no Cabo | biceps.json |
| seed-ex-100 | Rosca Inversa com Barra | biceps.json |
| seed-ex-101 | Rosca Zottman | biceps.json |
| seed-ex-102 | Rosca Arrasto | biceps.json |
| seed-ex-103 | Rosca Spider | biceps.json |
| seed-ex-104 | Rosca Bayesian no Cabo | biceps.json |
| seed-ex-105 | Rosca Scott Iso-lateral na Maquina | biceps.json |
| seed-ex-326 | Rosca Biceps TRX | forca_suspension_trainer.json |
| seed-ex-378 | Rosca Direta com Elastico | forca_elastico_funcional.json |
| seed-ex-379 | Rosca Martelo com Elastico | forca_elastico_funcional.json |

### Cardio (34)

| Id | Nome | Seed |
| --- | --- | --- |
| seed-ex-138 | Corrida na Esteira | cardio_steady_state.json |
| seed-ex-139 | Caminhada na Esteira | cardio_steady_state.json |
| seed-ex-140 | Bicicleta Ergometrica | cardio_steady_state.json |
| seed-ex-141 | Bicicleta Reclinada | cardio_steady_state.json |
| seed-ex-142 | Spinning | cardio_steady_state.json |
| seed-ex-143 | Eliptico | cardio_steady_state.json |
| seed-ex-144 | Remo Ergometro | cardio_steady_state.json |
| seed-ex-145 | Escada (Stairmaster) | cardio_steady_state.json |
| seed-ex-146 | Ski Erg | cardio_steady_state.json |
| seed-ex-147 | Air Bike | cardio_steady_state.json |
| seed-ex-148 | Arc Trainer | cardio_steady_state.json |
| seed-ex-149 | VersaClimber | cardio_steady_state.json |
| seed-ex-150 | Jacob's Ladder | cardio_steady_state.json |
| seed-ex-151 | Ergometro de Braco | cardio_steady_state.json |
| seed-ex-152 | Pular Corda | cardio_steady_state.json |
| seed-ex-153 | Corrida ao Ar Livre | cardio_steady_state.json |
| seed-ex-154 | Burpee | cardio_hiit_funcional.json |
| seed-ex-155 | Polichinelo | cardio_hiit_funcional.json |
| seed-ex-156 | Elevacao de Joelhos | cardio_hiit_funcional.json |
| seed-ex-157 | Mountain Climber | cardio_hiit_funcional.json |
| seed-ex-158 | Agachamento com Salto | cardio_hiit_funcional.json |
| seed-ex-159 | Salto na Caixa | cardio_hiit_funcional.json |
| seed-ex-160 | Salto Horizontal | cardio_hiit_funcional.json |
| seed-ex-161 | Tuck Jump | cardio_hiit_funcional.json |
| seed-ex-162 | Skater | cardio_hiit_funcional.json |
| seed-ex-163 | Afundo com Salto | cardio_hiit_funcional.json |
| seed-ex-164 | Slam de Bola | cardio_hiit_funcional.json |
| seed-ex-165 | Plank-to-Push-Up | cardio_hiit_funcional.json |
| seed-ex-166 | Bear Crawl | cardio_hiit_funcional.json |
| seed-ex-167 | Battle Ropes | cardio_hiit_funcional.json |
| seed-ex-168 | Sprint Intervals | cardio_hiit_funcional.json |
| seed-ex-169 | Air Bike Intervalado | cardio_hiit_funcional.json |
| seed-ex-170 | Remo Ergometro Intervalado | cardio_hiit_funcional.json |
| seed-ex-171 | Shuttle Run | cardio_hiit_funcional.json |

### Costas (17)

| Id | Nome | Seed |
| --- | --- | --- |
| seed-ex-071 | Barra Fixa Supinada | costas_pull_vertical.json |
| seed-ex-072 | Barra Fixa Pegada Neutra | costas_pull_vertical.json |
| seed-ex-073 | Puxada Supinada | costas_pull_vertical.json |
| seed-ex-074 | Puxada Pegada Neutra | costas_pull_vertical.json |
| seed-ex-075 | Pulldown com Bracos Estendidos | costas_pull_vertical.json |
| seed-ex-076 | Puxada na Maquina | costas_pull_vertical.json |
| seed-ex-077 | Pullover com Barra | costas_pull_vertical.json |
| seed-ex-078 | Remada Pendlay | costas_pull_horizontal.json |
| seed-ex-079 | Remada Curvada Supinada com Barra | costas_pull_horizontal.json |
| seed-ex-080 | Remada Invertida | costas_pull_horizontal.json |
| seed-ex-081 | Seal Row | costas_pull_horizontal.json |
| seed-ex-319 | Remada Meadows | forca_landmine.json |
| seed-ex-321 | Remada TRX | forca_suspension_trainer.json |
| seed-ex-341 | Pullover na Maquina | forca_maquinas_especializadas.json |
| seed-ex-375 | Puxada Alta com Elastico | forca_elastico_funcional.json |
| seed-ex-417 | Remada Articulada Unilateral | costas_pull_horizontal.json |
| seed-ex-418 | Puxada Articulada Unilateral | costas_pull_vertical.json |

### Gluteos (7)

| Id | Nome | Seed |
| --- | --- | --- |
| seed-ex-119 | Cadeira Abdutora | posterior_gluteos.json |
| seed-ex-120 | Pull-Through no Cabo | posterior_gluteos.json |
| seed-ex-121 | Gluteo na Maquina | posterior_gluteos.json |
| seed-ex-343 | Hiperextensao Reversa | forca_maquinas_especializadas.json |
| seed-ex-344 | Hack Squat Reverso | forca_maquinas_especializadas.json |
| seed-ex-421 | Elevacao Pelvica na Maquina | posterior_gluteos.json |
| seed-ex-422 | Abducao de Quadril na Polia | posterior_gluteos.json |

### Mobilidade (39)

| Id | Nome | Seed |
| --- | --- | --- |
| seed-ex-219 | CARs de Quadril (Rotacoes Articulares Controladas) | mobilidade_inferior.json |
| seed-ex-220 | Hidrante (Abducao de Quadril Ajoelhado) | mobilidade_inferior.json |
| seed-ex-221 | Concha (Clam) | mobilidade_inferior.json |
| seed-ex-222 | Troca 90/90 de Quadril | mobilidade_inferior.json |
| seed-ex-223 | Elevacao no 90/90 (Lift-Off) | mobilidade_inferior.json |
| seed-ex-224 | Avancada de Quadril Ativa (Hip Flexor Raise) | mobilidade_inferior.json |
| seed-ex-225 | Aviao de Quadril (Hip Airplane) | mobilidade_inferior.json |
| seed-ex-226 | Balanco de Quadril na Posicao do Sapo | mobilidade_inferior.json |
| seed-ex-227 | Balanco de Adutores Ajoelhado | mobilidade_inferior.json |
| seed-ex-228 | Agachamento Profundo de Mobilidade (Prying Squat) | mobilidade_inferior.json |
| seed-ex-229 | Agachamento Cossaco de Mobilidade | mobilidade_inferior.json |
| seed-ex-230 | Pombo Ativo (Active Pigeon) | mobilidade_inferior.json |
| seed-ex-231 | Escorpiao (Scorpion) | mobilidade_inferior.json |
| seed-ex-232 | Couch Stretch Ativo | mobilidade_inferior.json |
| seed-ex-233 | Balanco de Tornozelo Joelho a Parede | mobilidade_inferior.json |
| seed-ex-234 | CARs de Tornozelo | mobilidade_inferior.json |
| seed-ex-235 | Balanco de Tornozelo Ajoelhado | mobilidade_inferior.json |
| seed-ex-236 | Balanco de Perna Frontal com Faixa | mobilidade_inferior.json |
| seed-ex-237 | Distracao de Quadril com Faixa | mobilidade_inferior.json |
| seed-ex-238 | Gato-Camelo (Cat-Cow) | mobilidade_superior_coluna.json |
| seed-ex-239 | Gato-Camelo Segmentar | mobilidade_superior_coluna.json |
| seed-ex-240 | Esfinge para Cobra (Sphinx to Cobra) | mobilidade_superior_coluna.json |
| seed-ex-241 | Extensao Toracica no Rolo de Espuma | mobilidade_superior_coluna.json |
| seed-ex-242 | Open Book Deitado (Rotacao Toracica) | mobilidade_superior_coluna.json |
| seed-ex-243 | Rotacao Toracica Quadrupede (T-Spine Windmill) | mobilidade_superior_coluna.json |
| seed-ex-244 | Passar a Linha na Agulha (Thread the Needle) | mobilidade_superior_coluna.json |
| seed-ex-245 | Rotacao Toracica Sentado | mobilidade_superior_coluna.json |
| seed-ex-246 | CARs de Ombro (Rotacoes Articulares Controladas) | mobilidade_superior_coluna.json |
| seed-ex-247 | Rotacao de Ombros (Shoulder Rolls) | mobilidade_superior_coluna.json |
| seed-ex-248 | CARs de Escapula (Rotacoes Escapulares) | mobilidade_superior_coluna.json |
| seed-ex-249 | Flexoes Escapulares (Scapular Push-Up) | mobilidade_superior_coluna.json |
| seed-ex-250 | Deslizamento na Parede (Wall Slides) | mobilidade_superior_coluna.json |
| seed-ex-251 | Prone Y-T-W (Elevacoes Escapulares em Decubito Ventral) | mobilidade_superior_coluna.json |
| seed-ex-252 | Passagem de Ombro com Bastao (Dislocate) | mobilidade_superior_coluna.json |
| seed-ex-253 | Passagem de Ombro com Faixa (Mobilidade) | mobilidade_superior_coluna.json |
| seed-ex-254 | CARs de Pescoco (Mobilidade Cervical) | mobilidade_superior_coluna.json |
| seed-ex-255 | CARs de Punho (Circulos de Punho) | mobilidade_superior_coluna.json |
| seed-ex-256 | Halo com Kettlebell | mobilidade_superior_coluna.json |
| seed-ex-257 | Arm Bar com Kettlebell | mobilidade_superior_coluna.json |

### Ombros (23)

| Id | Nome | Seed |
| --- | --- | --- |
| seed-ex-082 | Desenvolvimento na Maquina | ombros_press.json |
| seed-ex-083 | Desenvolvimento Unilateral na Maquina | ombros_press.json |
| seed-ex-084 | Desenvolvimento Unilateral com Haltere | ombros_press.json |
| seed-ex-085 | Desenvolvimento com Halteres Pegada Neutra | ombros_press.json |
| seed-ex-086 | Desenvolvimento Unilateral no Cabo | ombros_press.json |
| seed-ex-087 | Desenvolvimento no Cabo | ombros_press.json |
| seed-ex-088 | Push Press com Barra | ombros_press.json |
| seed-ex-089 | Flexao Pino | ombros_press.json |
| seed-ex-090 | Desenvolvimento Sentado no Chao | ombros_press.json |
| seed-ex-091 | Elevacao Lateral Inclinada no Cabo | ombros_lateral.json |
| seed-ex-092 | Elevacao Frontal com Barra | ombros_lateral.json |
| seed-ex-093 | Crucifixo Invertido no Cabo | ombros_lateral.json |
| seed-ex-094 | Crucifixo Invertido Inclinado | ombros_lateral.json |
| seed-ex-095 | Remada Alta no Cabo | ombros_lateral.json |
| seed-ex-133 | Turkish Get-Up | forca_kettlebell.json |
| seed-ex-135 | Bottoms-Up Press | forca_kettlebell.json |
| seed-ex-314 | Desenvolvimento Landmine Unilateral | forca_landmine.json |
| seed-ex-320 | Elevacao Lateral Landmine | forca_landmine.json |
| seed-ex-324 | Crucifixo Invertido TRX | forca_suspension_trainer.json |
| seed-ex-325 | Elevacao Y TRX | forca_suspension_trainer.json |
| seed-ex-376 | Pull-Apart com Elastico | forca_elastico_funcional.json |
| seed-ex-377 | Elevacao Lateral com Elastico | forca_elastico_funcional.json |
| seed-ex-424 | Desenvolvimento com Halteres em Pe | ombros_press.json |

### Panturrilha (2)

| Id | Nome | Seed |
| --- | --- | --- |
| seed-ex-129 | Panturrilha no Leg Press | panturrilha.json |
| seed-ex-130 | Panturrilha Donkey | panturrilha.json |

### Peito (35)

| Id | Nome | Seed |
| --- | --- | --- |
| seed-ex-044 | Supino Declinado com Halteres | peito_press.json |
| seed-ex-046 | Flexao Declinada | peito_press.json |
| seed-ex-047 | Flexao Inclinada | peito_press.json |
| seed-ex-048 | Mergulho para Peito | peito_press.json |
| seed-ex-049 | Press Peitoral Inclinado na Maquina | peito_press.json |
| seed-ex-050 | Press Peitoral Declinado na Maquina | peito_press.json |
| seed-ex-051 | Press de Peito no Cabo em Pe | peito_press.json |
| seed-ex-052 | Floor Press com Halteres | peito_press.json |
| seed-ex-053 | Floor Press com Barra | peito_press.json |
| seed-ex-054 | Supino com Pegada Invertida | peito_press.json |
| seed-ex-055 | Supino Reto com Halteres Pegada Neutra | peito_press.json |
| seed-ex-056 | Supino com Halteres Pressionados | peito_press.json |
| seed-ex-057 | Supino Reto no Cabo | peito_press.json |
| seed-ex-058 | Supino Declinado no Cabo | peito_press.json |
| seed-ex-059 | Flexao na Parede | peito_press.json |
| seed-ex-060 | Flexao de Joelhos | peito_press.json |
| seed-ex-061 | Flexao Aberta | peito_press.json |
| seed-ex-062 | Supino Guilhotina | peito_press.json |
| seed-ex-063 | Mergulho Assistido na Maquina | peito_press.json |
| seed-ex-064 | Press de Peito no Cabo Unilateral | peito_press.json |
| seed-ex-065 | Press Peitoral Unilateral na Maquina | peito_press.json |
| seed-ex-066 | Crucifixo Declinado com Halteres | peito_fly.json |
| seed-ex-067 | Crossover Unilateral no Cabo | peito_fly.json |
| seed-ex-068 | Voador Unilateral na Maquina | peito_fly.json |
| seed-ex-069 | Crucifixo no Chao com Halteres | peito_fly.json |
| seed-ex-070 | Crucifixo Unilateral com Haltere | peito_fly.json |
| seed-ex-313 | Press de Peito Landmine | forca_landmine.json |
| seed-ex-322 | Flexao de Bracos TRX | forca_suspension_trainer.json |
| seed-ex-323 | Crucifixo TRX | forca_suspension_trainer.json |
| seed-ex-371 | Press de Peito com Elastico | forca_elastico_funcional.json |
| seed-ex-372 | Flexao de Braco com Elastico | forca_elastico_funcional.json |
| seed-ex-373 | Crucifixo com Elastico | forca_elastico_funcional.json |
| seed-ex-374 | Crossover com Elastico | forca_elastico_funcional.json |
| seed-ex-419 | Supino Reto Articulado | peito_press.json |
| seed-ex-420 | Supino Inclinado Articulado | peito_press.json |

### Posterior (8)

| Id | Nome | Seed |
| --- | --- | --- |
| seed-ex-118 | Cadeira Flexora | posterior_gluteos.json |
| seed-ex-131 | Kettlebell Swing | forca_kettlebell.json |
| seed-ex-132 | Kettlebell Snatch | forca_kettlebell.json |
| seed-ex-317 | Stiff Landmine | forca_landmine.json |
| seed-ex-330 | Flexao de Pernas TRX | forca_suspension_trainer.json |
| seed-ex-383 | Levantamento Terra com Elastico | forca_elastico_funcional.json |
| seed-ex-415 | Cadeira Flexora Unilateral | posterior_gluteos.json |
| seed-ex-416 | Mesa Flexora Unilateral | posterior_gluteos.json |

### Quadriceps (17)

| Id | Nome | Seed |
| --- | --- | --- |
| seed-ex-112 | Cadeira Extensora | quadriceps.json |
| seed-ex-113 | Hack Squat | quadriceps.json |
| seed-ex-114 | Agachamento Bulgaro | quadriceps.json |
| seed-ex-115 | Agachamento Goblet | quadriceps.json |
| seed-ex-116 | Step-Up no Banco | quadriceps.json |
| seed-ex-117 | Sissy Squat | quadriceps.json |
| seed-ex-315 | Agachamento Landmine | forca_landmine.json |
| seed-ex-316 | Afundo Reverso Landmine | forca_landmine.json |
| seed-ex-328 | Agachamento Unilateral TRX | forca_suspension_trainer.json |
| seed-ex-329 | Afundo Suspenso TRX | forca_suspension_trainer.json |
| seed-ex-342 | Belt Squat | forca_maquinas_especializadas.json |
| seed-ex-382 | Agachamento com Elastico | forca_elastico_funcional.json |
| seed-ex-384 | Sissy Squat com Elastico | forca_elastico_funcional.json |
| seed-ex-412 | Leg Press Horizontal | quadriceps.json |
| seed-ex-413 | Leg Press 45 Unilateral | quadriceps.json |
| seed-ex-414 | Cadeira Extensora Unilateral | quadriceps.json |
| seed-ex-423 | Agachamento Bulgaro no Smith | quadriceps.json |

### Reabilitacao (65)

| Id | Nome | Seed |
| --- | --- | --- |
| seed-ex-258 | Rotacao Externa Deitado de Lado com Halter | reabilitacao_ombro_cotovelo.json |
| seed-ex-259 | Rotacao Externa com Elastico a 0 graus | reabilitacao_ombro_cotovelo.json |
| seed-ex-260 | Rotacao Interna com Elastico a 0 graus | reabilitacao_ombro_cotovelo.json |
| seed-ex-261 | Rotacao Externa com Elastico a 90 graus | reabilitacao_ombro_cotovelo.json |
| seed-ex-262 | Rotacao Interna com Elastico a 90 graus | reabilitacao_ombro_cotovelo.json |
| seed-ex-263 | Rotacao Externa no Cabo a 0 graus | reabilitacao_ombro_cotovelo.json |
| seed-ex-264 | Rotacao Interna no Cabo a 0 graus | reabilitacao_ombro_cotovelo.json |
| seed-ex-265 | Rotacao Externa Prona a 90 graus com Halter | reabilitacao_ombro_cotovelo.json |
| seed-ex-266 | Rotacao Externa Isometrica na Parede | reabilitacao_ombro_cotovelo.json |
| seed-ex-267 | Elevacao Full Can (Lata Cheia) | reabilitacao_ombro_cotovelo.json |
| seed-ex-268 | Elevacao Empty Can (Lata Vazia) | reabilitacao_ombro_cotovelo.json |
| seed-ex-269 | Elevacao Prona em Y (Y Raise) | reabilitacao_ombro_cotovelo.json |
| seed-ex-270 | Elevacao Prona em T (T Raise) | reabilitacao_ombro_cotovelo.json |
| seed-ex-271 | Elevacao Prona em W (W Raise) | reabilitacao_ombro_cotovelo.json |
| seed-ex-272 | Elevacao Prona em I (I Raise) | reabilitacao_ombro_cotovelo.json |
| seed-ex-273 | Prancha em I Prona Isometrica (I Hold) | reabilitacao_ombro_cotovelo.json |
| seed-ex-274 | Retracao Escapular (Scapular Setting) | reabilitacao_ombro_cotovelo.json |
| seed-ex-275 | Sustentacao Escapular na Parede (Wall Hold) | reabilitacao_ombro_cotovelo.json |
| seed-ex-276 | Deslizamento do Serratil na Parede (Wall Slide) | reabilitacao_ombro_cotovelo.json |
| seed-ex-277 | Flexao Escapular (Scapular Push-Up) | reabilitacao_ombro_cotovelo.json |
| seed-ex-278 | Anjo na Parede (Wall Angel) | reabilitacao_ombro_cotovelo.json |
| seed-ex-279 | Pendulo de Codman | reabilitacao_ombro_cotovelo.json |
| seed-ex-280 | Alongamento do Dorminhoco (Sleeper Stretch) | reabilitacao_ombro_cotovelo.json |
| seed-ex-281 | Extensao de Punho Excentrica (Cotovelo de Tenista) | reabilitacao_ombro_cotovelo.json |
| seed-ex-282 | Flexao de Punho Excentrica (Cotovelo de Golfista) | reabilitacao_ombro_cotovelo.json |
| seed-ex-283 | Tyler Twist na FlexBar | reabilitacao_ombro_cotovelo.json |
| seed-ex-284 | Rosca de Punho (Wrist Curl) de Reabilitacao | reabilitacao_ombro_cotovelo.json |
| seed-ex-285 | Extensao de Punho (Wrist Extension) de Reabilitacao | reabilitacao_ombro_cotovelo.json |
| seed-ex-286 | Pronacao e Supinacao do Antebraco | reabilitacao_ombro_cotovelo.json |
| seed-ex-287 | Caminhada Lateral com Mini Band | reabilitacao_quadril_joelho.json |
| seed-ex-288 | Caminhada do Monstro com Mini Band | reabilitacao_quadril_joelho.json |
| seed-ex-289 | Abducao de Quadril Deitado de Lado | reabilitacao_quadril_joelho.json |
| seed-ex-290 | Concha com Mini Band (Clamshell de Forca) | reabilitacao_quadril_joelho.json |
| seed-ex-291 | Hidrante com Mini Band (Fire Hydrant de Forca) | reabilitacao_quadril_joelho.json |
| seed-ex-292 | Abducao de Quadril em Pe com Faixa | reabilitacao_quadril_joelho.json |
| seed-ex-293 | Prancha Lateral com Abducao de Quadril | reabilitacao_quadril_joelho.json |
| seed-ex-294 | Ponte de Gluteo de Ativacao | reabilitacao_quadril_joelho.json |
| seed-ex-295 | Ponte de Gluteo Unilateral | reabilitacao_quadril_joelho.json |
| seed-ex-296 | Ponte de Gluteo com Mini Band (Abducao) | reabilitacao_quadril_joelho.json |
| seed-ex-297 | Coice de Gluteo Quadrupede (Donkey Kick) | reabilitacao_quadril_joelho.json |
| seed-ex-298 | Copenhagen para Adutores (Repeticoes) | reabilitacao_quadril_joelho.json |
| seed-ex-299 | Prancha de Copenhague (Sustentacao) | reabilitacao_quadril_joelho.json |
| seed-ex-300 | Adducao de Quadril Deitado de Lado | reabilitacao_quadril_joelho.json |
| seed-ex-301 | Adducao de Quadril em Pe com Faixa | reabilitacao_quadril_joelho.json |
| seed-ex-302 | Elevacao de Perna Estendida (SLR) | reabilitacao_quadril_joelho.json |
| seed-ex-303 | Extensao Terminal de Joelho com Faixa (TKE) | reabilitacao_quadril_joelho.json |
| seed-ex-304 | Isometria de Quadriceps (Quad Set) | reabilitacao_quadril_joelho.json |
| seed-ex-305 | Extensao de Joelho em Arco Curto (Short-Arc Quad) | reabilitacao_quadril_joelho.json |
| seed-ex-306 | Agachamento na Parede Isometrico (Wall Sit) | reabilitacao_quadril_joelho.json |
| seed-ex-307 | Agachamento Espanhol Isometrico (Spanish Squat) | reabilitacao_quadril_joelho.json |
| seed-ex-308 | Descida do Degrau (Step-Down) | reabilitacao_quadril_joelho.json |
| seed-ex-309 | Equilibrio Unipodal (Single-Leg Balance) | reabilitacao_quadril_joelho.json |
| seed-ex-310 | Pe Curto (Short Foot / Arco Plantar) | reabilitacao_quadril_joelho.json |
| seed-ex-311 | Elevacao do Tibial Anterior (Tibialis Raise) | reabilitacao_quadril_joelho.json |
| seed-ex-312 | Elevacao do Tibial com Faixa (Banded Tibialis Raise) | reabilitacao_quadril_joelho.json |
| seed-ex-401 | Curl-Up de McGill | reabilitacao_lombar_core.json |
| seed-ex-402 | Bird Dog | reabilitacao_lombar_core.json |
| seed-ex-403 | Inclinacao Pelvica Posterior (Pelvic Tilt) | reabilitacao_lombar_core.json |
| seed-ex-404 | Bracing Abdominal (Contracao em Cinta) | reabilitacao_lombar_core.json |
| seed-ex-405 | Ativacao do Transverso (Drawing-In) | reabilitacao_lombar_core.json |
| seed-ex-406 | Superman no Solo | reabilitacao_lombar_core.json |
| seed-ex-407 | Superman Isometrico (Sustentacao) | reabilitacao_lombar_core.json |
| seed-ex-408 | Balanco Quadrupede (Rock Back) | reabilitacao_lombar_core.json |
| seed-ex-409 | Dobradica de Quadril com Bastao (Hip Hinge) | reabilitacao_lombar_core.json |
| seed-ex-410 | Rotacao Lombar Deitado (Knee Rolls) | reabilitacao_lombar_core.json |

### Trapezio (1)

| Id | Nome | Seed |
| --- | --- | --- |
| seed-ex-136 | Farmer's Carry | forca_kettlebell.json |

### Triceps (10)

| Id | Nome | Seed |
| --- | --- | --- |
| seed-ex-106 | Triceps Pushdown na Corda | triceps_push_down.json |
| seed-ex-107 | Triceps Pushdown Pegada Invertida | triceps_push_down.json |
| seed-ex-108 | Mergulho nas Paralelas | triceps_push_down.json |
| seed-ex-109 | JM Press | triceps_push_down.json |
| seed-ex-110 | Tate Press | triceps_overhead.json |
| seed-ex-111 | Extensao de Triceps Peso Corporal | triceps_overhead.json |
| seed-ex-327 | Extensao de Triceps TRX | forca_suspension_trainer.json |
| seed-ex-380 | Triceps Pushdown com Elastico | forca_elastico_funcional.json |
| seed-ex-381 | Extensao de Triceps Sobre a Cabeca com Elastico | forca_elastico_funcional.json |
| seed-ex-411 | Triceps Testa na Polia | triceps_overhead.json |

## Ponteiros mortos (0)

Nenhum.

## Exercícios com GIF mas sem thumb (0)

Nenhum.

## GIFs do pacote sem exercício apontando (0)

Nenhum.

## Seeds que reaproveitam linha das migrations pelo nome (1)

O id do seed não existe nas migrations, mas o nome normalizado já existe sob outro id: o
loader reaproveita essa linha, e o exercício aparece no app com a mídia dela.

| Id do seed | Nome | Linha reaproveitada | Com mídia |
| --- | --- | --- | --- |
| seed-ex-045 | Flexao de Braco | seed-ex-007 | sim |

## Exercícios só das migrations, sem seed (15)

Existem no banco do app (catálogo embutido), mas nenhum seed os cobre; ficam fora dos totais
por grupo. 15 de 15 têm mídia no pacote.

- `gif-ex-022`
- `gif-ex-023`
- `gif-ex-024`
- `gif-ex-025`
- `gif-ex-030`
- `gif-ex-031`
- `gif-ex-054`
- `gif-ex-165`
- `gif-ex-166`
- `gif-ex-167`
- `gif-ex-168`
- `gif-ex-169`
- `gif-ex-170`
- `gif-ex-171`
- `seed-ex-020`
