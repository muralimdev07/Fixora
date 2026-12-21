import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');
const AI_PORT = 8011;

process.env.AI_SERVICE_URL = `http://127.0.0.1:${AI_PORT}`;
process.env.ADMIN_INVITE_CODE = 'RESOLVEAI-E2E-ADMIN';

const { initDatabase, pool } = await import('../src/config/db.js');
const { default: app } = await import('../src/app.js');

async function waitForAiHealth(url, timeoutMs = 45000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/ai/health`);
      if (res.ok) {
        return await res.json();
      }
    } catch {
      // Wait for uvicorn startup
    }
    await new Promise((r) => setTimeout(r, 800));
  }
  throw new Error(`Python AI Service did not respond on ${url}/ai/health within ${timeoutMs}ms`);
}

async function api(baseUrl, routePath, token = null, options = {}) {
  const res = await fetch(`${baseUrl}${routePath}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });
  const body = await res.json();
  return { status: res.status, body };
}

async function main() {
  await initDatabase();

  const pyExe = path.join(ROOT_DIR, 'ai-service', '.venv', 'Scripts', 'python.exe');
  const aiProc = spawn(
    pyExe,
    ['-m', 'uvicorn', 'app.main:app', '--app-dir', 'ai-service', '--host', '127.0.0.1', '--port', String(AI_PORT)],
    {
      cwd: ROOT_DIR,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env },
    }
  );

  let aiLogs = '';
  aiProc.stdout.on('data', (d) => {
    aiLogs += d.toString();
  });
  aiProc.stderr.on('data', (d) => {
    aiLogs += d.toString();
  });

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const nodeBaseUrl = `http://127.0.0.1:${server.address().port}`;

  const createdUserIds = [];
  const createdComplaintIds = [];

  try {
    const health = await waitForAiHealth(`http://127.0.0.1:${AI_PORT}`);
    console.log('[E2E] Python AI Health:', health);
    assert.equal(health.status, 'ok');
    assert.equal(health.database_connected, true);
    assert.ok(health.chromadb_chunks >= 10);

    const ts = Date.now();
    const custReg = await api(nodeBaseUrl, '/api/auth/register', null, {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'E2E Customer',
        email: `e2e.cust.${ts}@resolveai.test`,
        password: 'Password123!',
      }),
    });
    assert.equal(custReg.status, 201);
    createdUserIds.push(custReg.body.user.id);

    const techReg = await api(nodeBaseUrl, '/api/auth/register', null, {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'E2E Technician',
        email: `e2e.tech.${ts}@resolveai.test`,
        password: 'Password123!',
        role: 'technician',
      }),
    });
    assert.equal(techReg.status, 201);
    createdUserIds.push(techReg.body.user.id);

    const adminReg = await api(nodeBaseUrl, '/api/auth/register', null, {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'E2E Admin',
        email: `e2e.admin.${ts}@resolveai.test`,
        password: 'Password123!',
        role: 'admin',
        adminInviteCode: 'RESOLVEAI-E2E-ADMIN',
      }),
    });
    assert.equal(adminReg.status, 201);
    createdUserIds.push(adminReg.body.user.id);

    const custToken = custReg.body.token;
    const techToken = techReg.body.token;
    const adminToken = adminReg.body.token;

    // Step 1: Real customer complaint -> Node -> Python LangGraph 5 agents -> ChromaDB + Gemini -> MySQL
    const first = await api(nodeBaseUrl, '/api/complaints', custToken, {
      method: 'POST',
      body: JSON.stringify({
        applianceType: 'washing_machine',
        brand: 'Samsung',
        model: 'WW70T502',
        description: 'Samsung washer keeps showing 5C error and water will not drain from drum.',
      }),
    });
    assert.equal(first.status, 201);
    createdComplaintIds.push(first.body.ticket.id);
    assert.ok(first.body.ticket.ticketCode.startsWith('RSV-'));
    assert.ok(first.body.aiSummary.ragSources.length >= 1);
    assert.equal(first.body.aiSummary.agentTrace.length, 5);
    console.log('[E2E] Ticket 1 created:', first.body.ticket.ticketCode, 'Status:', first.body.ticket.status, 'RAG sources:', first.body.aiSummary.ragSources.length);

    // Step 2: Repeat complaint -> Agent 2 matches existing MySQL ticket -> Agent 5 escalates!
    const repeat = await api(nodeBaseUrl, '/api/complaints', custToken, {
      method: 'POST',
      body: JSON.stringify({
        applianceType: 'washing_machine',
        brand: 'Samsung',
        model: 'WW70T502',
        description: 'I cleaned the trap but 5C drain error came back again and water stays inside.',
      }),
    });
    assert.equal(repeat.status, 200);
    assert.equal(repeat.body.ticket.id, first.body.ticket.id);
    assert.equal(repeat.body.aiSummary.isRepeatComplaint, true);
    assert.equal(repeat.body.aiSummary.escalated, true);
    assert.equal(repeat.body.ticket.status, 'Escalated');
    console.log('[E2E] Repeat complaint linked & escalated:', repeat.body.ticket.ticketCode, 'repeatCount:', repeat.body.ticket.repeatCount);

    // Step 3: Technician profile + booking + acceptance
    const profRes = await api(nodeBaseUrl, '/api/technicians/me/profile', techToken, {
      method: 'PUT',
      body: JSON.stringify({
        applianceExpertise: ['washing_machine'],
        brandExpertise: ['Samsung'],
        serviceArea: 'E2E Test City',
        isAvailable: true,
      }),
    });
    assert.equal(profRes.status, 200);

    const bookRes = await api(nodeBaseUrl, '/api/technicians/bookings', custToken, {
      method: 'POST',
      body: JSON.stringify({
        complaintId: first.body.ticket.id,
        technicianUserId: techReg.body.user.id,
        preferredDate: 'Tomorrow 11:00 AM',
      }),
    });
    assert.equal(bookRes.status, 201);

    const acceptRes = await api(
      nodeBaseUrl,
      `/api/technicians/bookings/${bookRes.body.booking.id}/status`,
      techToken,
      {
        method: 'PATCH',
        body: JSON.stringify({ status: 'Accepted', technicianNotes: 'En route with drain pump kit.' }),
      }
    );
    assert.equal(acceptRes.status, 200);

    // Step 4: Admin overview + overdue scan
    const overviewRes = await api(nodeBaseUrl, '/api/admin/overview', adminToken);
    assert.equal(overviewRes.status, 200);
    assert.ok(overviewRes.body.metrics.totalComplaints >= 1);

    const scanRes = await api(nodeBaseUrl, '/api/admin/complaints/escalation-scan', adminToken, {
      method: 'POST',
      body: '{}',
    });
    assert.equal(scanRes.status, 200);

    // Step 5: Customer confirmation resolves ticket
    const confirmRes = await api(
      nodeBaseUrl,
      `/api/complaints/${first.body.ticket.id}/confirm-resolution`,
      custToken,
      {
        method: 'POST',
        body: JSON.stringify({ resolved: true, feedback: 'Technician cleared drain pump and tested OK.' }),
      }
    );
    assert.equal(confirmRes.status, 200);
    assert.equal(confirmRes.body.complaint.status, 'Resolved');
    console.log('[E2E] Full real MySQL + ChromaDB + LangGraph + Express lifecycle PASSED!');
  } catch (err) {
    console.error('[E2E FAILED]', err);
    if (aiLogs) console.error('[AI SERVICE LOGS]\n', aiLogs);
    process.exitCode = 1;
  } finally {
    // Cleanup temporary E2E test rows only
    try {
      if (createdComplaintIds.length > 0) {
        const placeholders = createdComplaintIds.map(() => '?').join(',');
        await pool.query(`DELETE FROM technician_bookings WHERE complaint_id IN (${placeholders})`, createdComplaintIds);
        await pool.query(`DELETE FROM complaint_messages WHERE complaint_id IN (${placeholders})`, createdComplaintIds);
        await pool.query(`DELETE FROM complaints WHERE id IN (${placeholders})`, createdComplaintIds);
      }
      if (createdUserIds.length > 0) {
        const placeholders = createdUserIds.map(() => '?').join(',');
        await pool.query(`DELETE FROM technician_profiles WHERE user_id IN (${placeholders})`, createdUserIds);
        await pool.query(`DELETE FROM users WHERE id IN (${placeholders})`, createdUserIds);
      }
    } catch (cleanupErr) {
      console.error('[E2E Cleanup Warning]', cleanupErr.message);
    }

    await pool.end();
    await new Promise((resolve) => server.close(resolve));
    aiProc.kill();
  }
}

main();
