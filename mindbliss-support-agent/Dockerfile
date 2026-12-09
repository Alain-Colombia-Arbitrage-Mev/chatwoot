FROM node:20-alpine

WORKDIR /app
ENV NODE_ENV=production

# Railway builds from the repository root, while the local/Compose build uses
# this directory as its context. Accept both without duplicating the image.
COPY package.json ./package.json
COPY src ./src

USER node
EXPOSE 9108

CMD ["node", "src/server.js"]
