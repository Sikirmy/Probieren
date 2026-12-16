# Krawall Open – ein Container für alles: Relay-Server (WebSocket unter /ws),
# Display unter / und Handy-Controller unter /play.
#
#   docker build -t krawall-open .
#   docker run -p 8787:8787 krawall-open
#
# Online mit echtem HTTPS: docker-compose.yml (Spiel + Caddy), siehe README.

FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY display/package.json display/
COPY controller/package.json controller/
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8787
COPY --from=build /app/package.json /app/package-lock.json ./
COPY --from=build /app/shared/package.json shared/
COPY --from=build /app/server/package.json server/
COPY --from=build /app/display/package.json display/
COPY --from=build /app/controller/package.json controller/
# Zur Laufzeit braucht der gebündelte Server nur das Paket "ws".
RUN npm ci --omit=dev --workspace @krawall/server && npm cache clean --force
COPY --from=build /app/server/dist server/dist
COPY --from=build /app/display/dist display/dist
COPY --from=build /app/controller/dist controller/dist
EXPOSE 8787
USER node
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO /dev/null "http://127.0.0.1:${PORT}/health" || exit 1
CMD ["node", "server/dist/index.js"]
