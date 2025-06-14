FROM apify/actor-node:20

# Copy package files
COPY package*.json ./

# Install NPM packages
RUN npm ci --only=production

# Copy source code
COPY . ./

# Set the command to run the actor
CMD npm start
