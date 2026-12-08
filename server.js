const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');
const path = require('path');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 3000;

const db = new Database(path.join(__dirname, 'studio_aires.db'));
db.pragma('journal_mode = WAL');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'client',
    stamps INTEGER NOT NULL DEFAULT 0,
    reward_available INTEGER NOT NULL DEFAULT 0,
    redeemed_count INTEGER NOT NULL DEFAULT 0,
    reset_code TEXT,
    reset_expires INTEGER,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS visit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    action TEXT NOT NULL,
    description TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
`);

const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@studioaires.com.br';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'Aires@2026';

const existingAdmin = db.prepare('SELECT id FROM users WHERE email = ?').get(ADMIN_EMAIL);
if (!existingAdmin) {
  const hash = bcrypt.hashSync(ADMIN_PASSWORD, 10);
  db.prepare(`
    INSERT INTO users (name, email, password_hash, role)
    VALUES (?, ?, ?, 'admin')
  `).run('Administradora Studio Aires', ADMIN_EMAIL, hash);
  console.log(`[INIT] Conta admin criada -> E-mail: ${ADMIN_EMAIL} | Senha: ${ADMIN_PASSWORD}`);
}

app.use(express.json());
app.use(express.static(__dirname));
app.use(
  session({
    secret: process.env.SESSION_SECRET || 'studio-aires-editorial-secret-key-2026',
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 1000 * 60 * 60 * 24 * 30
    }
  })
);

function requireAuth(req, res, next) {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Sessão expirada. Faça login novamente.' });
  }
  next();
}

function requireAdmin(req, res, next) {
  if (!req.session.userId || req.session.role !== 'admin') {
    return res.status(403).json({ error: 'Acesso restrito à administração do Studio Aires.' });
  }
  next();
}

app.get('/api/me', (req, res) => {
  if (!req.session.userId) {
    return res.json({ authenticated: false });
  }

  const user = db.prepare(`
    SELECT id, name, email, role, stamps, reward_available, redeemed_count, created_at
    FROM users WHERE id = ?
  `).get(req.session.userId);

  if (!user) {
    req.session.destroy();
    return res.json({ authenticated: false });
  }

  const history = db.prepare(`
    SELECT action, description, created_at
    FROM visit_logs
    WHERE user_id = ?
    ORDER BY id DESC LIMIT 10
  `).all(user.id);

  res.json({ authenticated: true, user, history });
});

app.post('/api/register', (req, res) => {
  try {
    const { name, email, password } = req.body;

    if (!name || name.trim().length < 3) {
      return res.status(400).json({ error: 'Por favor, informe seu nome completo.' });
    }
    if (!email || !/^
