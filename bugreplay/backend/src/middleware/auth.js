const jwt = require('jsonwebtoken');
const config = require('../config');
const { db } = require('../db');

function signToken(user) {
  return jwt.sign(
    { version:user.version||0, sub: user.id, email: user.email, role: user.role, name: user.name },
    config.jwtSecret,
    { expiresIn: '7d' }
  );
}

async function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required. Provide a Bearer JWT token.' });
  }
  const token = header.slice(7).trim();
  try {
    const payload = jwt.verify(token, config.jwtSecret);
    const user = await db.users.findById(payload.sub);
    if (!user || (payload.version||0)!==(user.version||0)) return res.status(401).json({ error: 'User account no longer exists.' });
    req.user = { id: user.id, name: user.name, email: user.email, role: user.role, plan: user.plan };
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired JWT token.' });
  }
}

module.exports = { signToken, requireAuth };
