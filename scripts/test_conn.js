const dns = require('dns');
dns.setServers(['8.8.8.8', '1.1.1.1']);
const { Client } = require('pg');

async function test() {
  const hostname = 'ep-broad-leaf-bikumm6b-pooler.c-5.ap-southeast-1.aws.neon.tech';
  dns.resolve4(hostname, async (err, addresses) => {
    if (err || !addresses || !addresses.length) {
      console.error('DNS error:', err);
      return;
    }
    const ip = addresses[0];
    console.log(`Resolved ${hostname} -> ${ip}`);

    const client = new Client({
      user: 'neondb_owner',
      password: 'npg_qxG4o0hLKzia',
      host: ip,
      port: 5432,
      database: 'neondb',
      ssl: {
        rejectUnauthorized: false,
        servername: hostname
      }
    });

    try {
      await client.connect();
      console.log('Successfully connected to Neon DB via resolved IP!');
      const res = await client.query('SELECT NOW(), version();');
      console.log('Result:', res.rows[0]);
      await client.end();
    } catch (e) {
      console.error('PG connect error:', e);
    }
  });
}

test();
