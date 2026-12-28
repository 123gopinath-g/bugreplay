FROM node:22-bookworm-slim AS web
WORKDIR /work
COPY frontend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/index.html frontend/vite.config.js ./
COPY frontend/public public
COPY frontend/src src
RUN npm run build

FROM node:22-bookworm-slim
WORKDIR /app/backend
COPY backend/package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY backend/src src
COPY frontend/src/utils/guardChecks.js frontend/src/utils/guardFix.js frontend/src/utils/githubFix.js frontend/package.json ./src/shared/
COPY sdk/bugreplay.js /app/sdk/bugreplay.js
COPY --from=web /work/dist /app/frontend/dist
ENV NODE_ENV=production PORT=4000
USER node
EXPOSE 4000
HEALTHCHECK CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node","src/index.js"]
