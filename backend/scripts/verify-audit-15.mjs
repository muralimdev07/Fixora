import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');
const AI_PORT = 8014;

process.env.AI_SERVICE_URL = `http://127.0.0.1:${AI_PORT}`;
process.env.ADMIN_INVITE_CODE = 'RESOLVEAI-AUDIT-ADMIN';

const { initDatabase, pool } = await import('../src/config/db.js');
const { default: app } = await import('../src/app.js');

async function waitForAiHealth(url, timeoutMs = 45000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/ai/health`);
      if (res.ok) return await res.json();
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

async function startNodeServer() {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, baseUrl: `http://127.0.0.1:${server.address().port}` };
}

async function main() {
  await initDatabase();

  const pyExe = path.join(ROOT_DIR, 'ai-service', '.venv', 'Scripts', 'python.exe');
  const aiProc = spawn(
    pyExe,
    ['-m', 'uvicorn', 'app.main:app', '--app-dir', 'ai-service', '--host', '127.0.0.1', '--port', String(AI_PORT)],
    { cwd: ROOT_DIR, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env } }
  );

  let aiLogs = '';
  aiProc.stdout.on('data', (d) => (aiLogs += d.toString()));
  aiProc.stderr.on('data', (d) => (aiLogs += d.toString()));

  let { server, baseUrl } = await startNodeServer();

  const createdUserIds = [];
  const createdComplaintIds = [];

  try {
    const health = await waitForAiHealth(`http://127.0.0.1:${AI_PORT}`);
    assert.equal(health.status, 'ok');
    assert.equal(health.database_connected, true);

    const ts = Date.now();
    const custAEmail = `audit.custA.${ts}@resolveai.test`;
    const custBEmail = `audit.custB.${ts}@resolveai.test`;
    const techEmail = `audit.tech.${ts}@resolveai.test`;
    const adminEmail = `audit.admin.${ts}@resolveai.test`;

    const custAReg = await api(baseUrl, '/api/auth/customer/register', null, {
      method: 'POST',
      body: JSON.stringify({ fullName: 'Audit Customer A', email: custAEmail, phone: '+91 9811111111', password: 'Password123!' }),
    });
    assert.equal(custAReg.status, 201);
    createdUserIds.push(custAReg.body.user.id);

    const custBReg = await api(baseUrl, '/api/auth/customer/register', null, {
      method: 'POST',
      body: JSON.stringify({ fullName: 'Audit Customer B', email: custBEmail, phone: '+91 9822222222', password: 'Password123!' }),
    });
    assert.equal(custBReg.status, 201);
    createdUserIds.push(custBReg.body.user.id);

    const techReg = await api(baseUrl, '/api/auth/technician/register', null, {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Audit Tech',
        email: techEmail,
        phone: '+91 9833333333',
        password: 'Password123!',
        applianceExpertise: ['washing_machine', 'refrigerator'],
        brandExpertise: ['Samsung', 'Whirlpool'],
        serviceArea: 'Audit Central',
      }),
    });
    assert.equal(techReg.status, 201);
    createdUserIds.push(techReg.body.user.id);

    const adminReg = await api(baseUrl, '/api/auth/register', null, {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Audit Admin',
        email: adminEmail,
        password: 'Password123!',
        role: 'admin',
        adminInviteCode: 'RESOLVEAI-AUDIT-ADMIN',
      }),
    });
    assert.equal(adminReg.status, 201);
    createdUserIds.push(adminReg.body.user.id);

    let tokenA = custAReg.body.token;
    const tokenB = custBReg.body.token;
    const techToken = techReg.body.token;
    const adminToken = adminReg.body.token;

    // 1. Same active complaint submitted twice -> no duplicate ticket created
    const s1a = await api(baseUrl, '/api/complaints', tokenA, {
      method: 'POST',
      body: JSON.stringify({
        applianceType: 'washing_machine',
        brand: 'Samsung',
        model: 'WW70',
        description: 'Samsung WW70 washer displays error code 5C and water is not draining.',
      }),
    });
    assert.equal(s1a.status, 201);
    const id1 = s1a.body.ticket.id;
    createdComplaintIds.push(id1);

    const s1b = await api(baseUrl, '/api/complaints', tokenA, {
      method: 'POST',
      body: JSON.stringify({
        applianceType: 'washing_machine',
        brand: 'Samsung',
        model: 'WW70',
        description: 'Samsung WW70 washer displays error code 5C and water is not draining.',
      }),
    });
    assert.equal(s1b.status, 200);
    assert.equal(s1b.body.ticket.id, id1);
    assert.equal(s1b.body.aiSummary.ticketAction, 'update_existing_ticket');
    console.log('[Scenario 1 PASS] Active duplicate prevented, reused ticket:', s1b.body.ticket.ticketCode);

    // 13. New complaint appears in profile/list immediately after persistence
    const listNow = await api(baseUrl, '/api/complaints', tokenA);
    assert.equal(listNow.status, 200);
    assert.ok(listNow.body.complaints.some((c) => c.id === id1));
    console.log('[Scenario 13 PASS] Complaint immediately visible in persisted customer history.');

    // Book technician and record remarks, then resolve id1 -> test Scenario 2 & 12
    const bookRes = await api(baseUrl, '/api/technicians/bookings', tokenA, {
      method: 'POST',
      body: JSON.stringify({ complaintId: id1, technicianUserId: techReg.body.user.id, preferredDate: 'Tomorrow 10 AM' }),
    });
    assert.equal(bookRes.status, 201);
    await api(baseUrl, `/api/technicians/bookings/${bookRes.body.booking.id}/status`, techToken, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'Completed', technicianNotes: 'Cleaned drain filter and tested spin.' }),
    });
    const resolved1 = await api(baseUrl, `/api/complaints/${id1}/confirm-resolution`, tokenA, {
      method: 'POST',
      body: JSON.stringify({ resolved: true, feedback: 'Working after drain filter cleaning' }),
    });
    assert.equal(resolved1.status, 200);
    assert.equal(resolved1.body.complaint.status, 'Resolved');

    // 2 & 12. Same resolved complaint submitted again -> creates new linked ticket + carries prior solution & tech remarks
    const s2 = await api(baseUrl, '/api/complaints', tokenA, {
      method: 'POST',
      body: JSON.stringify({
        applianceType: 'washing_machine',
        brand: 'Samsung',
        model: 'WW70',
        description: 'Samsung WW70 washer error 5C returned again and water is not draining.',
      }),
    });
    assert.equal(s2.status, 201);
    const id2 = s2.body.ticket.id;
    createdComplaintIds.push(id2);
    assert.notEqual(id2, id1);
    assert.equal(s2.body.aiSummary.historyRelationship, 'repeated_after_resolution');
    assert.equal(s2.body.ticket.parentTicketId, id1);
    assert.equal(s2.body.ticket.parentTicketCode, s1a.body.ticket.ticketCode);
    assert.ok(s2.body.aiSummary.matchedTechnicianRemarks?.includes('Cleaned drain filter'));
    console.log('[Scenario 2 & 12 PASS] Resolved recurring complaint linked via parentTicketId:', s2.body.ticket.ticketCode, '->', s1a.body.ticket.ticketCode);

    // 3. Same appliance with completely different problem -> creates new unrelated ticket
    const s3 = await api(baseUrl, '/api/complaints', tokenA, {
      method: 'POST',
      body: JSON.stringify({
        applianceType: 'washing_machine',
        brand: 'Samsung',
        model: 'WW70',
        description: 'Samsung WW70 door latch handle physically snapped and will not shut.',
      }),
    });
    assert.equal(s3.status, 201);
    createdComplaintIds.push(s3.body.ticket.id);
    assert.equal(s3.body.aiSummary.historyRelationship, 'unrelated_history');
    console.log('[Scenario 3 PASS] Same appliance different issue created separate ticket:', s3.body.ticket.ticketCode);

    // 4. Same symptoms on different appliance -> separate ticket
    const s4 = await api(baseUrl, '/api/complaints', tokenA, {
      method: 'POST',
      body: JSON.stringify({
        applianceType: 'refrigerator',
        brand: 'Samsung',
        model: 'RT28',
        description: 'Samsung refrigerator is leaking water inside drawer onto the floor.',
      }),
    });
    assert.equal(s4.status, 201);
    createdComplaintIds.push(s4.body.ticket.id);
    assert.equal(s4.body.aiSummary.historyRelationship, 'unrelated_history');
    console.log('[Scenario 4 PASS] Different appliance isolated:', s4.body.ticket.ticketCode);

    // 5 & 11. Similar complaint from Customer B -> isolated history & cross-customer 403
    const s5 = await api(baseUrl, '/api/complaints', tokenB, {
      method: 'POST',
      body: JSON.stringify({
        applianceType: 'washing_machine',
        brand: 'Samsung',
        model: 'WW70',
        description: 'Samsung WW70 washer displays error code 5C and water is not draining.',
      }),
    });
    assert.equal(s5.status, 201);
    createdComplaintIds.push(s5.body.ticket.id);
    assert.equal(s5.body.aiSummary.historyRelationship, 'no_previous_complaint');

    const crossList = await api(baseUrl, '/api/complaints', tokenB);
    assert.equal(crossList.body.complaints.some((c) => c.userId === custAReg.body.user.id), false);
    const crossDetail = await api(baseUrl, `/api/complaints/${id1}`, tokenB);
    assert.equal(crossDetail.status, 403);
    console.log('[Scenario 5 & 11 PASS] Customer A vs Customer B strictly isolated.');

    // 6. Repeated complaint with changed error code on active ticket
    const s6base = await api(baseUrl, '/api/complaints', tokenB, {
      method: 'POST',
      body: JSON.stringify({
        applianceType: 'washing_machine',
        brand: 'LG',
        model: 'FH4',
        description: 'LG FH4 washer is not draining water with OE error code.',
      }),
    });
    assert.equal(s6base.status, 201);
    createdComplaintIds.push(s6base.body.ticket.id);

    const s6changed = await api(baseUrl, '/api/complaints', tokenB, {
      method: 'POST',
      body: JSON.stringify({
        applianceType: 'washing_machine',
        brand: 'LG',
        model: 'FH4',
        description: 'LG FH4 washer still not draining water and now showing 5E instead of OE.',
      }),
    });
    assert.equal(s6changed.status, 200);
    assert.equal(s6changed.body.ticket.id, s6base.body.ticket.id);
    console.log('[Scenario 6 PASS] Changed error code matched existing active fault:', s6changed.body.ticket.ticketCode);

    // 7. Previous ticket with no recorded solution in MySQL
    const [insRes] = await pool.query(
      `INSERT INTO complaints (ticket_code, user_id, appliance_type, brand, model, complaint_category, issue_summary, issue_signature, description, priority, safety_risk, status, repeat_count, ai_solution_summary, resolved_at)
       VALUES (?, ?, 'refrigerator', 'Whirlpool', 'IF265', 'cooling_or_frost_issue', 'Whirlpool IF265 not cooling', 'cooling_or_frost_issue:cooling', 'Whirlpool IF265 refrigerator not cooling', 'high', 'low', 'Resolved', 1, NULL, NOW())`,
      [`RSV-NOSOL-${ts % 10000}`, custBReg.body.user.id]
    );
    const noSolId = Number(insRes.insertId);
    createdComplaintIds.push(noSolId);

    const s7 = await api(baseUrl, '/api/complaints', tokenB, {
      method: 'POST',
      body: JSON.stringify({
        applianceType: 'refrigerator',
        brand: 'Whirlpool',
        model: 'IF265',
        description: 'Whirlpool IF265 refrigerator is still not cooling again after reset.',
      }),
    });
    assert.equal(s7.status, 201);
    createdComplaintIds.push(s7.body.ticket.id);
    assert.equal(s7.body.ticket.parentTicketId, noSolId);
    assert.equal(s7.body.aiSummary.matchedPreviousSolution, null);
    console.log('[Scenario 7 PASS] Prior ticket with NULL solution handled cleanly:', s7.body.ticket.ticketCode);

    // 8. Multiple historical complaints for Customer A
    const custAHist = await api(baseUrl, '/api/complaints', tokenA);
    assert.ok(custAHist.body.complaints.length >= 4);
    console.log('[Scenario 8 PASS] Multiple historical complaints persisted & listed:', custAHist.body.complaints.length);

    // 14 & 15. Agent 3 rejects mismatched KB (Whirlpool WM466) & Agent 4/5 preserve escalation state
    const s14 = await api(baseUrl, '/api/complaints', tokenA, {
      method: 'POST',
      body: JSON.stringify({
        applianceType: 'washing_machine',
        brand: 'Whirlpool',
        model: 'WM466',
        description: 'Whirlpool WM466 washing machine drum will not spin during wash.',
      }),
    });
    assert.equal(s14.status, 201);
    createdComplaintIds.push(s14.body.ticket.id);
    assert.equal(s14.body.aiSummary.ragSources.length, 0);
    assert.ok(s14.body.aiSummary.rejectedMismatchedSources.length >= 1);
    assert.equal(s14.body.aiSummary.escalated, true);
    assert.equal(s14.body.ticket.status, 'Escalated');
    assert.equal(s14.body.aiSummary.customerConfirmationStatus, 'not_requested');
    console.log('[Scenario 14 & 15 PASS] Wrong-brand KB rejected & consistent Escalated state persisted:', s14.body.ticket.ticketCode);

    // 9. Logout & Login -> persisted history & linked references intact
    tokenA = null;
    const relogin = await api(baseUrl, '/api/auth/customer/login', null, {
      method: 'POST',
      body: JSON.stringify({ email: custAEmail, password: 'Password123!' }),
    });
    assert.equal(relogin.status, 200);
    tokenA = relogin.body.token;
    const afterLoginList = await api(baseUrl, '/api/complaints', tokenA);
    assert.ok(afterLoginList.body.complaints.some((c) => c.id === id2 && c.parentTicketId === id1));
    console.log('[Scenario 9 PASS] Persisted history verified after logout/login.');

    // 10. Server restart simulation -> closes Express server, starts fresh Express server, verifies MySQL persistence
    await new Promise((resolve) => server.close(resolve));
    const restarted = await startNodeServer();
    server = restarted.server;
    baseUrl = restarted.baseUrl;

    const afterRestartDetail = await api(baseUrl, `/api/complaints/${id2}`, tokenA);
    assert.equal(afterRestartDetail.status, 200);
    assert.equal(afterRestartDetail.body.complaint.parentTicketCode, s1a.body.ticket.ticketCode);
    assert.ok(afterRestartDetail.body.complaint.agent2Summary?.relationship === 'repeated_after_resolution');

    const adminOverview = await api(baseUrl, '/api/admin/complaints', adminToken);
    assert.equal(adminOverview.status, 200);
    assert.ok(adminOverview.body.complaints.some((c) => c.id === id2 && c.parentTicketCode === s1a.body.ticket.ticketCode));
    console.log('[Scenario 10 PASS] Ticket history & Agent 2 linkage verified after full server restart & in Web Admin API.');

    console.log('\nALL 15 MANDATORY AUDIT SCENARIOS PASSED AGAINST LIVE MYSQL + CHROMADB + GEMINI + LANGGRAPH + EXPRESS!');
  } catch (err) {
    console.error('[AUDIT 15 FAILED]', err);
    if (aiLogs) console.error('[AI SERVICE LOGS]\n', aiLogs);
    process.exitCode = 1;
  } finally {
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
      console.error('[Audit Cleanup Warning]', cleanupErr.message);
    }

    await pool.end();
    await new Promise((resolve) => server.close(resolve));
    aiProc.kill();
  }
}

main();
