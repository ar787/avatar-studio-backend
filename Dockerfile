FROM node:20-alpine

# ffmpeg and gifsicle make the files of an artwork.
RUN apk add --no-cache ffmpeg gifsicle

WORKDIR /app

COPY package*.json ./
RUN npm install

COPY . .

RUN npm run build

ENV PORT=8080
EXPOSE 8080

CMD ["npm", "start"]