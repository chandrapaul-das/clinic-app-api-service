const express = require('express');
const cors = require('cors');
require('dotenv').config();

const authRoutes = require('./src/routes/auth.routes');
const tenantRoutes = require('./src/routes/tenant.routes');
const patientRoutes = require('./src/routes/patient.routes');
const scheduleRoutes = require('./src/routes/schedule.routes');
const billingRoutes = require('./src/routes/billing.routes');
const labRoutes = require('./src/routes/lab.routes');
const rxRoutes = require('./src/routes/rx.routes');
const filesRoutes = require('./src/routes/files.routes');

const app = express();

app.use(cors());
app.use(express.json());

app.get('/health', (req, res) => {
  res.json({
    status: 'online',
    service: 'Dental SaaS API Service',
    timestamp: new Date().toISOString()
  });
});

app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/tenant', tenantRoutes);
app.use('/api/v1/patients', patientRoutes);
app.use('/api/v1/appointments', scheduleRoutes);
app.use('/api/v1/billing', billingRoutes);
app.use('/api/v1/lab-orders', labRoutes);
app.use('/api/v1/prescriptions', rxRoutes);
app.use('/api/v1/files', filesRoutes);

app.use((err, req, res, next) => {
  console.error('Unhandled API Error:', err);
  res.status(500).json({ error: err.message || 'Internal server error' });
});

const PORT = process.env.PORT || 8000;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Dental SaaS API Server running on port ${PORT}`);
});
