const http = require('http');
const { spawn } = require('child_process');

console.log('Starting API server for verification test...');

const serverProc = spawn('node', ['server.js'], {
  cwd: 'C:\\Users\\utsav\\clinic-app-api-service',
  env: process.env,
  stdio: 'inherit'
});

setTimeout(async () => {
  try {
    // 1. Health Check
    console.log('\n--- 1. Testing GET /health ---');
    const healthRes = await makeRequest('GET', '/health');
    console.log('Health Response:', healthRes);

    // 2. Register Tenant
    console.log('\n--- 2. Testing POST /api/v1/auth/register-tenant ---');
    const testUser = {
      name: 'Dr. Arkopaul Das',
      email: `test_doctor_${Date.now()}@smileark.in`,
      phone: `98300${Math.floor(10000 + Math.random() * 90000)}`,
      password: 'SecurePassword123!',
      brandName: 'SmileArk Dental Clinic',
      primaryColor: '#0D9488',
      secondaryColor: '#0284C7',
      branchName: 'Bowbazar Branch',
      branchCode: 'BW'
    };

    const regRes = await makeRequest('POST', '/api/v1/auth/register-tenant', testUser);
    console.log('Tenant Registration Success:', regRes.message);
    console.log('Tenant ID:', regRes.tenant.id);
    console.log('JWT Token:', regRes.token ? 'Generated (Truncated...)' : 'None');

    // 3. Login Test
    console.log('\n--- 3. Testing POST /api/v1/auth/login ---');
    const loginRes = await makeRequest('POST', '/api/v1/auth/login', {
      identifier: testUser.email,
      password: testUser.password
    });
    console.log('Login Success for User:', loginRes.user.name);
    console.log('Brand Name:', loginRes.tenant.brand_name);
    console.log('Primary Color:', loginRes.tenant.primary_color);
    console.log('Accessible Branches:', loginRes.branches.map(b => b.name).join(', '));

    console.log('\nAll Backend Verification Tests Passed Successfully!');
  } catch (err) {
    console.error('API Verification Test Failed:', err);
  } finally {
    serverProc.kill();
    process.exit(0);
  }
}, 2000);

function makeRequest(method, path, body = null) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: 'localhost',
      port: 5000,
      path,
      method,
      headers: {
        'Content-Type': 'application/json'
      }
    };

    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          if (res.statusCode >= 400) {
            reject(new Error(`API Error (${res.statusCode}): ${JSON.stringify(parsed)}`));
          } else {
            resolve(parsed);
          }
        } catch (e) {
          resolve(data);
        }
      });
    });

    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}
