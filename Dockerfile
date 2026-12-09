# ---- Сборка: tsc + vite build ----
FROM node:22-alpine AS build
WORKDIR /app

# Сначала только манифесты, чтобы слой с зависимостями кешировался
COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

# ---- Раздача статики через nginx ----
FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
