const express = require('express');
const { getPool, query } = require('../config/db');
const { authenticateToken } = require('../middleware/auth');
const { generateReceiptNo } = require('../utils/receipt');

const router = express.Router();

// =============================================================================
// 1. RECORD INSTALMENT PAYMENT
// =============================================================================
router.post('/payments', authenticateToken, async (req, res) => {
  const { patientId, caseId, branchId, amount, mode, notes } = req.body;

  if (!patientId || !branchId || !amount || !mode) {
    return res.status(400).json({ error: 'patientId, branchId, amount, and mode required' });
  }

  const tenantId = req.user.tenantId;
  const pool = await getPool();
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // Generate Tenant Receipt Number (e.g. RC-00012)
    const receiptNo = await generateReceiptNo(tenantId);

    const paymentRes = await client.query(
      `INSERT INTO payments (tenant_id, branch_id, patient_id, case_id, receipt_no, amount, mode, notes, recorded_by_user_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id, receipt_no, amount, mode, created_at`,
      [
        tenantId,
        branchId,
        patientId,
        caseId || null,
        receiptNo,
        parseFloat(amount),
        mode.toLowerCase(),
        notes || '',
        req.user.userId
      ]
    );

    // Calculate Updated Balance Due for Case
    let caseSummary = null;
    if (caseId) {
      const caseCostRes = await client.query(
        'SELECT total_cost FROM cases WHERE id = $1 AND tenant_id = $2',
        [caseId, tenantId]
      );

      const paidSumRes = await client.query(
        'SELECT COALESCE(SUM(amount), 0)::numeric as total_paid FROM payments WHERE case_id = $1 AND tenant_id = $2',
        [caseId, tenantId]
      );

      const totalCost = parseFloat(caseCostRes.rows[0]?.total_cost || 0);
      const totalPaid = parseFloat(paidSumRes.rows[0]?.total_paid || 0);
      const dueAmount = Math.max(0, totalCost - totalPaid);

      caseSummary = {
        caseId,
        totalCost,
        totalPaid,
        dueAmount
      };
    }

    await client.query('COMMIT');

    res.status(201).json({
      message: 'Payment recorded successfully',
      payment: paymentRes.rows[0],
      caseSummary
    });

  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Record Payment Error:', err);
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
});

// =============================================================================
// 2. UPDATE TREATMENT CASE TOTAL & STATUS (CLOSE / REOPEN)
// =============================================================================
router.patch('/cases/:id', authenticateToken, async (req, res) => {
  const caseId = req.params.id;
  const { totalCost, notes, status } = req.body;
  const tenantId = req.user.tenantId;

  try {
    const result = await query(
      `UPDATE cases
       SET total_cost = COALESCE($1, total_cost),
           notes = COALESCE($2, notes),
           status = COALESCE($3, status)
       WHERE id = $4 AND tenant_id = $5
       RETURNING id, title, total_cost, status, notes`,
      [totalCost ? parseFloat(totalCost) : null, notes, status, caseId, tenantId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Treatment case not found' });
    }

    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// =============================================================================
// 3. GET PENDING DUES SUMMARY (DESK CAROUSEL)
// =============================================================================
router.get('/pending-dues', authenticateToken, async (req, res) => {
  const tenantId = req.user.tenantId;

  try {
    const result = await query(
      `SELECT c.id as case_id, c.title as case_title, c.total_cost,
              p.id as patient_id, p.pt_code, p.name as patient_name, p.phone as patient_phone,
              COALESCE(SUM(pm.amount), 0) as total_paid,
              (c.total_cost - COALESCE(SUM(pm.amount), 0)) as balance_due
       FROM cases c
       JOIN patients p ON p.id = c.patient_id
       LEFT JOIN payments pm ON pm.case_id = c.id
       WHERE c.tenant_id = $1 AND c.status = 'open'
       GROUP BY c.id, p.id
       HAVING (c.total_cost - COALESCE(SUM(pm.amount), 0)) > 0
       ORDER BY balance_due DESC`,
      [tenantId]
    );

    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
