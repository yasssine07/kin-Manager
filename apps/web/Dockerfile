FROM node:22-alpine
WORKDIR /app
ARG NEXT_PUBLIC_API_URL=http://localhost:4000/api
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
COPY package.json package-lock.json ./
COPY apps ./apps
COPY packages ./packages
RUN npm ci --no-audit
RUN npm run build -w @kinemanager/web
RUN chown -R node:node /app
USER node
EXPOSE 3000
CMD ["npm","run","start","-w","@kinemanager/web"]
