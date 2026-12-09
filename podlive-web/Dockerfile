FROM node:20-bookworm-slim

WORKDIR /app

ARG NEXT_PUBLIC_API_URL=https://podlive-backend.icycoast-34c100ee.eastasia.azurecontainerapps.io
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

EXPOSE 3000
CMD ["npm", "start"]
