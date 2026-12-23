# One recipe for every service: docker build --build-arg SERVICE=catalog
FROM node:26.15.1-alpine AS build
WORKDIR /repo
RUN npm install --global pnpm@12.30.1
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
RUN pnpm fetch
COPY . .
ARG SERVICE
RUN pnpm install --offline --frozen-lockfile \
  && pnpm exec tsc -b "services/$SERVICE" \
  && pnpm --filter "@app/$SERVICE" --config.inject-workspace-packages=true deploy --prod /out

FROM node:26.15.1-alpine
# System fixes released since the base image was published.
RUN apk upgrade --no-cache
# The service only needs Node.js: fewer tools, fewer flaws to patch.
RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /opt/yarn*
WORKDIR /app
COPY --from=build /out ./
ENV NODE_ENV=production
USER node
EXPOSE 3000
ENTRYPOINT ["node"]
CMD ["dist/main.js"]
