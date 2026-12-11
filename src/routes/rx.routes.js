const express = require('express');
const { query } = require('../config/db');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router();

// Get Prescriptions List for Tenant / Patient
router.get('/', authenticateToken, async (req, res) => {
  const { patientId } = req.query;
  const tenantId = req.user.tenantId;

  try {
    let sql = `
      SELECT pr.id, pr.diagnosis, pr.medications, pr.created_at,
             p.id as patient_id, p.pt_code, p.name as patient_name,
             u.name as doctor_name
      FROM prescriptions pr
      JOIN patients p ON p.id = pr.patient_id
      LEFT JOIN users u ON u.id = pr.doctor_id
      WHERE pr.tenant_id = $1
    `;
    const params = [tenantId];

    if (patientId) {
      sql += ` AND pr.patient_id = $2`;
      params.push(patientId);
    }

    sql += ` ORDER BY pr.created_at DESC LIMIT 100`;

    const result = await query(sql, params);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Create Prescription
router.post('/', authenticateToken, async (req, res) => {
  const { patientId, diagnosis, medications } = req.body;

  if (!patientId || !medications || !Array.isArray(medications)) {
    return res.status(400).json({ error: 'patientId and medications array required' });
  }

  const tenantId = req.user.tenantId;

  try {
    const result = await query(
      `INSERT INTO prescriptions (tenant_id, patient_id, doctor_id, diagnosis, medications)
       VALUES ($1, $2, $3, $4, $5::jsonb)
       RETURNING id, diagnosis, medications, created_at`,
      [tenantId, patientId, req.user.userId, diagnosis || '', JSON.stringify(medications)]
    );

    res.status(201).json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
