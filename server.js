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

// Middlewares
app.use(cors());
app.use(express.json());

// Health Check Endpoint
app.get('/health', (req, res) => {
  res.json({
    status: 'online',
    service: 'Multi-Tenant Dental SaaS API',
    timestamp: new Date().toISOString()
  });
});

// API Routes
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/tenant', tenantRoutes);
app.use('/api/v1/patients', patientRoutes);
app.use('/api/v1/appointments', scheduleRoutes);
app.use('/api/v1/billing', billingRoutes);
app.use('/api/v1/lab-orders', labRoutes);
app.use('/api/v1/prescriptions', rxRoutes);
app.use('/api/v1/files', filesRoutes);

// Error Handling Middleware
app.use((err, req, res, next) => {
  console.error('Unhandled API Error:', err);
  res.status(500).json({ error: err.message || 'Internal server error' });
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`Dental SaaS Multi-Tenant Backend running on port ${PORT}`);
});
