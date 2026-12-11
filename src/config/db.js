const dns = require('dns');
dns.setServers(['8.8.8.8', '1.1.1.1']);
const { Pool } = require('pg');
require('dotenv').config();

const dbUrl = process.env.DATABASE_URL;

if (!dbUrl) {
  throw new Error('DATABASE_URL is missing in environment variables.');
}

const url = new URL(dbUrl);
const hostname = url.hostname;
const username = url.username;
const password = url.password;
const dbName = url.pathname.slice(1);
const port = url.port || 5432;

let poolInstance = null;

async function getPool() {
  if (poolInstance) return poolInstance;

  return new Promise((resolve, reject) => {
    dns.resolve4(hostname, (err, addresses) => {
      if (err || !addresses || !addresses.length) {
        console.error('DNS Resolution Error for Neon DB:', err);
        return reject(err);
      }

      const ip = addresses[0];

      poolInstance = new Pool({
        user: username,
        password: password,
        host: ip,
        port: port,
        database: dbName,
        ssl: {
          rejectUnauthorized: false,
          servername: hostname
        },
        max: 20,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 5000
      });

      console.log(`Neon Database Pool connected to ${hostname} (${ip})`);
      resolve(poolInstance);
    });
  });
}

async function query(text, params) {
  const pool = await getPool();
  const start = Date.now();
  const res = await pool.query(text, params);
  const duration = Date.now() - start;
  return res;
}

module.exports = {
  getPool,
  query
};
