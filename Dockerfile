# Релей-сервер для любого хостинга с Docker (Railway, Fly.io, Render, VPS):
#   docker build -t 1vs1-relay .
#   docker run -p 8787:8787 1vs1-relay
FROM node:20-alpine
WORKDIR /app
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev
COPY server/server.mjs ./
EXPOSE 8787
CMD ["node", "server.mjs"]
