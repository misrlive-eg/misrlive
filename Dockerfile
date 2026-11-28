FROM node:22-slim
WORKDIR /app
COPY . .
ENV NODE_ENV=production PORT=10000 DATA_DIR=/app/data
EXPOSE 10000
CMD ["node","--no-warnings","index.js"]
