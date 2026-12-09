FROM node:20-alpine

WORKDIR /app
ENV NODE_ENV=production

# Railway checks out the repository root as the build context; Compose uses the
# agent directory. Keep the Dockerfile valid for the repository-root build.
COPY mindbliss-support-agent/package.json ./package.json
COPY mindbliss-support-agent/src ./src
RUN mkdir -p /app/data && chown -R node:node /app/data

USER node
EXPOSE 9108

CMD ["node", "src/server.js"]
