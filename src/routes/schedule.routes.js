const express = require('express');
const { getPool, query } = require('../config/db');
const { authenticateToken } = require('../middleware/auth');
const { generatePtCode } = require('../utils/receipt');

const router = express.Router();

// =============================================================================
// 1. GET DAILY CLINICAL SCHEDULE FOR SELECTED DATE & BRANCH
// =============================================================================
router.get('/', authenticateToken, async (req, res) => {
  const { date, branchId } = req.query;
  const tenantId = req.user.tenantId;

  const targetDate = date || new Date().toISOString().split('T')[0];

  try {
    let sql = `
      SELECT a.id, a.case_id, a.treatment, a.scheduled_at, a.duration_minutes, a.notes, a.status,
             p.id as patient_id, p.pt_code, p.name as patient_name, p.phone as patient_phone, p.age as patient_age, p.sex as patient_sex, p.allergies,
             b.id as branch_id, b.name as branch_name,
             u.name as doctor_name
      FROM appointments a
      JOIN patients p ON p.id = a.patient_id
      JOIN branches b ON b.id = a.branch_id
      LEFT JOIN users u ON u.id = a.doctor_id
      WHERE a.tenant_id = $1 AND DATE(a.scheduled_at) = $2
    `;
    const params = [tenantId, targetDate];

    if (branchId) {
      sql += ` AND a.branch_id = $3`;
      params.push(branchId);
    }

    sql += ` ORDER BY a.scheduled_at ASC`;

    const result = await query(sql, params);

    // Get appointment count stats for calendar badges
    const countsRes = await query(
      `SELECT DATE(scheduled_at)::text as date_key, COUNT(*)::int as count
       FROM appointments
       WHERE tenant_id = $1
       GROUP BY DATE(scheduled_at)`,
      [tenantId]
    );

    const countsMap = {};
    countsRes.rows.forEach(r => {
      countsMap[r.date_key] = r.count;
    });

    res.json({
      appointments: result.rows,
      counts: countsMap
    });

  } catch (err) {
    console.error('Schedule Fetch Error:', err);
    res.status(500).json({ error: err.message });
  }
});

// =============================================================================
// 2. CREATE NEW APPOINTMENT (AUTO MATCH PATIENT & AUTO CASE LINK)
// =============================================================================
router.post('/', authenticateToken, async (req, res) => {
  const {
    phone, name, age, sex, allergies,
    branchId, treatment, scheduledAt, durationMinutes, notes, requestId
  } = req.body;

  if (!phone || !name || !branchId || !treatment || !scheduledAt) {
    return res.status(400).json({ error: 'Phone, name, branchId, treatment, and scheduledAt are required' });
  }

  const tenantId = req.user.tenantId;
  const pool = await getPool();
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // 1. Resolve Patient (Auto-match by phone or create new)
    let patientId = null;
    let ptCode = null;

    const patientLookup = await client.query(
      'SELECT id, pt_code FROM patients WHERE tenant_id = $1 AND phone = $2 LIMIT 1',
      [tenantId, phone.trim()]
    );

    if (patientLookup.rows.length > 0) {
      patientId = patientLookup.rows[0].id;
      ptCode = patientLookup.rows[0].pt_code;
      // Update details if provided
      await client.query(
        'UPDATE patients SET name = $1, age = COALESCE($2, age), sex = COALESCE($3, sex), allergies = COALESCE($4, allergies) WHERE id = $5',
        [name.trim(), age ? parseInt(age, 10) : null, sex ? sex.toLowerCase() : null, allergies || '', patientId]
      );
    } else {
      ptCode = await generatePtCode(tenantId);
      const newPatientRes = await client.query(
        `INSERT INTO patients (tenant_id, primary_branch_id, pt_code, name, phone, age, sex, allergies)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
        [tenantId, branchId, ptCode, name.trim(), phone.trim(), age ? parseInt(age, 10) : null, sex ? sex.toLowerCase() : null, allergies || '']
      );
      patientId = newPatientRes.rows[0].id;
    }

    // 2. Resolve Active Treatment Case (Auto-link to open case or create new)
    let caseId = null;
    const caseLookup = await client.query(
      `SELECT id FROM cases WHERE tenant_id = $1 AND patient_id = $2 AND status = 'open' ORDER BY created_at DESC LIMIT 1`,
      [tenantId, patientId]
    );

    if (caseLookup.rows.length > 0) {
      caseId = caseLookup.rows[0].id;
    } else {
      const newCaseRes = await client.query(
        `INSERT INTO cases (tenant_id, patient_id, title, notes, total_cost, status)
         VALUES ($1, $2, $3, '', 0.00, 'open') RETURNING id`,
        [tenantId, patientId, treatment]
      );
      caseId = newCaseRes.rows[0].id;
    }

    // 3. Create Appointment
    const apptRes = await client.query(
      `INSERT INTO appointments (tenant_id, branch_id, case_id, patient_id, doctor_id, treatment, scheduled_at, duration_minutes, notes, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'scheduled')
       RETURNING id, scheduled_at, treatment, status`,
      [
        tenantId,
        branchId,
        caseId,
        patientId,
        req.user.userId,
        treatment,
        scheduledAt,
        durationMinutes || 30,
        notes || ''
      ]
    );

    // 4. Update Request Status if converting an online request
    if (requestId) {
      await client.query(
        `UPDATE appointment_requests SET status = 'confirmed' WHERE id = $1 AND tenant_id = $2`,
        [requestId, tenantId]
      );
    }

    await client.query('COMMIT');

    res.status(201).json({
      message: 'Appointment scheduled successfully',
      appointment: apptRes.rows[0],
      patientId,
      ptCode,
      caseId
    });

  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Create Appointment Error:', err);
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
});

// =============================================================================
// 3. UPDATE APPOINTMENT STATUS (ARRIVED / COMPLETED / RESCHEDULED)
// =============================================================================
router.patch('/:id/status', authenticateToken, async (req, res) => {
  const { status, notes } = req.body;
  const apptId = req.params.id;
  const tenantId = req.user.tenantId;

  try {
    const result = await query(
      `UPDATE appointments
       SET status = COALESCE($1, status),
           notes = COALESCE($2, notes)
       WHERE id = $3 AND tenant_id = $4
       RETURNING id, status, notes`,
      [status, notes, apptId, tenantId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Appointment not found' });
    }

    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// =============================================================================
// 4. ONLINE BOOKING REQUESTS (AWAITING CONFIRMATION / ABANDON)
// =============================================================================
router.get('/requests', authenticateToken, async (req, res) => {
  const tenantId = req.user.tenantId;

  try {
    const result = await query(
      `SELECT ar.id, ar.name, ar.phone, ar.preferred_date, ar.timeslot, ar.status, ar.created_at, b.name as branch_name
       FROM appointment_requests ar
       LEFT JOIN branches b ON b.id = ar.branch_id
       WHERE ar.tenant_id = $1 AND ar.status = 'awaiting_confirmation'
       ORDER BY ar.preferred_date ASC, ar.created_at DESC`,
      [tenantId]
    );

    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.patch('/requests/:id/abandon', authenticateToken, async (req, res) => {
  const requestId = req.params.id;
  const tenantId = req.user.tenantId;

  try {
    await query(
      `UPDATE appointment_requests SET status = 'abandoned' WHERE id = $1 AND tenant_id = $2`,
      [requestId, tenantId]
    );
    res.json({ message: 'Request marked as abandoned' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
