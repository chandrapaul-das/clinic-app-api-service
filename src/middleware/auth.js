const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'smileark_dental_saas_jwt_secret_key_2026';

function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'Authentication token required.' });
  }

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) {
      return res.status(403).json({ error: 'Invalid or expired session token.' });
    }
    req.user = user; // Contains: userId, tenantId, role, permissions, email
    next();
  });
}

function requirePermission(requiredPermission) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const permissions = req.user.permissions || [];
    if (permissions.includes('*') || permissions.includes(requiredPermission)) {
      return next();
    }

    return res.status(403).json({ error: `Permission denied. Required: ${requiredPermission}` });
  };
}

module.exports = {
  authenticateToken,
  requirePermission,
  JWT_SECRET
};
