FROM node:24-alpine AS base
WORKDIR /app
COPY app.mjs server.mjs mock-ai.mjs index.html ./
USER node

FROM base AS test
COPY test ./test
CMD ["node", "--test"]

FROM base AS app
ENV HOST=0.0.0.0 PORT=3000
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s CMD wget -qO /dev/null http://127.0.0.1:3000/ || exit 1
CMD ["node", "server.mjs"]
