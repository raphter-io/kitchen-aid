FROM node:26.15.1-alpine AS build
WORKDIR /repo
RUN npm install --global pnpm@12.30.1
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
RUN pnpm fetch
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm install --offline --frozen-lockfile \
  && pnpm --filter @app/web build \
  && mv apps/web/.next/standalone /out \
  && mv apps/web/.next/static /out/apps/web/.next/static \
  && mv apps/web/public /out/apps/web/public

FROM node:26.15.1-alpine
# System fixes released since the base image was published.
RUN apk upgrade --no-cache
# The site only needs Node.js: fewer tools, fewer flaws to patch.
RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /opt/yarn*
WORKDIR /app
COPY --from=build /out ./
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
USER node
EXPOSE 3000
ENTRYPOINT ["node"]
CMD ["apps/web/server.js"]
