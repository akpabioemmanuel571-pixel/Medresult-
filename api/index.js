// Vercel serverless entry point: all requests are rewritten here (see vercel.json).
const { buildApp } = require('../server/app');

let appPromise;

module.exports = async (req, res) => {
  try {
    if (!appPromise) appPromise = buildApp();
    const app = await appPromise;
    return app(req, res);
  } catch (err) {
    appPromise = null;
    console.error('[medresults] Serverless bootstrap error:', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
    }
    res.end(JSON.stringify({ error: 'Server error' }));
  }
};
