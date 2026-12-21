FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
ENV PORT=3000 DB_PATH=/data/twiggy.db
VOLUME /data
EXPOSE 3000
CMD ["npm", "start"]
