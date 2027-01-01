# Produção

Guia neutro de provedor: um contêiner para a API, um Postgres gerenciado, arquivos estáticos para o painel e o EAS Build para o app. O provedor e os domínios ainda não foram escolhidos; onde aparece `<...>`, o dono preenche.

## Antes de publicar

Estes pontos impedem ou limitam o uso real e **não** estão resolvidos:

- **Backup grande exige API e app atualizados:** a API aceita até 5 MB de JSON em `POST /api/v1/sync` e 100 KB nas demais rotas (413 acima disso), e o app envia o backup em lotes de até 200 KB ou 200 alterações. Uma versão antiga do app ainda manda tudo num pedido só, e a gravação de cada pedido tem 5 segundos para terminar: um histórico muito grande pode falhar por tempo mesmo cabendo nos 5 MB. Medido num Postgres real: cada alteração custa cerca de uma ida ao banco, e uma ficha arquivada custa duas. Com lotes de 500, a gravação estourava os 5 segundos quando a ida e volta entre a API e o banco chegava a 9 ms; por isso o lote é de 200, que não foi medido com latência alta. Mantenha o banco na mesma região da API. Um pedido único de 5 MB (13 mil alterações) estoura o tempo mesmo com o banco ao lado.
- **Provedor de IA:** a integração existe, mas nunca foi testada contra um provedor real. Sem as variáveis `IA_TREINO_*`, a geração e a avaliação de treino respondem 503 `IA_INDISPONIVEL`. Antes de ligar, ver [IA de treinos](#ia-de-treinos).
- **Arquivos dentro do banco:** fotos, anexos do chat, CIP e mídias ficam em colunas `Bytes` do Postgres. O banco e os backups crescem com eles, e cada transferência passa pela memória da API.
- **Limites por processo:** o limite de pedidos e o semáforo de transferências ficam em memória. Com N instâncias, o limite efetivo é N vezes maior, e reiniciar zera a contagem. Comece com uma instância; para mais, use um armazenamento compartilhado.
- **Erros só no log:** não há captura remota de erros da API, do painel nem do app.
- **`/docs` público:** a documentação da API fica aberta. Se não for desejado, bloqueie o caminho no proxy.
- **Lojas e iOS:** faltam contas, credenciais, política de privacidade e fichas das lojas. O `app.json` não tem `ios.bundleIdentifier`.

## Variáveis de ambiente

Guarde os segredos no cofre do provedor, nunca no repositório nem na imagem.

### API (lidas ao iniciar o processo)

| Variável | Para que serve | Obrigatória |
|---|---|---|
| `DATABASE_URL` | Conexão com o Postgres (`postgresql://...`). Também usada pela migração. | Sim |
| `JWT_ACCESS_SECRET` | Assina os tokens de acesso. Mínimo de 32 caracteres; gere com `openssl rand -hex 32`. Trocar o valor invalida os tokens de acesso em uso. | Sim |
| `NODE_ENV` | `production` liga a conferência das obrigatórias. A imagem já define. | Já definida |
| `PORT` | Porta HTTP. Padrão: 3000. | Não |
| `CORS_ORIGINS` | Origens do painel, separadas por vírgula, sem barra final: `https://<dominio-do-painel>`. Sem ela não há CORS. `*` é recusado. | Só com o painel em outro domínio |
| `TRUST_PROXY` | Número de proxies à frente da API, ou lista de IPs/redes (`10.0.0.0/8`). Ver abaixo. | Sim, atrás de proxy |
| `JWT_ACCESS_EXPIRES_IN` | Validade do token de acesso. Padrão: `15m`. | Não |
| `JWT_REFRESH_EXPIRES_IN_DAYS` | Validade do token de renovação, em dias. Padrão: 30. | Não |
| `EMAIL_VERIFICATION_RESEND_API_KEY` | Chave do Resend. | Para enviar e-mail |
| `EMAIL_VERIFICATION_FROM` | Remetente, num domínio verificado no Resend. | Para enviar e-mail |
| `CONVITE_ACOMPANHAMENTO_URL` | Página que abre o convite: `https://<dominio-da-api>/api/v1/convites-acompanhamento/abrir`. HTTPS, sem consulta nem fragmento. | Para enviar convites |
| `CHAT_PUSH_ENABLED` | `true` liga o envio de notificações do chat. | Não |
| `CHAT_ANEXOS_SIMULTANEOS` | Transferências de arquivo simultâneas por processo. Padrão: 6. Ajuste à memória do contêiner. | Não |
| `CADASTRO_PROFISSIONAL_REVISORES` | IDs das contas que revisam cadastros, separados por vírgula. | Não |
| `PILOTO_PROFISSIONAL_EQUIPE` | IDs das contas que administram o piloto. | Não |
| `LANCAMENTO_PUBLICO_EM` | Instante do lançamento público, em ISO 8601 com fuso. Sem ela o piloto continua. | Não |
| `IA_TREINO_API_URL` | Endereço base do provedor de IA, em HTTPS; a API acrescenta `/chat/completions`. DeepSeek: `https://api.deepseek.com`. | Para a IA de treinos |
| `IA_TREINO_API_KEY` | Chave do provedor de IA. Segredo. | Para a IA de treinos |
| `IA_TREINO_MODELO` | Nome do modelo, como o provedor o publica. | Para a IA de treinos |
| `IA_TREINO_TEMPO_LIMITE_MS` | Prazo da chamada inteira, com a nova tentativa, de 1000 a 115000. Padrão: 110000. | Não |
| `IA_TREINO_MAXIMO_TOKENS` | Teto de tokens da resposta (`max_tokens`). Sem ela vale o padrão do provedor. Baixo demais corta a resposta, e o pedido falha. | Não |
| `IA_TREINO_ESFORCO_RACIOCINIO` | Enviada como `reasoning_effort`, para modelos que raciocinam antes de responder. Sem ela vale o padrão do provedor. | Não |

Sem as três variáveis de e-mail a API sobe normalmente, mas confirmação de e-mail e convites não são entregues. O código não lê `JWT_REFRESH_SECRET`: o token de renovação é aleatório e fica no banco como hash.

**`TRUST_PROXY`.** Sem ela, atrás de um proxy, todos os clientes parecem ter o mesmo IP e dividem o limite de login. Com um número maior que o real, o cliente consegue forjar o próprio IP. Conte os proxies que acrescentam `X-Forwarded-For` (balanceador = 1; CDN + balanceador = 2) e não deixe a API acessível por fora deles.

#### IA de treinos

Serve qualquer provedor que aceite "chat completions" no formato da OpenAI, com `response_format` em JSON. Trocar de provedor é trocar endereço, modelo e chave e reiniciar a API. Faltando uma das três, ou com valor inválido, a API sobe, a IA responde 503 e o log diz qual variável corrigir, sem mostrar o valor.

- **O que sai para o provedor:** catálogo de exercícios; fichas do vínculo; até 30 sessões (só o dia, sem a hora); até 5 avaliações, com objetivos, experiência, limitações, peso, altura, circunferências e testes; e o que o personal escreveu no pedido. São dados de saúde.
- **O que não sai:** o campo "observações" das avaliações, nome e e-mail do aluno, identificadores, fotos e anexos. Os textos livres vão como foram escritos e podem conter um nome. São eles:
  - nomes de ficha e de exercício (nas fichas, nas sessões e no catálogo), incluídos os exercícios próprios do personal, que no catálogo levam também grupo muscular e equipamento;
  - das avaliações: objetivos, experiência, limitações, nomes das circunferências e nome, resultado e unidade dos testes;
  - do pedido do personal: equipamentos e orientações (a avaliação só tem orientações), além das perguntas da IA já respondidas e das respostas.
- **Falha não consome crédito.** Só limite de uso e indisponibilidade são repetidos, uma vez.
- **Custo no provedor:** a nova tentativa pode ser cobrada em dobro, se a primeira chamada chegou a ser processada. Pergunta, resposta fora do formato e resposta cortada pelo prazo também podem ser cobradas, sem consumir crédito do personal. Defina um limite de gasto na conta do provedor antes de ligar.
- **Limite de pedidos:** 10 por minuto, por conta e em cada uma das duas rotas, contados por processo.
- **Pendente antes de ligar a chave: teto diário por conta.** Perguntas e falhas devolvem o crédito, mas a chamada é paga. Só com o limite por minuto, uma conta ainda pode fazer 14.400 pedidos por dia em cada rota. O teto exige migração e virá em outro PR.
- **Tamanho do pedido:** até 300 mil caracteres de dados e 300 exercícios próprios do personal. O pedido diz à IA quantos exercícios próprios ficaram de fora. Passando do teto de caracteres, saem as sessões mais antigas; se ainda não couber, a resposta é 422 `IA_PEDIDO_GRANDE_DEMAIS`, sem envio nem crédito.
- **DeepSeek:** os modelos raciocinam por padrão, o que demora e gasta mais. Se as respostas estourarem o prazo, use `IA_TREINO_ESFORCO_RACIOCINIO=none` ou `low`.
- **Testes:** com `NODE_ENV=test` ou dentro do jest (seja qual for o `NODE_ENV` do shell) estas variáveis são ignoradas, para a suíte nunca chamar o provedor. Se alguma `IA_TREINO_*` estiver preenchida nessa situação, a API registra um aviso no log ao subir, sem mostrar valores.

### Painel (gravada na build)

| Variável | Para que serve | Obrigatória |
|---|---|---|
| `VITE_API_URL` | `https://<dominio-da-api>/api/v1`, ou `/api/v1` quando o mesmo domínio serve o painel e a API. | Recomendada |

Sem valor, a build avisa e usa `/api/v1` no próprio domínio. Com `localhost`, HTTP ou final diferente de `/api/v1`, a build falha.

### App (gravada na build)

| Variável | Para que serve | Obrigatória |
|---|---|---|
| `EXPO_PUBLIC_API_URL` | `https://<dominio-da-api>/api/v1`. | Sim, no perfil `production` |

Fica em `apps/mobile/eas.json`, por perfil. Troque o marcador `PREENCHER-DOMINIO-DA-API.invalid` em `production`. No perfil `production` a build falha enquanto o marcador, `localhost` ou HTTP estiver lá. O perfil `preview` não define a URL: vale a variável cadastrada no EAS para esse perfil, se houver, ou o padrão local; acrescente `env.EXPO_PUBLIC_API_URL` nele quando houver um ambiente de testes publicado. A conferência vale para builds do EAS: uma build de release feita na própria máquina não passa por ela.

`VITE_*` e `EXPO_PUBLIC_*` ficam visíveis no pacote publicado: nunca ponha segredo nelas.

## Ordem de publicação

1. Backup do banco
2. Migração
3. API
4. Painel
5. App

A API nova precisa atender os apps já instalados, porque a atualização da loja demora a chegar a todos.

### 1. Backup do banco

Crie um snapshot no provedor ou use `pg_dump`, de versão igual ou maior que a do servidor:

```bash
pg_dump --format=custom --no-owner --file=antes-da-migracao.dump "<url-do-banco>"
pg_restore --list antes-da-migracao.dump
```

Se a `DATABASE_URL` tiver parâmetros do Prisma (`?schema=...`, `connection_limit`), retire-os: o `pg_dump` não os aceita. O `--list` só mostra que o arquivo é legível; ensaie a restauração num banco vazio antes da primeira publicação:

```bash
pg_restore --no-owner --dbname="<url-de-um-banco-vazio>" antes-da-migracao.dump
```

O arquivo contém fotos, conversas e documentos de identificação. Guarde-o cifrado e com acesso restrito.

### 2. Migração

Construa a imagem na raiz do repositório e rode a migração com ela, uma vez por publicação:

```bash
docker build -f apps/api/Dockerfile -t academia-api .
docker run --rm -e DATABASE_URL academia-api \
  node_modules/.bin/prisma migrate deploy --schema apps/api/prisma/schema.prisma
```

A API nunca migra ao iniciar. Use a conexão direta do banco, não a de um pooler em modo transação. Se falhar, não publique a API: corrija a causa ou restaure o backup. Não há migração de volta.

### 3. API

O início é o comando padrão da imagem, que roda como usuário sem privilégios:

```bash
docker run -p 3000:3000 --env-file <arquivo-fora-do-repositorio> academia-api
```

- **HTTPS:** termina no proxy; o contêiner fala HTTP.
- **Sonda de vida:** `GET /api/v1/saude`. Não consulta o banco.
- **Sonda de prontidão:** `GET /api/v1/saude/pronta`. Responde 503 se o banco não atender em 3 segundos.
- **Encerramento:** com `SIGTERM` a API termina os pedidos em curso e fecha o banco. Dê ao menos 30 segundos.
- **Tamanho do corpo no proxy:** permita pelo menos 25 MB, porque os anexos do chat chegam a 20 MB. O limite do JSON é da própria API: 5 MB no sync e 100 KB no resto.

Só na primeira publicação:

1. Importe o catálogo global de exercícios a partir de um checkout com `npm ci` e o cliente Prisma gerado. O script cria o que falta e atualiza o que mudou de versão, sem tocar nos exercícios dos usuários. Repita-o a cada versão com exercícios novos ou renomeados. Se houver gente com um app antigo, publique o app primeiro: o antigo renomeia o exercício do usuário que tiver o nome de um novo. Ver `docs/exercises/catalog-maintenance.md`, seção 14:
   ```bash
   DATABASE_URL="<url-do-banco>" node scripts/importar-catalogo-global.mjs
   ```
2. Crie a conta do primeiro administrador pelo app e promova-a no banco:
   ```sql
   UPDATE users SET papel = 'administrador' WHERE email = '<email-da-conta>';
   ```

### 4. Painel

```bash
npm ci
VITE_API_URL="https://<dominio-da-api>/api/v1" npm --prefix apps/web run build
```

Publique o conteúdo de `apps/web/dist`:

- **Fallback de rota:** caminho sem arquivo correspondente devolve `/index.html` com status 200, exceto em `/assets/` e `/api/`. O painel hoje não usa rotas na URL; a regra evita 404 ao recarregar se passar a usar.
- **`/assets/*`:** `Cache-Control: public, max-age=31536000, immutable`. O nome muda a cada conteúdo.
- **`/index.html` e fallback:** `Cache-Control: no-cache`, para a versão nova aparecer logo.
- **Segurança:** `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` e `Referrer-Policy: no-referrer`.

Com o painel em outro domínio, inclua a origem dele em `CORS_ORIGINS`. No mesmo domínio, encaminhe `/api/` para a API.

### 5. App

Com a URL preenchida em `eas.json`, siga [EAS Build](eas-build.md):

```bash
cd apps/mobile
eas build --profile production --platform android
```

## Verificação depois de publicar

```bash
curl -fsS https://<dominio-da-api>/api/v1/saude
curl -fsS https://<dominio-da-api>/api/v1/saude/pronta
curl -si -H "Origin: https://<dominio-do-painel>" https://<dominio-da-api>/api/v1/saude | grep -i access-control-allow-origin
```

1. As duas primeiras respondem `{"status":"ok"}`. A terceira mostra a origem do painel, se ele estiver em outro domínio.
2. Entre no painel e abra uma lista.
3. Erre a senha seis vezes em um minuto: a sexta responde 429. De outra rede, o login continua funcionando; se também responder 429, `TRUST_PROXY` está errado.
4. No app instalado, entre e faça um backup.
5. Confirme um e-mail e envie um convite de teste.

**Para voltar atrás:** republique a imagem anterior se ela for compatível com o banco já migrado. Se não for, restaurar o backup perde o que foi gravado depois dele.
