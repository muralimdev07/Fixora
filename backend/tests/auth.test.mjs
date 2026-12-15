import assert from 'node:assert/strict';
import http from 'node:http';
import test, { after, before, mock } from 'node:test';

// Set test JWT secret before importing app/env
process.env.JWT_SECRET = 'test-jwt-secret-for-unit-verification-only-32chars';
process.env.DB_HOST = '127.0.0.1';
process.env.DB_USER = 'root';
process.env.DB_NAME = 'fixora_ai_db';

const { pool } = await import('../src/config/db.js');
const { default: app } = await import('../src/app.js');

const inMemoryUsers = [];
let nextId = 1;

mock.method(pool, 'query', async (sql, params = []) => {
  const normalized = sql.replace(/\s+/g, ' ').trim();

  if (normalized === 'SELECT 1') {
    return [[{ 1: 1 }]];
  }

  if (normalized.startsWith('SELECT id FROM users WHERE email = ?')) {
    const email = params[0];
    const match = inMemoryUsers.filter((u) => u.email === email).map((u) => ({ id: u.id }));
    return [match];
  }

  if (normalized.startsWith('INSERT INTO users')) {
    const [full_name, email, password_hash, role = 'customer'] = params;
    const now = new Date().toISOString();
    const record = {
      id: nextId++,
      full_name,
      email,
      password_hash,
      role,
      created_at: now,
      updated_at: now,
    };
    inMemoryUsers.push(record);
    return [{ insertId: record.id }];
  }

  if (normalized.includes('FROM users WHERE id = ?')) {
    const id = Number(params[0]);
    const match = inMemoryUsers.filter((u) => u.id === id);
    return [match];
  }

  if (normalized.includes('FROM users WHERE email = ?')) {
    const email = params[0];
    const match = inMemoryUsers.filter((u) => u.email === email);
    return [match];
  }

  throw new Error(`Unexpected SQL in test mock: ${normalized}`);
});

let server;
let baseUrl;

before(async () => {
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

async function api(path, options = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const body = await res.json();
  return { status: res.status, body };
}

test('register -> duplicate rejection -> login -> invalid password -> /api/auth/me', async () => {
  // Invalid validation check
  const invalidReg = await api('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ fullName: 'A', email: 'bad', password: '123' }),
  });
  assert.equal(invalidReg.status, 400);

  // Valid register
  const reg = await api('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      fullName: 'Priya Nair',
      email: 'Priya@Example.com',
      password: 'Password123!',
    }),
  });
  assert.equal(reg.status, 201);
  assert.equal(reg.body.user.email, 'priya@example.com');
  assert.equal(reg.body.user.fullName, 'Priya Nair');
  assert.equal('password_hash' in reg.body.user, false);
  assert.ok(reg.body.token);

  // Duplicate email
  const dup = await api('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      fullName: 'Priya Nair',
      email: 'priya@example.com',
      password: 'Password123!',
    }),
  });
  assert.equal(dup.status, 409);

  // Incorrect password
  const badLogin = await api('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      email: 'priya@example.com',
      password: 'WrongPassword!',
    }),
  });
  assert.equal(badLogin.status, 401);

  // Valid login
  const login = await api('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      email: 'priya@example.com',
      password: 'Password123!',
      rememberMe: true,
    }),
  });
  assert.equal(login.status, 200);
  assert.equal('password_hash' in login.body.user, false);
  assert.ok(login.body.token);

  // Protected /api/auth/me valid token
  const me = await api('/api/auth/me', {
    headers: { Authorization: `Bearer ${login.body.token}` },
  });
  assert.equal(me.status, 200);
  assert.equal(me.body.user.email, 'priya@example.com');
  assert.equal('password_hash' in me.body.user, false);

  // Protected /api/auth/me invalid token
  const badMe = await api('/api/auth/me', {
    headers: { Authorization: 'Bearer not-a-valid-jwt' },
  });
  assert.equal(badMe.status, 401);
});
