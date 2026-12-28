# syntax=docker/dockerfile:1

# Two images: "service" runs the ledger or the payments worker, "web" the Next.js app.
FROM node:26-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY ledger/package.json ledger/
COPY payments/package.json payments/
RUN npm ci

FROM deps AS build
COPY . .
RUN npx next build payments

FROM node:26-slim AS service
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY ledger/package.json ledger/
RUN npm ci --omit=dev --workspace shared --workspace ledger
COPY shared shared
COPY ledger ledger
COPY payments/package.json payments/
COPY payments/src payments/src
COPY payments/migrations payments/migrations
USER node

FROM node:26-slim AS web
WORKDIR /app
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build /app/payments/.next/standalone ./
COPY --from=build /app/payments/.next/static ./payments/.next/static
COPY --from=build /app/payments/public ./payments/public
USER node
EXPOSE 3000
CMD ["node", "payments/server.js"]
