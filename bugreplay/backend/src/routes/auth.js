const express = require('express');
const { db } = require('../db');
const { hashPassword, verifyPassword } = require('../utils/password');
const { signToken, requireAuth } = require('../middleware/auth');

const router = express.Router();

function publicUser(u) {
  return { id: u.id, name: u.name, email: u.email, role: u.role, plan: u.plan || 'startup', createdAt: u.createdAt };
}

router.post('/register', async (req, res) => {
  try {
    const { name, email, password } = req.body || {};
    if (typeof name!=='string'||!name.trim()||name.length>100||typeof email!=='string'||email.length>254||!/^\S+@\S+\.\S+$/.test(email)||typeof password!=='string'||password.length>128) {
      return res.status(400).json({ error: 'Name, email, and password are required.' });
    }
    if (password.length < 10) {
      return res.status(400).json({ error: 'Password must be at least 10 characters.' });
    }
    const existing = await db.users.findByEmail(email);
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }
    const user = await db.users.create({
      name: String(name).trim(),
      email: String(email).toLowerCase().trim(),
      passwordHash: hashPassword(password),
      role: 'developer',
      plan: 'free',
    });
    return res.status(201).json({ token: signToken(user), user: publicUser(user) });
  } catch (err) {
    return res.status(500).json({ error: 'Registration failed.' });
  }
});

router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (typeof email!=='string'||typeof password!=='string'||password.length>128) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }
    const user = await db.users.findByEmail(email);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }
    return res.json({ token: signToken(user), user: publicUser(user) });
  } catch (err) {
    return res.status(500).json({ error: 'Sign-in failed.' });
  }
});

router.get('/me', requireAuth, async (req, res) => {
  return res.json({ user: req.user });
});

module.exports = router;
