const { query } = require('../config/db');

async function generatePtCode(tenantId, branchCode = 'SA') {
  const result = await query(
    'SELECT COUNT(*)::int as total FROM patients WHERE tenant_id = $1',
    [tenantId]
  );
  const nextNum = (result.rows[0].total || 0) + 1;
  const numPadded = String(nextNum).padStart(4, '0');
  return `${branchCode}-${numPadded}`;
}

async function generateReceiptNo(tenantId, prefix = 'RC') {
  const result = await query(
    'SELECT COUNT(*)::int as total FROM payments WHERE tenant_id = $1',
    [tenantId]
  );
  const nextNum = (result.rows[0].total || 0) + 1;
  const numPadded = String(nextNum).padStart(5, '0');
  return `${prefix}-${numPadded}`;
}

async function generateLabOrderNo(tenantId, prefix = 'LB') {
  const result = await query(
    'SELECT COUNT(*)::int as total FROM lab_orders WHERE tenant_id = $1',
    [tenantId]
  );
  const nextNum = (result.rows[0].total || 0) + 1;
  const numPadded = String(nextNum).padStart(5, '0');
  return `${prefix}-${numPadded}`;
}

module.exports = {
  generatePtCode,
  generateReceiptNo,
  generateLabOrderNo
};
