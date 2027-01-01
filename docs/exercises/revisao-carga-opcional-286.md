# Revisão de carga opcional (#286)

Revisados os 122 exercícios `reps_only` e os 41 `hold` do catálogo.
**Aceitam carga:** 27 (26 `reps_only` e 1 `hold`). **Sem mudança:** 136.

Critério conservador: na dúvida, não muda. Os casos marcados com "dúvida" aguardam decisão do dono.
O `tracking_type` dos seeds não muda; a lista que o app usa está em
`apps/mobile/src/domain/exercises/cargaOpcional.ts` (incluir um exercício é acrescentar o número lá).

## Aceitam carga externa (opcional)

| ID | Exercício | Tipo | Justificativa |
|---|---|---|---|
| seed-ex-164 | Slam de Bola | reps_only | a medicine/slam ball tem peso próprio, e é ele que progride |
| seed-ex-256 | Halo com Kettlebell | reps_only | feito com kettlebell; o peso do sino é a carga |
| seed-ex-257 | Arm Bar com Kettlebell | hold | sustentação com kettlebell; o peso do sino é a carga (único hold com carga evidente) |
| seed-ex-258 | Rotacao Externa Deitado de Lado com Halter | reps_only | halter |
| seed-ex-259 | Rotacao Externa com Elastico a 0 graus | reps_only | força com faixa elástica (reabilitação do manguito) |
| seed-ex-260 | Rotacao Interna com Elastico a 0 graus | reps_only | força com faixa elástica (reabilitação do manguito) |
| seed-ex-261 | Rotacao Externa com Elastico a 90 graus | reps_only | força com faixa elástica (reabilitação do manguito) |
| seed-ex-262 | Rotacao Interna com Elastico a 90 graus | reps_only | força com faixa elástica (reabilitação do manguito) |
| seed-ex-263 | Rotacao Externa no Cabo a 0 graus | reps_only | cabo/polia com pilha de pesos |
| seed-ex-264 | Rotacao Interna no Cabo a 0 graus | reps_only | cabo/polia com pilha de pesos |
| seed-ex-265 | Rotacao Externa Prona a 90 graus com Halter | reps_only | halter |
| seed-ex-267 | Elevacao Full Can (Lata Cheia) | reps_only | halter |
| seed-ex-268 | Elevacao Empty Can (Lata Vazia) | reps_only | halter |
| seed-ex-281 | Extensao de Punho Excentrica (Cotovelo de Tenista) | reps_only | halter (excêntrico de punho) |
| seed-ex-282 | Flexao de Punho Excentrica (Cotovelo de Golfista) | reps_only | halter (excêntrico de punho) |
| seed-ex-284 | Rosca de Punho (Wrist Curl) de Reabilitacao | reps_only | halter |
| seed-ex-285 | Extensao de Punho (Wrist Extension) de Reabilitacao | reps_only | halter |
| seed-ex-286 | Pronacao e Supinacao do Antebraco | reps_only | halter (ou martelo) na pronação/supinação |
| seed-ex-287 | Caminhada Lateral com Mini Band | reps_only | força com mini band |
| seed-ex-288 | Caminhada do Monstro com Mini Band | reps_only | força com mini band |
| seed-ex-290 | Concha com Mini Band (Clamshell de Forca) | reps_only | força com mini band |
| seed-ex-291 | Hidrante com Mini Band (Fire Hydrant de Forca) | reps_only | força com mini band |
| seed-ex-292 | Abducao de Quadril em Pe com Faixa | reps_only | faixa elástica ou cabo |
| seed-ex-296 | Ponte de Gluteo com Mini Band (Abducao) | reps_only | força com mini band |
| seed-ex-301 | Adducao de Quadril em Pe com Faixa | reps_only | faixa elástica ou cabo |
| seed-ex-303 | Extensao Terminal de Joelho com Faixa (TKE) | reps_only | força com faixa elástica (TKE) |
| seed-ex-312 | Elevacao do Tibial com Faixa (Banded Tibialis Raise) | reps_only | força com faixa elástica |

## Sem mudança

| ID | Exercício | Tipo | Justificativa |
|---|---|---|---|
| seed-ex-154 | Burpee | reps_only | condicionamento com o peso do corpo |
| seed-ex-155 | Polichinelo | reps_only | condicionamento com o peso do corpo |
| seed-ex-156 | Elevacao de Joelhos | reps_only | condicionamento com o peso do corpo |
| seed-ex-158 | Agachamento com Salto | reps_only | condicionamento com o peso do corpo |
| seed-ex-159 | Salto na Caixa | reps_only | apoio ou acessório sem peso (Caixa pliometrica) |
| seed-ex-160 | Salto Horizontal | reps_only | condicionamento com o peso do corpo |
| seed-ex-161 | Tuck Jump | reps_only | condicionamento com o peso do corpo |
| seed-ex-162 | Skater | reps_only | condicionamento com o peso do corpo |
| seed-ex-163 | Afundo com Salto | reps_only | condicionamento com o peso do corpo |
| seed-ex-165 | Plank-to-Push-Up | reps_only | condicionamento com o peso do corpo |
| seed-ex-166 | Bear Crawl | reps_only | condicionamento com o peso do corpo |
| seed-ex-172 | Alongamento Lateral do Pescoco | hold | alongamento; não há carga a progredir |
| seed-ex-173 | Alongamento Posterior do Pescoco | hold | alongamento; não há carga a progredir |
| seed-ex-174 | Alongamento do Ombro Cruzado | hold | alongamento; não há carga a progredir |
| seed-ex-175 | Alongamento de Dorsais Acima da Cabeca | hold | alongamento; não há carga a progredir |
| seed-ex-176 | Postura da Crianca | hold | alongamento; não há carga a progredir |
| seed-ex-177 | Alongamento de Triceps Acima da Cabeca | hold | alongamento; não há carga a progredir |
| seed-ex-178 | Alongamento de Peito na Porta | hold | alongamento; não há carga a progredir |
| seed-ex-179 | Alongamento de Biceps na Parede | hold | alongamento; não há carga a progredir |
| seed-ex-180 | Alongamento de Flexores do Punho | hold | alongamento; não há carga a progredir |
| seed-ex-181 | Alongamento de Extensores do Punho | hold | alongamento; não há carga a progredir |
| seed-ex-182 | Torcao Espinhal Sentado | hold | alongamento; não há carga a progredir |
| seed-ex-183 | Alongamento de Flexores do Quadril Ajoelhado | hold | alongamento; não há carga a progredir |
| seed-ex-184 | Alongamento de Quadriceps em Pe | hold | alongamento; não há carga a progredir |
| seed-ex-185 | Alongamento de Gluteos Figura Quatro | hold | alongamento; não há carga a progredir |
| seed-ex-186 | Alongamento Joelho ao Peito | hold | alongamento; não há carga a progredir |
| seed-ex-187 | Alongamento de Isquiotibiais Sentado | hold | alongamento; não há carga a progredir |
| seed-ex-188 | Alongamento de Isquiotibiais Deitado com Faixa | hold | alongamento; não há carga a progredir |
| seed-ex-189 | Alongamento Borboleta | hold | alongamento; não há carga a progredir |
| seed-ex-190 | Alongamento do Sapo | hold | alongamento; não há carga a progredir |
| seed-ex-191 | Alongamento Lateral de Adutores em Pe | hold | alongamento; não há carga a progredir |
| seed-ex-192 | Alongamento da Banda Iliotibial em Pe | hold | alongamento; não há carga a progredir |
| seed-ex-193 | Alongamento de Gastrocnemio na Parede | hold | alongamento; não há carga a progredir |
| seed-ex-194 | Alongamento de Soleo Joelho Flexionado | hold | alongamento; não há carga a progredir |
| seed-ex-195 | Alongamento de Canela em Pe | hold | alongamento; não há carga a progredir |
| seed-ex-196 | Balanco de Perna Frontal | reps_only | peso corporal |
| seed-ex-197 | Balanco de Perna Lateral | reps_only | peso corporal |
| seed-ex-198 | Afundo Caminhando | reps_only | peso corporal |
| seed-ex-199 | Afundo com Rotacao | reps_only | peso corporal |
| seed-ex-200 | Inchworm (Caminhada das Maos) | reps_only | peso corporal |
| seed-ex-201 | World's Greatest Stretch | reps_only | peso corporal |
| seed-ex-202 | Afundo Spiderman | reps_only | peso corporal |
| seed-ex-203 | Circulo de Quadril (Abre-Portao) | reps_only | peso corporal |
| seed-ex-204 | Circulos de Braco | reps_only | peso corporal |
| seed-ex-205 | Balanco de Bracos (Abraco) | reps_only | peso corporal |
| seed-ex-206 | Passagem de Ombro com Faixa | reps_only | faixa usada para mobilidade ou assistência, sem progressão de carga |
| seed-ex-207 | Rotacao de Tronco em Pe | reps_only | peso corporal |
| seed-ex-208 | Rotacao Toracica em Pe | reps_only | peso corporal |
| seed-ex-209 | Soldadinho (Chute Perna Estendida) | reps_only | peso corporal |
| seed-ex-210 | Chute no Gluteo (Butt Kick) | reps_only | peso corporal |
| seed-ex-211 | Joelho Alto (Drill) | reps_only | peso corporal |
| seed-ex-212 | A-Skip | reps_only | peso corporal |
| seed-ex-213 | Abraco de Joelho Caminhando | reps_only | peso corporal |
| seed-ex-214 | Puxada de Calcanhar Caminhando | reps_only | peso corporal |
| seed-ex-215 | Gato-Camelo Dinamico | reps_only | peso corporal |
| seed-ex-216 | Saltito de Tornozelo (Pogo) | reps_only | peso corporal |
| seed-ex-217 | Deslocamento Lateral | reps_only | peso corporal |
| seed-ex-218 | Afundo Lateral Dinamico | reps_only | peso corporal |
| seed-ex-219 | CARs de Quadril (Rotacoes Articulares Controladas) | reps_only | mobilidade/aquecimento com o peso do corpo |
| seed-ex-220 | Hidrante (Abducao de Quadril Ajoelhado) | reps_only | mobilidade/aquecimento com o peso do corpo |
| seed-ex-221 | Concha (Clam) | reps_only | mobilidade/aquecimento com o peso do corpo |
| seed-ex-222 | Troca 90/90 de Quadril | reps_only | mobilidade/aquecimento com o peso do corpo |
| seed-ex-223 | Elevacao no 90/90 (Lift-Off) | reps_only | mobilidade/aquecimento com o peso do corpo |
| seed-ex-224 | Avancada de Quadril Ativa (Hip Flexor Raise) | reps_only | mobilidade/aquecimento com o peso do corpo |
| seed-ex-225 | Aviao de Quadril (Hip Airplane) | reps_only | mobilidade/aquecimento com o peso do corpo |
| seed-ex-226 | Balanco de Quadril na Posicao do Sapo | reps_only | mobilidade/aquecimento com o peso do corpo |
| seed-ex-227 | Balanco de Adutores Ajoelhado | reps_only | mobilidade/aquecimento com o peso do corpo |
| seed-ex-228 | Agachamento Profundo de Mobilidade (Prying Squat) | hold | mobilidade/aquecimento com o peso do corpo |
| seed-ex-229 | Agachamento Cossaco de Mobilidade | reps_only | mobilidade/aquecimento com o peso do corpo |
| seed-ex-230 | Pombo Ativo (Active Pigeon) | reps_only | mobilidade/aquecimento com o peso do corpo |
| seed-ex-231 | Escorpiao (Scorpion) | reps_only | mobilidade/aquecimento com o peso do corpo |
| seed-ex-232 | Couch Stretch Ativo | hold | apoio ou acessório sem peso (Parede) |
| seed-ex-233 | Balanco de Tornozelo Joelho a Parede | reps_only | apoio ou acessório sem peso (Parede) |
| seed-ex-234 | CARs de Tornozelo | reps_only | mobilidade/aquecimento com o peso do corpo |
| seed-ex-235 | Balanco de Tornozelo Ajoelhado | reps_only | mobilidade/aquecimento com o peso do corpo |
| seed-ex-236 | Balanco de Perna Frontal com Faixa | reps_only | faixa usada para mobilidade ou assistência, sem progressão de carga |
| seed-ex-237 | Distracao de Quadril com Faixa | reps_only | faixa usada para mobilidade ou assistência, sem progressão de carga |
| seed-ex-238 | Gato-Camelo (Cat-Cow) | reps_only | mobilidade/aquecimento com o peso do corpo |
| seed-ex-239 | Gato-Camelo Segmentar | reps_only | mobilidade/aquecimento com o peso do corpo |
| seed-ex-240 | Esfinge para Cobra (Sphinx to Cobra) | reps_only | mobilidade/aquecimento com o peso do corpo |
| seed-ex-241 | Extensao Toracica no Rolo de Espuma | hold | apoio ou acessório sem peso (Rolo de Espuma) |
| seed-ex-242 | Open Book Deitado (Rotacao Toracica) | reps_only | mobilidade/aquecimento com o peso do corpo |
| seed-ex-243 | Rotacao Toracica Quadrupede (T-Spine Windmill) | reps_only | mobilidade/aquecimento com o peso do corpo |
| seed-ex-244 | Passar a Linha na Agulha (Thread the Needle) | reps_only | mobilidade/aquecimento com o peso do corpo |
| seed-ex-245 | Rotacao Toracica Sentado | reps_only | mobilidade/aquecimento com o peso do corpo |
| seed-ex-246 | CARs de Ombro (Rotacoes Articulares Controladas) | reps_only | mobilidade/aquecimento com o peso do corpo |
| seed-ex-247 | Rotacao de Ombros (Shoulder Rolls) | reps_only | mobilidade/aquecimento com o peso do corpo |
| seed-ex-248 | CARs de Escapula (Rotacoes Escapulares) | reps_only | mobilidade/aquecimento com o peso do corpo |
| seed-ex-249 | Flexoes Escapulares (Scapular Push-Up) | reps_only | mobilidade/aquecimento com o peso do corpo |
| seed-ex-250 | Deslizamento na Parede (Wall Slides) | reps_only | apoio ou acessório sem peso (Parede) |
| seed-ex-251 | Prone Y-T-W (Elevacoes Escapulares em Decubito Ventral) | reps_only | dúvida: aceita halter leve, mas aqui é mobilidade com peso corporal |
| seed-ex-252 | Passagem de Ombro com Bastao (Dislocate) | reps_only | apoio ou acessório sem peso (Bastao) |
| seed-ex-253 | Passagem de Ombro com Faixa (Mobilidade) | reps_only | faixa usada para mobilidade ou assistência, sem progressão de carga |
| seed-ex-254 | CARs de Pescoco (Mobilidade Cervical) | reps_only | mobilidade/aquecimento com o peso do corpo |
| seed-ex-255 | CARs de Punho (Circulos de Punho) | reps_only | mobilidade/aquecimento com o peso do corpo |
| seed-ex-266 | Rotacao Externa Isometrica na Parede | hold | apoio ou acessório sem peso (Parede) |
| seed-ex-269 | Elevacao Prona em Y (Y Raise) | reps_only | dúvida: costuma progredir com halter leve, mas o catálogo o define como peso corporal |
| seed-ex-270 | Elevacao Prona em T (T Raise) | reps_only | dúvida: costuma progredir com halter leve, mas o catálogo o define como peso corporal |
| seed-ex-271 | Elevacao Prona em W (W Raise) | reps_only | dúvida: costuma progredir com halter leve, mas o catálogo o define como peso corporal |
| seed-ex-272 | Elevacao Prona em I (I Raise) | reps_only | dúvida: costuma progredir com halter leve, mas o catálogo o define como peso corporal |
| seed-ex-273 | Prancha em I Prona Isometrica (I Hold) | hold | peso corporal |
| seed-ex-274 | Retracao Escapular (Scapular Setting) | reps_only | peso corporal |
| seed-ex-275 | Sustentacao Escapular na Parede (Wall Hold) | hold | apoio ou acessório sem peso (Parede) |
| seed-ex-276 | Deslizamento do Serratil na Parede (Wall Slide) | reps_only | apoio ou acessório sem peso (Parede) |
| seed-ex-277 | Flexao Escapular (Scapular Push-Up) | reps_only | peso corporal |
| seed-ex-278 | Anjo na Parede (Wall Angel) | reps_only | apoio ou acessório sem peso (Parede) |
| seed-ex-279 | Pendulo de Codman | reps_only | peso corporal |
| seed-ex-280 | Alongamento do Dorminhoco (Sleeper Stretch) | hold | peso corporal |
| seed-ex-283 | Tyler Twist na FlexBar | reps_only | dúvida: a resistência é a da FlexBar (por cor), não se mede em kg |
| seed-ex-289 | Abducao de Quadril Deitado de Lado | reps_only | dúvida: caneleira é possível, mas o catálogo o define como peso corporal |
| seed-ex-293 | Prancha Lateral com Abducao de Quadril | hold | peso corporal |
| seed-ex-294 | Ponte de Gluteo de Ativacao | reps_only | dúvida: anilha no quadril é possível, mas é exercício de ativação |
| seed-ex-295 | Ponte de Gluteo Unilateral | reps_only | dúvida: anilha no quadril é possível, mas o catálogo o define como peso corporal |
| seed-ex-297 | Coice de Gluteo Quadrupede (Donkey Kick) | reps_only | dúvida: caneleira é possível, mas o catálogo o define como peso corporal |
| seed-ex-298 | Copenhagen para Adutores (Repeticoes) | reps_only | peso corporal |
| seed-ex-299 | Prancha de Copenhague (Sustentacao) | hold | peso corporal |
| seed-ex-300 | Adducao de Quadril Deitado de Lado | reps_only | dúvida: caneleira é possível, mas o catálogo o define como peso corporal |
| seed-ex-302 | Elevacao de Perna Estendida (SLR) | reps_only | dúvida: progride com caneleira na prática clínica, mas o catálogo o define como peso corporal |
| seed-ex-304 | Isometria de Quadriceps (Quad Set) | hold | peso corporal |
| seed-ex-305 | Extensao de Joelho em Arco Curto (Short-Arc Quad) | reps_only | dúvida: progride com caneleira na prática clínica, mas o catálogo o define como peso corporal |
| seed-ex-306 | Agachamento na Parede Isometrico (Wall Sit) | hold | dúvida: anilha no colo é possível, mas o catálogo não indica carga |
| seed-ex-307 | Agachamento Espanhol Isometrico (Spanish Squat) | hold | dúvida: a faixa é ancoragem da posição, não a carga que progride |
| seed-ex-308 | Descida do Degrau (Step-Down) | reps_only | dúvida: halter é possível, mas o foco é o controle no degrau |
| seed-ex-309 | Equilibrio Unipodal (Single-Leg Balance) | hold | peso corporal |
| seed-ex-310 | Pe Curto (Short Foot / Arco Plantar) | reps_only | peso corporal |
| seed-ex-311 | Elevacao do Tibial Anterior (Tibialis Raise) | reps_only | peso corporal |
| seed-ex-401 | Curl-Up de McGill | reps_only | peso corporal |
| seed-ex-402 | Bird Dog | reps_only | peso corporal |
| seed-ex-403 | Inclinacao Pelvica Posterior (Pelvic Tilt) | reps_only | peso corporal |
| seed-ex-404 | Bracing Abdominal (Contracao em Cinta) | hold | peso corporal |
| seed-ex-405 | Ativacao do Transverso (Drawing-In) | hold | peso corporal |
| seed-ex-406 | Superman no Solo | reps_only | peso corporal |
| seed-ex-407 | Superman Isometrico (Sustentacao) | hold | peso corporal |
| seed-ex-408 | Balanco Quadrupede (Rock Back) | reps_only | peso corporal |
| seed-ex-409 | Dobradica de Quadril com Bastao (Hip Hinge) | reps_only | peso corporal |
| seed-ex-410 | Rotacao Lombar Deitado (Knee Rolls) | reps_only | peso corporal |
