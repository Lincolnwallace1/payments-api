# ---------- deps: instala dependencias (com scripts de build permitidos apenas para argon2/esbuild) ----------
FROM node:26.14.0-slim AS deps
WORKDIR /app
RUN npm install -g pnpm@12.25.1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
RUN pnpm install --frozen-lockfile

# ---------- build: compila TypeScript e resolve aliases ----------
FROM deps AS build
COPY tsconfig.json ./
COPY src ./src
RUN pnpm build && pnpm prune --prod

# ---------- runtime: imagem final enxuta, usuario sem privilegios ----------
FROM node:26.14.0-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node package.json entrypoint.sh ./
USER node
EXPOSE 3333
ENTRYPOINT ["./entrypoint.sh"]
CMD ["api"]
