# The backend, built from the root of the repository:
#   docker build -f backend/Dockerfile --target api -t wellness-api .
#   docker build -f backend/Dockerfile --target migrate -t wellness-migrate .
# `migrate` updates the database and stops. Run it before a new version of `api` starts.

FROM node:24.18.0-alpine AS packages
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json backend/
COPY packages/contracts/package.json packages/contracts/
# Only its list of packages: npm checks it against the lock file. Nothing of the app is installed.
COPY mobile/package.json mobile/

FROM packages AS build
RUN npm ci --workspace backend --no-audit --no-fund
COPY backend backend
COPY packages/contracts packages/contracts
RUN npm run build --workspace backend

# The authorities that sign the certificates of Amazon's databases in Mumbai. Node only trusts them
# when NODE_EXTRA_CA_CERTS names this file. A change of the file stops the build: check it, then
# update the number.
FROM scratch AS authorities
ADD --checksum=sha256:ca4a9dc14e06c3f84274eff3ffed0e5d4d3463141593e1159eb4a0904df6cd74 --chmod=444 \
  https://truststore.pki.rds.amazonaws.com/ap-south-1/ap-south-1-bundle.pem /rds-ca.pem

FROM build AS migrate
WORKDIR /app/backend
COPY --from=authorities /rds-ca.pem /app/rds-ca.pem
USER node
CMD ["npx", "prisma", "migrate", "deploy"]

FROM packages AS production-packages
RUN npm ci --workspace backend --omit=dev --no-audit --no-fund

FROM node:24.18.0-alpine AS api
WORKDIR /app/backend
ENV NODE_ENV=production
COPY --from=production-packages /app/node_modules /app/node_modules
COPY --from=build /app/backend/package.json ./
COPY --from=build /app/backend/dist dist
COPY --from=authorities /rds-ca.pem /app/rds-ca.pem
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
