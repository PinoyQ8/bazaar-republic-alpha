FROM node:22-alpine AS builder
WORKDIR /app
ENV HUSKY=0
ENV DATABASE_URL="mongodb://127.0.0.1:27017/bazaar_republic?directConnection=true"
ENV MONGODB_URI="mongodb://127.0.0.1:27017/bazaar_republic?directConnection=true"

# Build-time client configuration only.
# Per-store / per-node runtime values (STORE_NAME, NODE_LABEL, SOLOHOST_LAN_IP, SOLOHOST_PUBLIC_URL)
# are served dynamically via GET /api/runtime-config and must NOT be baked as NEXT_PUBLIC_* build args.
ARG NEXT_PUBLIC_PI_SANDBOX=true
ARG NEXT_PUBLIC_PI_TESTNET_CLIENT_ID
ARG NEXT_PUBLIC_PI_MAINNET_CLIENT_ID
ARG NEXT_PUBLIC_SOROBAN_RPC_URL=https://rpc.testnet.minepi.com
ARG NEXT_PUBLIC_BAZAAR_VAULT_CONTRACT_ID=CAQMHSA6M2LSDJIHDLPCFJMXC2DQNTNZHV6QMWD3IR6FW3FLR4J7EGEV
ARG NEXT_PUBLIC_ESCROW_CONTRACT_ID=CAQMHSA6M2LSDJIHDLPCFJMXC2DQNTNZHV6QMWD3IR6FW3FLR4J7EGEV

ENV NEXT_PUBLIC_PI_SANDBOX=$NEXT_PUBLIC_PI_SANDBOX \
    NEXT_PUBLIC_PI_TESTNET_CLIENT_ID=$NEXT_PUBLIC_PI_TESTNET_CLIENT_ID \
    NEXT_PUBLIC_PI_MAINNET_CLIENT_ID=$NEXT_PUBLIC_PI_MAINNET_CLIENT_ID \
    NEXT_PUBLIC_SOROBAN_RPC_URL=$NEXT_PUBLIC_SOROBAN_RPC_URL \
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