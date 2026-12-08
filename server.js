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
app.use(express.static(path.join(__dirname, 'public')));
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
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Informe um endereço de e-mail válido.' });
    }
    if (!password || password.length < 6) {
      return res.status(400).json({ error: 'A senha deve ter pelo menos 6 caracteres.' });
    }

    const cleanEmail = email.trim().toLowerCase();
    const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
    if (exists) {
      return res.status(409).json({ error: 'Este e-mail já possui cadastro. Tente fazer login.' });
    }

    const hash = bcrypt.hashSync(password, 10);
    const result = db.prepare(`
      INSERT INTO users (name, email, password_hash, role, stamps, reward_available, redeemed_count)
      VALUES (?, ?, ?, 'client', 0, 0, 0)
    `).run(name.trim(), cleanEmail, hash);

    db.prepare(`
      INSERT INTO visit_logs (user_id, action, description)
      VALUES (?, 'CADASTRO', 'Cartão Fidelidade Digital ativado no Studio Aires')
    `).run(result.lastInsertRowid);

    req.session.userId = result.lastInsertRowid;
    req.session.role = 'client';

    res.status(201).json({ message: 'Cadastro realizado com sucesso!' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro interno ao criar conta.' });
  }
});

app.post('/api/login', (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ error: 'Preencha seu e-mail e senha.' });
  }

  const cleanEmail = email.trim().toLowerCase();
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(cleanEmail);

  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: 'E-mail ou senha incorretos.' });
  }

  req.session.userId = user.id;
  req.session.role = user.role;

  res.json({
    message: 'Login realizado com sucesso!',
    role: user.role
  });
});

app.post('/api/logout', (req, res) => {
  req.session.destroy(() => {
    res.json({ message: 'Você saiu da sua conta.' });
  });
});

app.post('/api/forgot-password', (req, res) => {
  const { email } = req.body;
  if (!email) {
    return res.status(400).json({ error: 'Informe o e-mail cadastrado.' });
  }

  const cleanEmail = email.trim().toLowerCase();
  const user = db.prepare('SELECT id, role FROM users WHERE email = ?').get(cleanEmail);

  if (!user || user.role === 'admin') {
    return res.status(404).json({ error: 'Não encontramos uma conta de cliente com este e-mail.' });
  }

  const code = crypto.randomInt(100000, 999999).toString();
  const expires = Date.now() + 15 * 60 * 1000;

  db.prepare('UPDATE users SET reset_code = ?, reset_expires = ? WHERE id = ?').run(code, expires, user.id);

  console.log(`[RESET SENHA] E-mail: ${cleanEmail} | Código: ${code}`);
  res.json({
    message: 'Código de verificação gerado! Use o código abaixo para redefinir sua senha.',
    demoCode: code
  });
});

app.post('/api/reset-password', (req, res) => {
  const { email, code, newPassword } = req.body;
  if (!email || !code || !newPassword) {
    return res.status(400).json({ error: 'Preencha todos os campos.' });
  }
  if (newPassword.length < 6) {
    return res.status(400).json({ error: 'A nova senha deve ter no mínimo 6 caracteres.' });
  }

  const cleanEmail = email.trim().toLowerCase();
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(cleanEmail);

  if (!user || user.reset_code !== code.trim() || Date.now() > user.reset_expires) {
    return res.status(400).json({ error: 'Código inválido ou expirado. Solicite um novo.' });
  }

  const hash = bcrypt.hashSync(newPassword, 10);
  db.prepare(`
    UPDATE users SET password_hash = ?, reset_code = NULL, reset_expires = NULL WHERE id = ?
  `).run(hash, user.id);

  res.json({ message: 'Senha redefinida com sucesso! Já pode entrar.' });
});

app.get('/api/admin/clients', requireAdmin, (req, res) => {
  const search = (req.query.search || '').trim();
  let clients;

  if (search) {
    clients = db.prepare(`
      SELECT id, name, email, stamps, reward_available, redeemed_count, created_at
      FROM users
      WHERE role = 'client' AND (name LIKE ? OR email LIKE ?)
      ORDER BY reward_available DESC, stamps DESC, name ASC
    `).all(`%${search}%`, `%${search}%`);
  } else {
    clients = db.prepare(`
      SELECT id, name, email, stamps, reward_available, redeemed_count, created_at
      FROM users
      WHERE role = 'client'
      ORDER BY reward_available DESC, stamps DESC, name ASC
    `).all();
  }

  res.json({ clients });
});

app.post('/api/admin/clients/:id/add-stamp', requireAdmin, (req, res) => {
  const clientId = Number(req.params.id);
  const client = db.prepare("SELECT * FROM users WHERE id = ? AND role = 'client'").get(clientId);

  if (!client) {
    return res.status(404).json({ error: 'Cliente não encontrada.' });
  }
  if (client.reward_available === 1 || client.stamps >= 6) {
    return res.status(400).json({
      error: 'Esta cliente já completou os 6 selos e possui 15% de desconto pendente de uso.'
    });
  }

  const newStamps = client.stamps + 1;
  const completed = newStamps === 6 ? 1 : 0;

  db.prepare(`
    UPDATE users SET stamps = ?, reward_available = ? WHERE id = ?
  `).run(newStamps, completed, clientId);

  const logDesc = completed
    ? '6ª visita concluída! Desconto de 15% desbloqueado.'
    : `Visita ${newStamps}/6 registrada no cartão fidelidade.`;

  db.prepare(`
    INSERT INTO visit_logs (user_id, action, description)
    VALUES (?, 'VISITA_ADICIONADA', ?)
  `).run(clientId, logDesc);

  res.json({ message: logDesc });
});

app.post('/api/admin/clients/:id/remove-stamp', requireAdmin, (req, res) => {
  const clientId = Number(req.params.id);
  const client = db.prepare("SELECT * FROM users WHERE id = ? AND role = 'client'").get(clientId);

  if (!client) {
    return res.status(404).json({ error: 'Cliente não encontrada.' });
  }
  if (client.stamps <= 0) {
    return res.status(400).json({ error: 'A cliente ainda não possui visitas marcadas neste ciclo.' });
  }

  const newStamps = client.stamps - 1;

  db.prepare(`
    UPDATE users SET stamps = ?, reward_available = 0 WHERE id = ?
  `).run(newStamps, clientId);

  db.prepare(`
    INSERT INTO visit_logs (user_id, action, description)
    VALUES (?, 'VISITA_REMOVIDA', ?)
  `).run(clientId, `Ajuste administrativo: marcação revertida (saldo atual: ${newStamps}/6).`);

  res.json({ message: 'Última marcação removida com sucesso.' });
});

app.post('/api/admin/clients/:id/redeem', requireAdmin, (req, res) => {
  const clientId = Number(req.params.id);
  const client = db.prepare("SELECT * FROM users WHERE id = ? AND role = 'client'").get(clientId);

  if (!client) {
    return res.status(404).json({ error: 'Cliente não encontrada.' });
  }
  if (client.reward_available !== 1) {
    return res.status(400).json({ error: 'Esta cliente ainda não completou os 6 selos para resgate.' });
  }

  const newRedeemedCount = client.redeemed_count + 1;

  db.prepare(`
    UPDATE users
    SET stamps = 0, reward_available = 0, redeemed_count = ?
    WHERE id = ?
  `).run(newRedeemedCount, clientId);

  db.prepare(`
    INSERT INTO visit_logs (user_id, action, description)
    VALUES (?, 'DESCONTO_UTILIZADO', ?)
  `).run(
    clientId,
    `Desconto de 15% utilizado (${newRedeemedCount}º ciclo concluído). Novo cartão iniciado!`
  );

  res.json({ message: 'Desconto de 15% marcado como utilizado e novo ciclo iniciado!' });
});

app.listen(PORT, () => {
  console.log(`✨ Studio Aires Fidelidade rodando em http://localhost:${PORT}`);
});