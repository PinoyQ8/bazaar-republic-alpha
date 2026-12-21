FROM node:22-alpine AS builder
WORKDIR /app
ENV HUSKY=0
# Build-stage-only dummy MongoDB URI for `prisma generate` (never copied into runner stage)
ENV DATABASE_URL="mongodb://127.0.0.1:27017/bazaar_republic?directConnection=true"
ENV MONGODB_URI="mongodb://127.0.0.1:27017/bazaar_republic?directConnection=true"

# Build-time client configuration only.
# Per-store / per-node / per-network runtime values (STORE_NAME, NODE_LABEL, SOLOHOST_LAN_IP,
# SOLOHOST_PUBLIC_URL, network/sandbox mode, Soroban RPC, passphrase, and vault contract ID)
# are served dynamically via GET /api/runtime-config and must NOT be hardcoded to Testnet
# defaults at build time so a single published image can run cleanly on Testnet or Mainnet.
ARG NEXT_PUBLIC_PI_SANDBOX
ARG NEXT_PUBLIC_PI_TESTNET_CLIENT_ID
ARG NEXT_PUBLIC_PI_MAINNET_CLIENT_ID
ARG NEXT_PUBLIC_SOROBAN_RPC_URL
ARG NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE
ARG NEXT_PUBLIC_BAZAAR_VAULT_CONTRACT_ID
ARG NEXT_PUBLIC_ESCROW_CONTRACT_ID

ENV NEXT_PUBLIC_PI_SANDBOX=$NEXT_PUBLIC_PI_SANDBOX \
    NEXT_PUBLIC_PI_TESTNET_CLIENT_ID=$NEXT_PUBLIC_PI_TESTNET_CLIENT_ID \
    NEXT_PUBLIC_PI_MAINNET_CLIENT_ID=$NEXT_PUBLIC_PI_MAINNET_CLIENT_ID \
    NEXT_PUBLIC_SOROBAN_RPC_URL=$NEXT_PUBLIC_SOROBAN_RPC_URL \
    NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE=$NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE \
    NEXT_PUBLIC_BAZAAR_VAULT_CONTRACT_ID=$NEXT_PUBLIC_BAZAAR_VAULT_CONTRACT_ID \
    NEXT_PUBLIC_ESCROW_CONTRACT_ID=$NEXT_PUBLIC_ESCROW_CONTRACT_ID

COPY package*.json ./
COPY prisma ./prisma/
RUN npm install --include=dev --ignore-scripts
RUN npx prisma generate

COPY . .
RUN npx prisma generate && npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/public ./public

EXPOSE 3000
CMD ["npm", "start"]