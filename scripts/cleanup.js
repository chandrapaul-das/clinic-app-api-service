const dns = require('dns');
dns.setServers(['8.8.8.8', '1.1.1.1']);
const { Client } = require('pg');

async function cleanupData() {
  const hostname = 'ep-broad-leaf-bikumm6b-pooler.c-5.ap-southeast-1.aws.neon.tech';
  dns.resolve4(hostname, async (err, addresses) => {
    if (err || !addresses.length) return console.error('DNS error:', err);

    const client = new Client({
      user: 'neondb_owner',
      password: 'npg_qxG4o0hLKzia',
      host: addresses[0],
      port: 5432,
      database: 'neondb',
      ssl: { rejectUnauthorized: false, servername: hostname }
    });

    await client.connect();
    console.log('Connecting to Neon DB to clean up all data...');

    try {
      await client.query('BEGIN');

      await client.query('TRUNCATE TABLE patient_files CASCADE');
      await client.query('TRUNCATE TABLE prescriptions CASCADE');
      await client.query('TRUNCATE TABLE lab_orders CASCADE');
      await client.query('TRUNCATE TABLE payments CASCADE');
      await client.query('TRUNCATE TABLE appointments CASCADE');
      await client.query('TRUNCATE TABLE cases CASCADE');
      await client.query('TRUNCATE TABLE appointment_requests CASCADE');
      await client.query('TRUNCATE TABLE patients CASCADE');
      await client.query('TRUNCATE TABLE user_branches CASCADE');
      await client.query('TRUNCATE TABLE users CASCADE');
      await client.query('TRUNCATE TABLE branches CASCADE');
      await client.query('TRUNCATE TABLE roles CASCADE');
      await client.query('TRUNCATE TABLE tenant_settings CASCADE');
      await client.query('TRUNCATE TABLE tenants CASCADE');

      await client.query('COMMIT');
      console.log('Database cleaned up completely! All tables are empty and ready for fresh tenant onboarding.');

    } catch (err) {
      await client.query('ROLLBACK');
      console.error('Cleanup Error:', err);
    } finally {
      await client.end();
    }
  });
}

cleanupData();
