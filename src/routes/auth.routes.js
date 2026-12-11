const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { getPool, query } = require('../config/db');
const { JWT_SECRET, authenticateToken } = require('../middleware/auth');

const router = express.Router();

// =============================================================================
// 1. REGISTER TENANT & ADMIN USER (FIRST TIME ONBOARDING)
// =============================================================================
router.post('/register-tenant', async (req, res) => {
  const { name, email, phone, password, brandName, primaryColor, secondaryColor, features, branchName, branchCode } = req.body;

  if (!name || !email || !phone || !password || !brandName) {
    return res.status(400).json({ error: 'Missing required fields: name, email, phone, password, brandName' });
  }

  const pool = await getPool();
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // Generate Tenant Slug
    const slug = brandName.toLowerCase().replace(/[^a-z0-9]/g, '-') + '-' + Math.floor(1000 + Math.random() * 9000);

    // 1. Create Tenant
    const tenantRes = await client.query(
      'INSERT INTO tenants (name, slug) VALUES ($1, $2) RETURNING id',
      [brandName, slug]
    );
    const tenantId = tenantRes.rows[0].id;

    // 2. Create Tenant Settings
    const defaultFeatures = features || {
      enable_lab_orders: true,
      enable_prescriptions: true,
      enable_xray_storage: true,
      enable_whatsapp_receipts: true,
      enable_online_requests: true,
      enable_instalments: true
    };

    await client.query(
      `INSERT INTO tenant_settings (tenant_id, brand_name, primary_color, secondary_color, features)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        tenantId,
        brandName,
        primaryColor || '#0D9488',
        secondaryColor || '#0284C7',
        JSON.stringify(defaultFeatures)
      ]
    );

    // 3. Create Tenant Owner Role
    const roleRes = await client.query(
      `INSERT INTO roles (tenant_id, name, is_system, permissions)
       VALUES ($1, 'Tenant Owner', true, $2) RETURNING id`,
      [tenantId, JSON.stringify(['*'])]
    );
    const roleId = roleRes.rows[0].id;

    // 4. Create Initial Branch
    const code = branchCode || 'MAIN';
    const branchRes = await client.query(
      `INSERT INTO branches (tenant_id, name, code)
       VALUES ($1, $2, $3) RETURNING id`,
      [tenantId, branchName || 'Main Clinic', code]
    );
    const branchId = branchRes.rows[0].id;

    // 5. Create Admin User
    const hashedPassword = await bcrypt.hash(password, 10);
    const userRes = await client.query(
      `INSERT INTO users (tenant_id, name, phone, email, password_hash, role_id)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, name, email, phone`,
      [tenantId, name, phone, email, hashedPassword, roleId]
    );
    const userId = userRes.rows[0].id;

    // Link Admin to Initial Branch
    await client.query(
      'INSERT INTO user_branches (user_id, branch_id) VALUES ($1, $2)',
      [userId, branchId]
    );

    // Set Tenant Owner Reference
    await client.query('UPDATE tenants SET owner_user_id = $1 WHERE id = $2', [userId, tenantId]);

    await client.query('COMMIT');

    const permissions = ['*'];
    const token = jwt.sign(
      { userId, tenantId, role: 'Tenant Owner', permissions, email },
      JWT_SECRET,
      { expiresIn: '30d' }
    );

    res.status(201).json({
      message: 'Tenant and Admin created successfully!',
      token,
      tenant: {
        id: tenantId,
        brandName,
        slug,
        primaryColor: primaryColor || '#0D9488',
        secondaryColor: secondaryColor || '#0284C7',
        features: defaultFeatures
      },
      user: {
        id: userId,
        name,
        email,
        phone,
        role: 'Tenant Owner',
        permissions
      },
      primaryBranchId: branchId
    });

  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Registration Error:', err);
    res.status(500).json({ error: err.message || 'Registration failed' });
  } finally {
    client.release();
  }
});

// =============================================================================
// 2. MULTI-TENANT LOGIN
// =============================================================================
router.post('/login', async (req, res) => {
  const { identifier, password } = req.body;

  if (!identifier || !password) {
    return res.status(400).json({ error: 'Identifier and password required' });
  }

  try {
    const userRes = await query(
      `SELECT u.id, u.tenant_id, u.name, u.email, u.phone, u.password_hash, r.name as role_name, r.permissions
       FROM users u
       LEFT JOIN roles r ON r.id = u.role_id
       WHERE u.email = $1 OR u.phone = $1 OR u.name = $1 LIMIT 1`,
      [identifier]
    );

    if (userRes.rows.length === 0) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const user = userRes.rows[0];
    const passwordMatch = await bcrypt.compare(password, user.password_hash);
    if (!passwordMatch) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    // Tenant Config
    const settingsRes = await query(
      'SELECT brand_name, logo_url, primary_color, secondary_color, rx_header_text, invoice_footer_text, currency_symbol, features FROM tenant_settings WHERE tenant_id = $1',
      [user.tenant_id]
    );

    // User Branches
    const branchesRes = await query(
      `SELECT b.id, b.name, b.code FROM branches b
       JOIN user_branches ub ON ub.branch_id = b.id
       WHERE ub.user_id = $1`,
      [user.id]
    );

    const permissions = user.permissions || [];
    const token = jwt.sign(
      { userId: user.id, tenantId: user.tenant_id, role: user.role_name, permissions, email: user.email },
      JWT_SECRET,
      { expiresIn: '30d' }
    );

    res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role_name,
        permissions
      },
      tenant: settingsRes.rows[0] || {},
      branches: branchesRes.rows
    });

  } catch (err) {
    console.error('Login Error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// =============================================================================
// 3. CURRENT USER & TENANT SESSION INFO
// =============================================================================
router.get('/me', authenticateToken, async (req, res) => {
  try {
    const userRes = await query(
      `SELECT u.id, u.tenant_id, u.name, u.email, u.phone, r.name as role_name, r.permissions
       FROM users u
       LEFT JOIN roles r ON r.id = u.role_id
       WHERE u.id = $1`,
      [req.user.userId]
    );

    const settingsRes = await query(
      'SELECT brand_name, logo_url, primary_color, secondary_color, rx_header_text, invoice_footer_text, currency_symbol, features FROM tenant_settings WHERE tenant_id = $1',
      [req.user.tenantId]
    );

    const branchesRes = await query(
      `SELECT b.id, b.name, b.code FROM branches b
       JOIN user_branches ub ON ub.branch_id = b.id
       WHERE ub.user_id = $1`,
      [req.user.userId]
    );

    res.json({
      user: userRes.rows[0],
      tenant: settingsRes.rows[0] || {},
      branches: branchesRes.rows
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
