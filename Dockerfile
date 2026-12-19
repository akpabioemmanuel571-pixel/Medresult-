# MedResults - production image
# Build: docker build -t medresults .
# Run:   docker run -p 3000:3000 -v medresults-data:/data -e HOST=0.0.0.0 \
#          -e DATA_DIR=/data/data -e UPLOAD_DIR=/data/uploads \
#          -e COOKIE_SECURE=true -e TRUST_PROXY=true \
#          -e JWT_SECRET=... -e ADMIN_EMAIL=... -e ADMIN_PASSWORD=... medresults

FROM node:24-bookworm-slim AS client-build
WORKDIR /app/client
COPY client/package*.json ./
RUN npm ci --no-audit --no-fund
COPY client/ ./
RUN npm run build

FROM node:24-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY server/package*.json ./server/
RUN cd server && npm ci --omit=dev --no-audit --no-fund
COPY server/ ./server/
COPY --from=client-build /app/client/dist ./client/dist
RUN mkdir -p /data/data /data/uploads

EXPOSE 3000
VOLUME ["/data"]
ENV HOST=0.0.0.0
ENV DATA_DIR=/data/data
ENV UPLOAD_DIR=/data/uploads

CMD ["node", "server/index.js"]
