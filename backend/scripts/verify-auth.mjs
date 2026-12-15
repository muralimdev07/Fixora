/**
 * End-to-end verification script for a running FIXORA AI backend + MySQL instance.
 * Usage:
 *   1. Configure backend/.env with your local MySQL fixora_ai_db credentials.
 *   2. Start the backend server: npm run start:backend
 *   3. Run: node backend/scripts/verify-auth.mjs
 */

const BASE_URL = (process.env.API_URL || 'http://127.0.0.1:5000').replace(/\/+$/, '');

function assert(condition, message) {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

async function request(path, options = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

async function run() {
  const testEmail = `verify.${Date.now()}@fixora.test`;
  const testPassword = 'TestPassword123!';

  console.log(`Testing FIXORA AI Backend at ${BASE_URL}`);

  // 1. Health & MySQL connectivity
  const health = await request('/api/health');
  assert(health.status === 200 && health.body.database === 'connected', 'Health/MySQL check failed');
  console.log('✓ 1. Health & MySQL connection succeeded');

  // 2. Register new account
  const reg = await request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      fullName: 'Fixora Verify User',
      email: testEmail,
      password: testPassword,
    }),
  });
  assert(reg.status === 201 && reg.body.token && reg.body.user?.email === testEmail, 'Register failed');
  assert(!('password_hash' in reg.body.user), 'password_hash leaked in register response');
  console.log(`✓ 2. Registered new user (${testEmail}) in MySQL`);

  // 3. Duplicate email rejection
  const dup = await request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      fullName: 'Fixora Verify User',
      email: testEmail,
      password: testPassword,
    }),
  });
  assert(dup.status === 409, `Expected 409 on duplicate email, got ${dup.status}`);
  console.log('✓ 3. Duplicate email rejected with 409');

  // 4. Login with valid credentials
  const login = await request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      email: testEmail,
      password: testPassword,
      rememberMe: true,
    }),
  });
  assert(login.status === 200 && login.body.token, 'Login failed');
  assert(!('password_hash' in login.body.user), 'password_hash leaked in login response');
  console.log('✓ 4. Login succeeded and returned JWT');

  // 5. Reject incorrect password
  const badLogin = await request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      email: testEmail,
      password: 'WrongPassword999!',
    }),
  });
  assert(badLogin.status === 401, `Expected 401 on bad password, got ${badLogin.status}`);
  console.log('✓ 5. Incorrect password rejected with 401');

  // 6. Verify protected /api/auth/me with valid JWT
  const me = await request('/api/auth/me', {
    headers: { Authorization: `Bearer ${login.body.token}` },
  });
  assert(me.status === 200 && me.body.user?.email === testEmail, '/api/auth/me failed');
  assert(!('password_hash' in me.body.user), 'password_hash leaked in /api/auth/me');
  console.log('✓ 6. GET /api/auth/me verified JWT and returned profile');

  // 7. Reject invalid JWT
  const badMe = await request('/api/auth/me', {
    headers: { Authorization: 'Bearer invalid.jwt.token' },
  });
  assert(badMe.status === 401, `Expected 401 on invalid token, got ${badMe.status}`);
  console.log('✓ 7. Invalid JWT rejected with 401');

  console.log('\nAll backend verification checks passed.');
}

run().catch((err) => {
  console.error('\nVerification failed:', err.message);
  process.exit(1);
});
