const express = require('express');
const { PutObjectCommand, GetObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const { s3Client, BUCKET_NAME } = require('../config/s3');
const { query } = require('../config/db');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router();

// =============================================================================
// 1. GENERATE S3 UPLOAD PRESIGNED URL FOR X-RAYS / ATTACHMENTS
// =============================================================================
router.post('/upload-url', authenticateToken, async (req, res) => {
  const { patientId, fileName, fileType, caption } = req.body;

  if (!patientId || !fileName) {
    return res.status(400).json({ error: 'patientId and fileName are required' });
  }

  const tenantId = req.user.tenantId;
  const fileExtension = fileName.split('.').pop();
  const fileKey = `tenants/${tenantId}/patients/${patientId}/${Date.now()}_${fileName.replace(/[^a-zA-Z0-9._-]/g, '_')}`;

  try {
    const command = new PutObjectCommand({
      Bucket: BUCKET_NAME,
      Key: fileKey,
      ContentType: fileType || 'application/octet-stream'
    });

    const uploadUrl = await getSignedUrl(s3Client, command, { expiresIn: 3600 });
    const publicUrl = `${process.env.AWS_ENDPOINT_URL_S3}/${BUCKET_NAME}/${fileKey}`;

    // Record file entry in database
    const dbRes = await query(
      `INSERT INTO patient_files (tenant_id, patient_id, file_name, file_url, file_type, caption)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, file_name, file_url, file_type, caption, created_at`,
      [tenantId, patientId, fileName, publicUrl, fileType || 'xray', caption || '']
    );

    res.json({
      uploadUrl,
      fileRecord: dbRes.rows[0]
    });

  } catch (err) {
    console.error('S3 Upload Presigned URL Error:', err);
    res.status(500).json({ error: err.message });
  }
});

// =============================================================================
// 2. GET PATIENT ATTACHMENTS & X-RAYS LIST
// =============================================================================
router.get('/patient/:patientId', authenticateToken, async (req, res) => {
  const patientId = req.params.patientId;
  const tenantId = req.user.tenantId;

  try {
    const result = await query(
      `SELECT id, file_name, file_url, file_type, caption, created_at
       FROM patient_files
       WHERE patient_id = $1 AND tenant_id = $2
       ORDER BY created_at DESC`,
      [patientId, tenantId]
    );

    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
