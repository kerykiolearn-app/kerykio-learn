# Multi-stage Dockerfile for Kerykio Learn (Render / Cloud Run / Production)
FROM node:20-alpine AS builder

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build

FROM node:20-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production \
    PORT=10000 \
    HOST=0.0.0.0 \
    KERYKIO_DATA_DIR=/var/data/kerykio \
    KERYKIO_PRESENTATION_MODE_ENABLED=false

COPY --from=builder /app ./
RUN mkdir -p /var/data/kerykio && chown -R node:node /app /var/data/kerykio

USER node
VOLUME ["/var/data/kerykio"]
EXPOSE 10000

CMD ["npm", "run", "preview"]
