FROM node:22-trixie-slim

# Java is required by the Firestore / Storage emulators
RUN apt-get update \
 && apt-get install -y --no-install-recommends openjdk-21-jre-headless curl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

RUN npm install -g firebase-tools@15 && npm cache clean --force

WORKDIR /workspace
EXPOSE 4000 4400 4500 5001 8086 9099 9199
