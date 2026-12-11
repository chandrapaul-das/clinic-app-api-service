const express = require('express');
const { query } = require('../config/db');
const { authenticateToken } = require('../middleware/auth');
const { generateLabOrderNo } = require('../utils/receipt');

const router = express.Router();

// Get Lab Orders List
router.get('/', authenticateToken, async (req, res) => {
  const { status, branchId } = req.query;
  const tenantId = req.user.tenantId;

  try {
    let sql = `
      SELECT lo.id, lo.order_no, lo.item_type, lo.shade, lo.lab_name, lo.due_date, lo.status, lo.notes, lo.created_at,
             p.id as patient_id, p.pt_code, p.name as patient_name, p.phone as patient_phone,
             b.name as branch_name
      FROM lab_orders lo
      JOIN patients p ON p.id = lo.patient_id
      JOIN branches b ON b.id = lo.branch_id
      WHERE lo.tenant_id = $1
    `;
    const params = [tenantId];

    if (status) {
      sql += ` AND lo.status = $${params.length + 1}`;
      params.push(status);
    }

    if (branchId) {
      sql += ` AND lo.branch_id = $${params.length + 1}`;
      params.push(branchId);
    }

    sql += ` ORDER BY lo.due_date ASC NULLS LAST, lo.created_at DESC`;

    const result = await query(sql, params);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Create Lab Order
router.post('/', authenticateToken, async (req, res) => {
  const { patientId, branchId, itemType, shade, labName, dueDate, notes } = req.body;

  if (!patientId || !branchId || !itemType) {
    return res.status(400).json({ error: 'patientId, branchId, and itemType are required' });
  }

  const tenantId = req.user.tenantId;

  try {
    const orderNo = await generateLabOrderNo(tenantId);

    const result = await query(
      `INSERT INTO lab_orders (tenant_id, branch_id, patient_id, order_no, item_type, shade, lab_name, due_date, status, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'at_lab', $9)
       RETURNING id, order_no, item_type, shade, lab_name, due_date, status, notes, created_at`,
      [tenantId, branchId, patientId, orderNo, itemType, shade || '', labName || '', dueDate || null, notes || '']
    );

    res.status(201).json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Update Lab Order Status
router.patch('/:id/status', authenticateToken, async (req, res) => {
  const { status, notes } = req.body;
  const orderId = req.params.id;
  const tenantId = req.user.tenantId;

  try {
    const result = await query(
      `UPDATE lab_orders
       SET status = COALESCE($1, status),
           notes = COALESCE($2, notes)
       WHERE id = $3 AND tenant_id = $4
       RETURNING id, order_no, status, notes`,
      [status, notes, orderId, tenantId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Lab order not found' });
    }

    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
