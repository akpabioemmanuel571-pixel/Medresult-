require('dotenv').config({ path: require('node:path').join(__dirname, '..', '.env') });
const { buildApp } = require('./app');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';

buildApp()
  .then((app) => {
    app.listen(PORT, HOST, () => {
      console.log(`[medresults] Running at http://${HOST}:${PORT}`);
    });
  })
  .catch((err) => {
    console.error('[medresults] Failed to start:', err);
    process.exit(1);
  });
