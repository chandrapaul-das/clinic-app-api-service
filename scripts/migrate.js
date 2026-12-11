const dns = require('dns');
dns.setServers(['8.8.8.8', '1.1.1.1']);
const { Client } = require('pg');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

const dbUrl = process.env.DATABASE_URL;

if (!dbUrl) {
  console.error('Error: DATABASE_URL is not set in environment.');
  process.exit(1);
}

// Parse connection URL
const url = new URL(dbUrl);
const hostname = url.hostname;
const username = url.username;
const password = url.password;
const dbName = url.pathname.slice(1);
const port = url.port || 5432;

async function runMigration() {
  console.log(`Resolving hostname ${hostname}...`);

  dns.resolve4(hostname, async (err, addresses) => {
    if (err || !addresses || !addresses.length) {
      console.error('DNS Resolution Failed:', err);
      process.exit(1);
    }

    const ip = addresses[0];
    console.log(`Resolved ${hostname} -> ${ip}`);

    const client = new Client({
      user: username,
      password: password,
      host: ip,
      port: port,
      database: dbName,
      ssl: {
        rejectUnauthorized: false,
        servername: hostname
      }
    });

    try {
      await client.connect();
      console.log('Connected to Neon PostgreSQL successfully!');

      const schemaPath = path.join(__dirname, 'schema.sql');
      const sql = fs.readFileSync(schemaPath, 'utf8');

      console.log('Executing multi-tenant DB migration script...');
      await client.query(sql);
      console.log('Migration completed successfully!');

      // Verify Tables Created
      const tablesRes = await client.query(`
        SELECT table_name
        FROM information_schema.tables
        WHERE table_schema = 'public'
        ORDER BY table_name;
      `);

      console.log('Database tables currently in Neon DB:');
      tablesRes.rows.forEach(r => console.log(` - ${r.table_name}`));

    } catch (dbErr) {
      console.error('Migration failed:', dbErr);
      process.exit(1);
    } finally {
      await client.end();
    }
  });
}

runMigration();
