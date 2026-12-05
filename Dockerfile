FROM node:20-alpine
WORKDIR /app
COPY package.json package-lock.json .env* ./
RUN npm ci --omit=dev
COPY src ./src
COPY public ./public
COPY scripts ./scripts
ENV PORT=80 DATA_DIR=/data
EXPOSE 80
CMD ["node", "src/server.js"]
