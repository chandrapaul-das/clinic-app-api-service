const express = require('express');
const { query } = require('../config/db');
const { authenticateToken, requirePermission } = require('../middleware/auth');

const router = express.Router();

// Get Tenant Configuration (Branding + Features)
router.get('/config', authenticateToken, async (req, res) => {
  try {
    const result = await query(
      'SELECT brand_name, logo_url, primary_color, secondary_color, rx_header_text, invoice_footer_text, currency_symbol, features FROM tenant_settings WHERE tenant_id = $1',
      [req.user.tenantId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Tenant configuration not found' });
    }

    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Update Tenant Configuration (Cosmetics + Features)
router.put('/config', authenticateToken, async (req, res) => {
  const { brandName, logoUrl, primaryColor, secondaryColor, rxHeaderText, invoiceFooterText, currencySymbol, features } = req.body;

  try {
    await query(
      `UPDATE tenant_settings
       SET brand_name = COALESCE($1, brand_name),
           logo_url = COALESCE($2, logo_url),
           primary_color = COALESCE($3, primary_color),
           secondary_color = COALESCE($4, secondary_color),
           rx_header_text = COALESCE($5, rx_header_text),
           invoice_footer_text = COALESCE($6, invoice_footer_text),
           currency_symbol = COALESCE($7, currency_symbol),
           features = COALESCE($8::jsonb, features),
           updated_at = NOW()
       WHERE tenant_id = $9`,
      [
        brandName,
        logoUrl,
        primaryColor,
        secondaryColor,
        rxHeaderText,
        invoiceFooterText,
        currencySymbol,
        features ? JSON.stringify(features) : null,
        req.user.tenantId
      ]
    );

    res.json({ message: 'Tenant branding and features updated successfully!' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get Tenant Branches List
router.get('/branches', authenticateToken, async (req, res) => {
  try {
    const result = await query(
      'SELECT id, name, code, address, phone FROM branches WHERE tenant_id = $1 ORDER BY name ASC',
      [req.user.tenantId]
    );
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Add New Branch
router.post('/branches', authenticateToken, async (req, res) => {
  const { name, code, address, phone } = req.body;

  if (!name || !code) {
    return res.status(400).json({ error: 'Branch name and code are required' });
  }

  try {
    const result = await query(
      `INSERT INTO branches (tenant_id, name, code, address, phone)
       VALUES ($1, $2, $3, $4, $5) RETURNING id, name, code, address, phone`,
      [req.user.tenantId, name, code, address || '', phone || '']
    );

    // Auto-link current user to newly created branch
    await query(
      'INSERT INTO user_branches (user_id, branch_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [req.user.userId, result.rows[0].id]
    );

    res.status(201).json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
