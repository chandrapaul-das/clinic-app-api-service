const express = require('express');
const { query } = require('../config/db');
const { authenticateToken } = require('../middleware/auth');
const { generatePtCode } = require('../utils/receipt');

const router = express.Router();

// =============================================================================
// 1. DEBOUNCED PATIENT SEARCH WITH RANKED SUGGESTIONS
// =============================================================================
router.get('/search', authenticateToken, async (req, res) => {
  const { q, branchId } = req.query;

  if (!q || !q.trim()) {
    return res.json([]);
  }

  const searchTerm = `%${q.trim()}%`;
  const tenantId = req.user.tenantId;

  try {
    const result = await query(
      `SELECT p.id, p.pt_code, p.name, p.phone, p.age, p.sex, p.allergies, p.medical_history,
              COALESCE(MAX(a.scheduled_at), NULL) AS last_visit,
              COUNT(a.id)::int AS total_appointments
       FROM patients p
       LEFT JOIN appointments a ON a.patient_id = p.id
       WHERE p.tenant_id = $1 AND (p.name ILIKE $2 OR p.phone ILIKE $2 OR p.pt_code ILIKE $2)
       GROUP BY p.id
       ORDER BY
          CASE
             WHEN LOWER(p.phone) = LOWER($3) THEN 1
             WHEN LOWER(p.pt_code) = LOWER($3) THEN 2
             WHEN LOWER(p.name) = LOWER($3) THEN 3
             WHEN LOWER(p.phone) LIKE LOWER($4) THEN 4
             WHEN LOWER(p.name) LIKE LOWER($4) THEN 5
             ELSE 6
          END,
          MAX(a.scheduled_at) DESC NULLS LAST
       LIMIT 50`,
      [tenantId, searchTerm, q.trim(), `${q.trim()}%`]
    );

    res.json(result.rows);
  } catch (err) {
    console.error('Patient Search Error:', err);
    res.status(500).json({ error: err.message });
  }
});

// =============================================================================
// 2. CREATE PATIENT
// =============================================================================
router.post('/', authenticateToken, async (req, res) => {
  const { name, phone, age, sex, allergies, medicalHistory, primaryBranchId } = req.body;

  if (!name || !phone) {
    return res.status(400).json({ error: 'Patient name and phone number required' });
  }

  const tenantId = req.user.tenantId;

  try {
    // Check if patient already exists by phone
    const existing = await query(
      'SELECT id, pt_code, name, phone, age, sex FROM patients WHERE tenant_id = $1 AND phone = $2 LIMIT 1',
      [tenantId, phone.trim()]
    );

    if (existing.rows.length > 0) {
      return res.json({
        isExisting: true,
        patient: existing.rows[0]
      });
    }

    // Generate Tenant PT Code (e.g. SA-0001)
    const ptCode = await generatePtCode(tenantId);

    const result = await query(
      `INSERT INTO patients (tenant_id, primary_branch_id, pt_code, name, phone, age, sex, allergies, medical_history)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id, pt_code, name, phone, age, sex, allergies, medical_history, created_at`,
      [
        tenantId,
        primaryBranchId || null,
        ptCode,
        name.trim(),
        phone.trim(),
        age ? parseInt(age, 10) : null,
        sex ? sex.toLowerCase() : null,
        allergies || '',
        medicalHistory || ''
      ]
    );

    res.status(201).json({
      isExisting: false,
      patient: result.rows[0]
    });
  } catch (err) {
    console.error('Create Patient Error:', err);
    res.status(500).json({ error: err.message });
  }
});

// =============================================================================
// 3. GET PATIENT DOSSIER (360° CLINICAL & FINANCIAL HISTORY)
// =============================================================================
router.get('/:id/dossier', authenticateToken, async (req, res) => {
  const patientId = req.params.id;
  const tenantId = req.user.tenantId;

  try {
    // 1. Patient Profile
    const patientRes = await query(
      'SELECT id, pt_code, name, phone, age, sex, allergies, medical_history, created_at FROM patients WHERE id = $1 AND tenant_id = $2',
      [patientId, tenantId]
    );

    if (patientRes.rows.length === 0) {
      return res.status(404).json({ error: 'Patient profile not found' });
    }

    const patient = patientRes.rows[0];

    // 2. Cases & Treatment Plans
    const casesRes = await query(
      'SELECT id, title, notes, total_cost, status, created_at FROM cases WHERE patient_id = $1 AND tenant_id = $2 ORDER BY created_at DESC',
      [patientId, tenantId]
    );

    // 3. Appointments
    const apptsRes = await query(
      `SELECT a.id, a.case_id, a.treatment, a.scheduled_at, a.duration_minutes, a.notes, a.status, b.name as branch_name
       FROM appointments a
       JOIN branches b ON b.id = a.branch_id
       WHERE a.patient_id = $1 AND a.tenant_id = $2
       ORDER BY a.scheduled_at DESC`,
      [patientId, tenantId]
    );

    // 4. Payments
    const paymentsRes = await query(
      `SELECT p.id, p.case_id, p.receipt_no, p.amount, p.mode, p.notes, p.created_at, u.name as recorded_by
       FROM payments p
       LEFT JOIN users u ON u.id = p.recorded_by_user_id
       WHERE p.patient_id = $1 AND p.tenant_id = $2
       ORDER BY p.created_at DESC`,
      [patientId, tenantId]
    );

    // 5. Prescriptions
    const rxRes = await query(
      `SELECT pr.id, pr.diagnosis, pr.medications, pr.created_at, u.name as doctor_name
       FROM prescriptions pr
       LEFT JOIN users u ON u.id = pr.doctor_id
       WHERE pr.patient_id = $1 AND pr.tenant_id = $2
       ORDER BY pr.created_at DESC`,
      [patientId, tenantId]
    );

    // 6. Lab Orders
    const labRes = await query(
      `SELECT lo.id, lo.order_no, lo.item_type, lo.shade, lo.lab_name, lo.due_date, lo.status, lo.notes
       FROM lab_orders lo
       WHERE lo.patient_id = $1 AND lo.tenant_id = $2
       ORDER BY lo.created_at DESC`,
      [patientId, tenantId]
    );

    // 7. Media & X-Ray Files
    const filesRes = await query(
      `SELECT pf.id, pf.file_name, pf.file_url, pf.file_type, pf.caption, pf.created_at
       FROM patient_files pf
       WHERE pf.patient_id = $1 AND pf.tenant_id = $2
       ORDER BY pf.created_at DESC`,
      [patientId, tenantId]
    );

    res.json({
      patient,
      cases: casesRes.rows,
      appointments: apptsRes.rows,
      payments: paymentsRes.rows,
      prescriptions: rxRes.rows,
      labOrders: labRes.rows,
      files: filesRes.rows
    });

  } catch (err) {
    console.error('Patient Dossier Error:', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
