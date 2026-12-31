# Imagem da API. Construa a partir da RAIZ do repositório, porque o lockfile é único:
#   docker build -f apps/api/Dockerfile -t academia-api .
# Início:    comando padrão da imagem.
# Migração:  node_modules/.bin/prisma migrate deploy --schema apps/api/prisma/schema.prisma
# A migração nunca roda no início: é um passo separado da publicação (docs/producao.md).

# Mesma base em todos os estágios: o engine do Prisma e o bcrypt são binários do sistema.
FROM node:24-bookworm-slim AS base
# O engine do Prisma detecta e usa o OpenSSL do sistema, que a imagem slim não traz.
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app

# O npm ci confere o lockfile contra o package.json de TODOS os workspaces, mesmo instalando só a API.
FROM base AS manifestos
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/mobile/package.json apps/mobile/
COPY apps/web/package.json apps/web/
COPY packages/contracts/package.json packages/contracts/

FROM manifestos AS compilacao
RUN npm ci --workspace=@academia/api
COPY packages/contracts packages/contracts
COPY apps/api apps/api
RUN node_modules/.bin/prisma generate --schema apps/api/prisma/schema.prisma \
  && npm --prefix apps/api run build

# Só dependências de produção. O CLI do Prisma vem junto (par opcional do @prisma/client) e é ele que
# aplica as migrações; se um dia deixar de vir, o generate abaixo falha e a imagem não é construída.
FROM manifestos AS dependencias
RUN npm ci --omit=dev --workspace=@academia/api
COPY apps/api/prisma apps/api/prisma
RUN node_modules/.bin/prisma generate --schema apps/api/prisma/schema.prisma \
  && mkdir -p apps/api/node_modules

FROM base AS final
ENV NODE_ENV=production
# Do usuário `node`: o CLI do Prisma pode precisar escrever em node_modules/@prisma/engines.
COPY --from=dependencias --chown=node:node /app/node_modules node_modules
COPY --from=dependencias /app/apps/api/node_modules apps/api/node_modules
COPY --from=compilacao /app/apps/api/dist apps/api/dist
COPY apps/api/package.json apps/api/
COPY apps/api/prisma apps/api/prisma
USER node
EXPOSE 3000
CMD ["node", "apps/api/dist/apps/api/src/main.js"]
