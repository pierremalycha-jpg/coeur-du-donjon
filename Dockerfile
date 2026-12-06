# Image de production de Cœur du Donjon : un seul serveur Node qui fait
# tourner le jeu (Colyseus) et sert le client compilé, sur le port $PORT.
FROM node:22-slim AS build
WORKDIR /app
COPY server/package.json server/package-lock.json server/
COPY client/package.json client/package-lock.json client/
RUN npm ci --prefix server && npm ci --prefix client
COPY shared shared
COPY server server
COPY client client
RUN npm run build --prefix client

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production PORT=2567
COPY --from=build /app/shared shared
COPY --from=build /app/server server
COPY --from=build /app/client/dist client/dist
EXPOSE 2567
USER node
CMD ["npm", "start", "--prefix", "server"]
