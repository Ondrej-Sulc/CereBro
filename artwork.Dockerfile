FROM node:24-slim AS build
WORKDIR /app
COPY web/src/lib/game-artwork/ ./
RUN npx --yes esbuild@0.25.12 server-main.ts --bundle --platform=node --target=node24 --outfile=server.cjs

FROM node:24-slim
WORKDIR /app
COPY --from=build /app/server.cjs ./
COPY --from=build /app/generated/discovery-v1.json ./
ENV GAME_ARTWORK_SEARCH_INDEX=/app/discovery-v1.json
ENV PORT=8080
USER node
CMD ["node", "server.cjs"]
