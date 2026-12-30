FROM node:22-alpine AS builder
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080
ENV HF_CACHE_DIR=/app/.hf-cache
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
RUN node -e "import('@huggingface/transformers').then(async ({ env, AutoTokenizer, SiglipTextModel }) => { env.cacheDir = process.env.HF_CACHE_DIR; await AutoTokenizer.from_pretrained('Xenova/siglip-base-patch16-224'); await SiglipTextModel.from_pretrained('Xenova/siglip-base-patch16-224', { dtype: 'q8' }); })"
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/public ./public
COPY --from=builder /app/server ./server
EXPOSE 8080
CMD ["node", "server/index.mjs"]
