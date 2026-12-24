import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');
const AI_PORT = 8012;

process.env.AI_SERVICE_URL = `http://127.0.0.1:${AI_PORT}`;
process.env.ADMIN_INVITE_CODE = 'RESOLVEAI-E2E-ADMIN';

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
    console.log('[E2E Health]', health);
    assert.equal(health.status, 'ok');
    assert.equal(health.database_connected, true);
    assert.equal(health.gemini_configured, true);
    assert.ok(health.chromadb_chunks >= 10);

    const ts = Date.now();
    const custReg = await api(nodeBaseUrl, '/api/auth/customer/register', null, {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'E2E Customer',
        email: `e2e.cust.${ts}@resolveai.test`,
        phone: '+91 9876543210',
        password: 'Password123!',
      }),
    });
    assert.equal(custReg.status, 201);
    assert.equal(custReg.body.user.role, 'customer');
    createdUserIds.push(custReg.body.user.id);

    const techReg = await api(nodeBaseUrl, '/api/auth/technician/register', null, {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'E2E Technician',
        email: `e2e.tech.${ts}@resolveai.test`,
        phone: '+91 9123456789',
        password: 'Password123!',
        applianceExpertise: ['washing_machine', 'refrigerator'],
        brandExpertise: ['Samsung', 'Whirlpool'],
        serviceArea: 'E2E Service Zone',
      }),
    });
    assert.equal(techReg.status, 201);
    assert.equal(techReg.body.user.role, 'technician');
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

    // 1 + 4: New customer complaint + Relevant RAG knowledge retrieval
    const t1Res = await api(nodeBaseUrl, '/api/complaints', custToken, {
      method: 'POST',
      body: JSON.stringify({
        applianceType: 'washing_machine',
        brand: 'Samsung',
        model: 'EcoBubble WW70',
        description: 'Samsung washing machine is showing error code 5C and water is not draining.',
      }),
    });
    assert.equal(t1Res.status, 201);
    const t1Id = t1Res.body.ticket.id;
    createdComplaintIds.push(t1Id);
    assert.ok(t1Res.body.ticket.ticketCode.startsWith('RSV-'));
    assert.ok(t1Res.body.aiSummary.ragSources.length >= 1);
    assert.equal(t1Res.body.aiSummary.agentTrace.length, 5);
    assert.ok(t1Res.body.aiSummary.agentTrace.every((s) => s.agent && s.status && s.summary && (s.result || s.decision)));
    console.log('[Scenario 1 & 4 PASS] New ticket + RAG sources:', t1Res.body.ticket.ticketCode);

    // 2: Existing unresolved complaint from same customer -> links existing ticket + escalates
    const repeatRes = await api(nodeBaseUrl, '/api/complaints', custToken, {
      method: 'POST',
      body: JSON.stringify({
        applianceType: 'washing_machine',
        brand: 'Samsung',
        model: 'EcoBubble WW70',
        description: 'Cleaned the drain trap already, but error 5C returned again and water will not drain.',
      }),
    });
    assert.equal(repeatRes.status, 200);
    assert.equal(repeatRes.body.ticket.id, t1Id);
    assert.equal(repeatRes.body.aiSummary.isRepeatComplaint, true);
    assert.equal(repeatRes.body.ticket.repeatCount, 2);
    assert.equal(repeatRes.body.ticket.status, 'Escalated');
    console.log('[Scenario 2 PASS] Repeat complaint linked & escalated:', repeatRes.body.ticket.ticketCode);

    // 3: Different complaint from same customer -> creates separate ticket
    const t2Res = await api(nodeBaseUrl, '/api/complaints', custToken, {
      method: 'POST',
      body: JSON.stringify({
        applianceType: 'refrigerator',
        brand: 'Whirlpool',
        model: 'IntelliFresh 265L',
        description: 'Whirlpool refrigerator has water leaking inside crisper drawer and floor.',
      }),
    });
    assert.equal(t2Res.status, 201);
    const t2Id = t2Res.body.ticket.id;
    createdComplaintIds.push(t2Id);
    assert.notEqual(t2Id, t1Id);
    console.log('[Scenario 3 PASS] Different complaint created new ticket:', t2Res.body.ticket.ticketCode);

    // 5: No relevant knowledge found -> refuses invention & escalates
    const noKbRes = await api(nodeBaseUrl, '/api/complaints', custToken, {
      method: 'POST',
      body: JSON.stringify({
        applianceType: 'other_appliance',
        brand: 'Other',
        model: 'Kiln-X99',
        description: 'Industrial ceramic kiln thermocouple controller flashing X99.',
      }),
    });
    assert.equal(noKbRes.status, 201);
    createdComplaintIds.push(noKbRes.body.ticket.id);
    assert.equal(noKbRes.body.aiSummary.ragSources.length, 0);
    assert.equal(noKbRes.body.aiSummary.escalated, true);
    assert.equal(noKbRes.body.ticket.status, 'Escalated');
    console.log('[Scenario 5 PASS] No matching KB escalated safely:', noKbRes.body.ticket.ticketCode);

    // 6: Safety-related complaint escalation
    const safetyRes = await api(nodeBaseUrl, '/api/complaints', custToken, {
      method: 'POST',
      body: JSON.stringify({
        applianceType: 'microwave',
        brand: 'LG',
        description: 'Microwave is sparking inside with smoke and a strong burning smell!',
      }),
    });
    assert.equal(safetyRes.status, 201);
    createdComplaintIds.push(safetyRes.body.ticket.id);
    assert.equal(safetyRes.body.aiSummary.safetyRisk, 'critical');
    assert.equal(safetyRes.body.aiSummary.escalated, true);
    assert.match(safetyRes.body.aiSummary.solutionText, /STOP USE IMMEDIATELY/i);
    console.log('[Scenario 6 PASS] Safety complaint escalated:', safetyRes.body.ticket.ticketCode);

    // 7: Ticket creation & tracking
    const listCust = await api(nodeBaseUrl, '/api/complaints', custToken);
    assert.equal(listCust.status, 200);
    assert.equal(listCust.body.complaints.length, 4);
    const detailT2 = await api(nodeBaseUrl, `/api/complaints/${t2Id}`, custToken);
    assert.equal(detailT2.status, 200);
    assert.ok(detailT2.body.complaint.messages.length >= 2);
    console.log('[Scenario 7 PASS] Customer ticket tracking & detail verified.');

    // 8: Customer confirms resolution on t1
    const confirmT1 = await api(
      nodeBaseUrl,
      `/api/complaints/${t1Id}/confirm-resolution`,
      custToken,
      {
        method: 'POST',
        body: JSON.stringify({ resolved: true, feedback: 'Problem solved cleanly.' }),
      }
    );
    assert.equal(confirmT1.status, 200);
    assert.equal(confirmT1.body.complaint.status, 'Resolved');
    console.log('[Scenario 8 PASS] Customer confirmation marked ticket Resolved.');

    // 9: Customer rejects suggested solution + sends follow-up on t2
    const rejectT2 = await api(
      nodeBaseUrl,
      `/api/complaints/${t2Id}/confirm-resolution`,
      custToken,
      {
        method: 'POST',
        body: JSON.stringify({ resolved: false, feedback: 'Leak resumed overnight.' }),
      }
    );
    assert.equal(rejectT2.status, 200);
    assert.equal(rejectT2.body.complaint.status, 'Escalated');

    const followupT2 = await api(nodeBaseUrl, `/api/complaints/${t2Id}/messages`, custToken, {
      method: 'POST',
      body: JSON.stringify({ message: 'Can a technician inspect the rear drain pan?' }),
    });
    assert.equal(followupT2.status, 200);
    console.log('[Scenario 9 PASS] Solution rejection escalated + follow-up saved.');

    // 10: Technician discovery, booking & service progress updates
    const techsRes = await api(
      nodeBaseUrl,
      '/api/technicians?applianceType=refrigerator&brand=Whirlpool',
      custToken
    );
    assert.equal(techsRes.status, 200);
    assert.ok(techsRes.body.technicians.some((t) => t.userId === techReg.body.user.id));

    const bookRes = await api(nodeBaseUrl, '/api/technicians/bookings', custToken, {
      method: 'POST',
      body: JSON.stringify({
        complaintId: t2Id,
        technicianUserId: techReg.body.user.id,
        preferredDate: '2026-12-22 10:00 AM',
        customerNotes: 'Apartment 4B',
      }),
    });
    assert.equal(bookRes.status, 201);
    const bookingId = bookRes.body.booking.id;

    for (const nextState of ['Accepted', 'In Service', 'Completed']) {
      const upd = await api(
        nodeBaseUrl,
        `/api/technicians/bookings/${bookingId}/status`,
        techToken,
        {
          method: 'PATCH',
          body: JSON.stringify({ status: nextState, technicianNotes: `Marked ${nextState}` }),
        }
      );
      assert.equal(upd.status, 200);
      assert.equal(upd.body.booking.status, nextState);
    }

    const detailAfterBooking = await api(nodeBaseUrl, `/api/complaints/${t2Id}`, custToken);
    assert.equal(detailAfterBooking.body.latestBooking.status, 'Completed');
    assert.equal(detailAfterBooking.body.complaint.status, 'Awaiting Customer Confirmation');
    console.log('[Scenario 10 PASS] Technician booking -> Accepted -> In Service -> Completed -> Awaiting Customer Confirmation.');

    // 11: Admin escalation visibility & escalation scan
    const overviewRes = await api(nodeBaseUrl, '/api/admin/overview', adminToken);
    assert.equal(overviewRes.status, 200);
    assert.ok(overviewRes.body.metrics.escalatedCount >= 2);

    const escList = await api(nodeBaseUrl, '/api/admin/complaints?status=Escalated', adminToken);
    assert.equal(escList.status, 200);
    assert.ok(escList.body.complaints.some((c) => c.id === safetyRes.body.ticket.id && c.agentTrace.length === 5));

    const scanRes = await api(nodeBaseUrl, '/api/admin/complaints/escalation-scan', adminToken, {
      method: 'POST',
      body: '{}',
    });
    assert.equal(scanRes.status, 200);
    const kbRes = await api(nodeBaseUrl, '/api/admin/knowledge', adminToken);
    assert.equal(kbRes.status, 200);
    assert.ok(kbRes.body.documents.length >= 10);
    console.log('[Scenario 11 PASS] Admin escalated queue, agent trace, scan & KB verified.');

    // 12: Role-based API access & cross-mode login protection
    const techInCust = await api(nodeBaseUrl, '/api/auth/customer/login', null, {
      method: 'POST',
      body: JSON.stringify({ email: `e2e.tech.${ts}@resolveai.test`, password: 'Password123!' }),
    });
    assert.equal(techInCust.status, 403);

    const custInTech = await api(nodeBaseUrl, '/api/auth/technician/login', null, {
      method: 'POST',
      body: JSON.stringify({ email: `e2e.cust.${ts}@resolveai.test`, password: 'Password123!' }),
    });
    assert.equal(custInTech.status, 403);

    assert.equal((await api(nodeBaseUrl, '/api/technicians/me/profile', custToken)).status, 403);
    assert.equal((await api(nodeBaseUrl, '/api/admin/overview', custToken)).status, 403);
    assert.equal((await api(nodeBaseUrl, '/api/complaints', techToken)).status, 403);
    assert.equal((await api(nodeBaseUrl, '/api/admin/overview', techToken)).status, 403);
    console.log('[Scenario 12 PASS] Strict role-based API & login access isolation verified.');
    console.log('\nALL 12 REAL END-TO-END SCENARIOS PASSED AGAINST MYSQL + CHROMADB + GEMINI + LANGGRAPH + EXPRESS!');
  } catch (err) {
    console.error('[E2E FAILED]', err);
    if (aiLogs) console.error('[AI SERVICE LOGS]\n', aiLogs);
    process.exitCode = 1;
  } finally {
    try {
      if (createdComplaintIds.length > 0) {
        const placeholders = createdComplaintIds.map(() => '?').join(',');
        await pool.query(
          `DELETE FROM technician_bookings WHERE complaint_id IN (${placeholders})`,
          createdComplaintIds
        );
        await pool.query(
          `DELETE FROM complaint_messages WHERE complaint_id IN (${placeholders})`,
          createdComplaintIds
        );
        await pool.query(
          `DELETE FROM complaints WHERE id IN (${placeholders})`,
          createdComplaintIds
        );
      }
      if (createdUserIds.length > 0) {
        const placeholders = createdUserIds.map(() => '?').join(',');
        await pool.query(
          `DELETE FROM technician_profiles WHERE user_id IN (${placeholders})`,
          createdUserIds
        );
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
