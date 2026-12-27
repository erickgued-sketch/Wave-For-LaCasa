# syntax=docker/dockerfile:1
# Una sola imagen para pruebas y producción. La configuración y los secretos llegan al arrancar.
FROM node:22.24.0-bookworm-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e AS base
WORKDIR /app
ENV npm_config_update_notifier=false npm_config_fund=false npm_config_audit=false

# El secreto «ca» es opcional: certificado raíz de la red corporativa para descargar dependencias.
FROM base AS dependencias
COPY package.json package-lock.json ./
RUN --mount=type=secret,id=ca,target=/run/ca.pem NODE_EXTRA_CA_CERTS=/run/ca.pem npm ci

FROM dependencias AS compilacion
COPY tsconfig.json vite.config.ts index.html ./
COPY scripts ./scripts
COPY publico ./publico
COPY src ./src
RUN npm run compilar

FROM base AS produccion_dependencias
COPY package.json package-lock.json ./
RUN --mount=type=secret,id=ca,target=/run/ca.pem NODE_EXTRA_CA_CERTS=/run/ca.pem npm ci --omit=dev

FROM base AS aplicacion
ENV NODE_ENV=production ENTORNO=produccion TZ=Europe/Madrid
COPY --from=produccion_dependencias /app/node_modules ./node_modules
COPY --from=compilacion /app/dist ./dist
COPY migraciones ./migraciones
COPY package.json ./
RUN mkdir -p /datos/evidencias && chown -R node:node /datos
ARG REVISION=sin-identificar
ENV REVISION=$REVISION
LABEL org.opencontainers.image.revision=$REVISION
USER node
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=8s --start-period=20s --retries=4 CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PUERTO||8080)+'/salud/dependencias').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "--enable-source-maps", "dist/servidor/principal.js"]

# Copias, restauración y ensayos: las herramientas son de la misma versión que la base.
FROM postgres:16.16-bookworm@sha256:13549a9e842d6c688c77087e518976f54fa998fb961eeb642e9f86ff0af27caa AS copias
RUN useradd --uid 1000 --create-home operador && mkdir -p /copias /datos/evidencias && chown operador /copias /datos/evidencias
COPY --chmod=755 despliegue/copias.sh /usr/local/bin/copias
ENV TZ=Europe/Madrid
ARG REVISION=sin-identificar
ENV REVISION=$REVISION
USER operador
ENTRYPOINT ["/usr/local/bin/copias"]
CMD ["programar"]
