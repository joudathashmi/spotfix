# Spotfix Agents worker: Node with a real Chromium browser and Arabic fonts.
FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund \
 && npx playwright install --with-deps chromium firefox webkit \
 && apt-get update && apt-get install -y --no-install-recommends fonts-kacst fonts-hosny-amiri fonts-noto-color-emoji \
 && rm -rf /var/lib/apt/lists/*
COPY . .
ENV NODE_ENV=production
CMD ["node", "worker.js"]
