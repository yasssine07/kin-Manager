FROM node:22-alpine
WORKDIR /app
RUN apk add --no-cache openssl libc6-compat python3 make g++
COPY package.json package-lock.json ./
COPY apps ./apps
COPY packages ./packages
RUN npm ci --no-audit
RUN npx prisma generate --schema packages/database/prisma/schema.prisma
RUN npm run build -w @kinemanager/api
RUN mkdir -p /app/uploads && chown -R node:node /app
USER node
EXPOSE 4000
CMD ["node","apps/api/dist/main.js"]
