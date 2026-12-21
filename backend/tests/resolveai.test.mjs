import assert from 'node:assert/strict';
import http from 'node:http';
import test, { after, before, mock } from 'node:test';
import jwt from 'jsonwebtoken';

process.env.JWT_SECRET = 'test-jwt-secret-for-unit-verification-only-32chars';
process.env.DB_HOST = '127.0.0.1';
process.env.DB_USER = 'root';
process.env.DB_NAME = 'fixora_ai_db';
process.env.ADMIN_INVITE_CODE = 'RESOLVEAI-TEST-ADMIN';

const { pool } = await import('../src/config/db.js');
const { aiServiceClient } = await import('../src/services/aiServiceClient.js');
const { default: app } = await import('../src/app.js');

const users = [
  { id: 1, full_name: 'Riya Sharma', email: 'riya@example.com', role: 'customer' },
  { id: 2, full_name: 'Admin Ops', email: 'admin@resolveai.test', role: 'admin' },
  { id: 3, full_name: 'Vikram Tech', email: 'vikram@resolveai.test', role: 'technician' },
];

const complaints = [];
const complaintMessages = [];
const technicianProfiles = [];
const bookings = [];
const knowledgeDocs = [];

let nextComplaintId = 1;
let nextMessageId = 1;
let nextBookingId = 1;
let nextProfileId = 1;

mock.method(aiServiceClient, 'checkHealth', async () => ({
  status: 'ok',
  service: 'resolveai-python-langgraph',
  chromadb_chunks: 18,
}));

mock.method(aiServiceClient, 'resolveComplaint', async (payload) => {
  const existing = complaints.find(
    (c) =>
      c.user_id === payload.user_id &&
      c.status !== 'Resolved' &&
      (c.id === payload.ticket_id ||
        (c.appliance_type === payload.appliance_type &&
          payload.complaint_text.toLowerCase().includes('again')))
  );

  if (existing) {
    existing.repeat_count += 1;
    existing.status = 'Escalated';
    existing.escalated_reason = `Repeated unresolved complaint (occurrence #${existing.repeat_count})`;
    existing.escalated_at = new Date().toISOString();
    complaintMessages.push({
      id: nextMessageId++,
      complaint_id: existing.id,
      sender_type: 'customer',
      agent_name: null,
      message_text: payload.complaint_text,
      metadata_json: null,
      created_at: new Date().toISOString(),
    });
    complaintMessages.push({
      id: nextMessageId++,
      complaint_id: existing.id,
      sender_type: 'ai_agent',
      agent_name: 'Agent 5 - Follow-up & Escalation',
      message_text: 'Escalated repeated unresolved issue.',
      metadata_json: null,
      created_at: new Date().toISOString(),
    });

    return {
      ticket: existing,
      ticketCode: existing.ticket_code,
      status: existing.status,
      isRepeatComplaint: true,
      repeatCount: existing.repeat_count,
      ticketAction: 'update_existing_ticket',
      complaintCategory: existing.complaint_category,
      priority: existing.priority,
      safetyRisk: existing.safety_risk,
      safetyWarnings: [],
      solutionText: 'Updated existing ticket and escalated repeat complaint.',
      troubleshootingSteps: ['Wait for specialist technician review.'],
      ragSources: [],
      needsCustomerConfirmation: false,
      escalated: true,
      escalationReason: existing.escalated_reason,
      followUpStatus: 'escalated_to_admin_dashboard',
      agentTrace: [{ agent: 'Agent 2', decision: 'update_existing_ticket', summary: 'Matched open ticket' }],
    };
  }

  const cid = nextComplaintId++;
  const ticket = {
    id: cid,
    ticket_code: `RSV-20261221-000${cid}`,
    user_id: payload.user_id,
    appliance_type: payload.appliance_type || 'washing_machine',
    brand: payload.brand || 'Samsung',
    model: payload.model || 'WW70',
    complaint_category: 'drainage_issue',
    issue_summary: payload.complaint_text.slice(0, 120),
    issue_signature: 'drainage_issue:code:5c',
    description: payload.complaint_text,
    priority: 'medium',
    safety_risk: 'low',
    status: 'In Progress',
    repeat_count: 1,
    parent_ticket_id: null,
    ai_solution_summary: 'Check coin trap debris filter after unplugging.',
    rag_sources_json: JSON.stringify([
      { docSlug: 'wm-samsung-error-codes-v1', title: 'Samsung Washer Guide', applianceType: 'washing_machine', brand: 'Samsung', category: 'error_code', sourceAttribution: 'Samsung Guide', snippet: '5C drain error filter cleaning.' },
    ]),
    vision_analysis_json: payload.vision_context ? JSON.stringify(payload.vision_context) : null,
    safety_warnings_json: JSON.stringify([]),
    agent_trace_json: JSON.stringify([
      { agent: 'Agent 1', decision: 'drainage_issue', summary: 'Extracted Samsung 5C' },
    ]),
    needs_customer_confirmation: 1,
    customer_confirmed_resolved: 0,
    escalated_reason: null,
    escalated_at: null,
    overdue_after: new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
    last_customer_activity_at: new Date().toISOString(),
    resolved_at: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  complaints.push(ticket);
  complaintMessages.push({
    id: nextMessageId++,
    complaint_id: cid,
    sender_type: 'customer',
    agent_name: null,
    message_text: payload.complaint_text,
    metadata_json: null,
    created_at: new Date().toISOString(),
  });
  complaintMessages.push({
    id: nextMessageId++,
    complaint_id: cid,
    sender_type: 'ai_agent',
    agent_name: 'Agent 3 & 4',
    message_text: ticket.ai_solution_summary,
    metadata_json: null,
    created_at: new Date().toISOString(),
  });

  return {
    ticket,
    ticketCode: ticket.ticket_code,
    status: ticket.status,
    isRepeatComplaint: false,
    repeatCount: 1,
    ticketAction: 'create_new_ticket',
    complaintCategory: ticket.complaint_category,
    priority: ticket.priority,
    safetyRisk: ticket.safety_risk,
    safetyWarnings: [],
    solutionText: ticket.ai_solution_summary,
    troubleshootingSteps: ['Unplug washer and clean lower pump filter.'],
    ragSources: JSON.parse(ticket.rag_sources_json),
    needsCustomerConfirmation: true,
    escalated: false,
    escalationReason: null,
    followUpStatus: 'awaiting_customer_confirmation',
    agentTrace: JSON.parse(ticket.agent_trace_json),
  };
});

mock.method(aiServiceClient, 'runEscalationScan', async () => ({
  scanned: true,
  escalatedCount: 0,
  escalatedTickets: [],
}));

mock.method(aiServiceClient, 'ingestDocuments', async (docs) => {
  for (const d of docs) {
    knowledgeDocs.push({
      id: knowledgeDocs.length + 1,
      doc_slug: d.doc_slug,
      title: d.title,
      appliance_type: d.appliance_type,
      brand: d.brand,
      model: d.model || '',
      doc_category: d.category,
      source_attribution: d.source_attribution,
      chunk_count: 2,
      created_at: new Date().toISOString(),
    });
  }
  return { documents_ingested: docs.length, chunks_indexed: docs.length * 2 };
});

mock.method(pool, 'query', async (sql, params = []) => {
  const norm = sql.replace(/\s+/g, ' ').trim();

  if (norm === 'SELECT 1') return [[{ 1: 1 }]];

  if (norm.startsWith('SELECT id FROM users WHERE email = ?')) {
    return [users.filter((u) => u.email === params[0]).map((u) => ({ id: u.id }))];
  }
  if (norm.startsWith('INSERT INTO users')) {
    const newId = users.length + 1;
    const hasPhone = norm.includes('phone');
    const rec = hasPhone
      ? {
          id: newId,
          full_name: params[0],
          email: params[1],
          phone: params[2],
          password_hash: params[3],
          role: params[4] || 'customer',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }
      : {
          id: newId,
          full_name: params[0],
          email: params[1],
          password_hash: params[2],
          role: params[3] || 'customer',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
    users.push(rec);
    return [{ insertId: rec.id }];
  }
  if (norm.includes('FROM users WHERE id = ? LIMIT 1')) {
    return [users.filter((u) => u.id === Number(params[0]))];
  }
  if (norm.includes('FROM users WHERE email = ? LIMIT 1')) {
    return [users.filter((u) => u.email === params[0])];
  }

  if (norm.startsWith('SELECT id, full_name, email FROM users WHERE id = ?')) {
    return [users.filter((u) => u.id === Number(params[0]))];
  }
  if (norm.startsWith('SELECT full_name FROM users WHERE id = ?')) {
    return [users.filter((u) => u.id === Number(params[0])).map((u) => ({ full_name: u.full_name }))];
  }

  if (norm.startsWith('SELECT * FROM complaints WHERE user_id = ?')) {
    return [complaints.filter((c) => c.user_id === Number(params[0]))];
  }
  if (norm.startsWith('SELECT * FROM complaints WHERE id = ? AND user_id = ?')) {
    return [complaints.filter((c) => c.id === Number(params[0]) && c.user_id === Number(params[1]))];
  }
  if (norm.startsWith('SELECT * FROM complaints WHERE id = ? LIMIT 1')) {
    return [complaints.filter((c) => c.id === Number(params[0]))];
  }
  if (norm.includes('FROM complaints c LEFT JOIN users u ON u.id = c.user_id WHERE c.id = ?')) {
    const c = complaints.find((x) => x.id === Number(params[0]));
    if (!c) return [[]];
    const u = users.find((x) => x.id === c.user_id);
    return [[{ ...c, customer_name: u?.full_name, customer_email: u?.email }]];
  }

  if (norm.startsWith('SELECT * FROM complaint_messages WHERE complaint_id = ?')) {
    return [complaintMessages.filter((m) => m.complaint_id === Number(params[0]))];
  }

  if (norm.startsWith('INSERT INTO complaint_messages')) {
    const cid = Number(params[0]);
    complaintMessages.push({
      id: nextMessageId++,
      complaint_id: cid,
      sender_type: norm.includes("'admin'") ? 'admin' : norm.includes("'customer'") ? 'customer' : norm.includes("'technician'") ? 'technician' : norm.includes("'system'") ? 'system' : 'ai_agent',
      agent_name: 'ResolveAI',
      message_text: String(params[1] || ''),
      metadata_json: null,
      created_at: new Date().toISOString(),
    });
    return [{ insertId: nextMessageId }];
  }

  if (norm.startsWith('UPDATE complaints SET status = \'Resolved\'')) {
    const c = complaints.find((x) => x.id === Number(params[0]));
    if (c) {
      c.status = 'Resolved';
      c.customer_confirmed_resolved = 1;
      c.needs_customer_confirmation = 0;
      c.resolved_at = new Date().toISOString();
    }
    return [{ affectedRows: 1 }];
  }

  if (norm.startsWith('UPDATE complaints SET status = \'Escalated\'')) {
    const cid = Number(params[params.length - 1]);
    const c = complaints.find((x) => x.id === cid);
    if (c && c.status !== 'Resolved') {
      c.status = 'Escalated';
      c.escalated_reason = typeof params[0] === 'string' ? params[0] : 'Escalated';
      c.escalated_at = new Date().toISOString();
    }
    return [{ affectedRows: 1 }];
  }

  if (norm.startsWith("UPDATE complaints SET status = CASE WHEN status = 'Open'")) {
    const c = complaints.find((x) => x.id === Number(params[0]));
    if (c && c.status === 'Open') c.status = 'In Progress';
    return [{ affectedRows: 1 }];
  }

  if (norm.startsWith('UPDATE complaints SET status = ?')) {
    const [status, , , , , cid] = params;
    const c = complaints.find((x) => x.id === Number(cid));
    if (c) c.status = status;
    return [{ affectedRows: 1 }];
  }

  if (norm.includes('AS total_complaints')) {
    return [[{
      total_complaints: complaints.length,
      open_count: complaints.filter((c) => c.status === 'Open').length,
      in_progress_count: complaints.filter((c) => c.status === 'In Progress').length,
      escalated_count: complaints.filter((c) => c.status === 'Escalated').length,
      resolved_count: complaints.filter((c) => c.status === 'Resolved').length,
      repeat_complaint_count: complaints.filter((c) => c.repeat_count >= 2).length,
      overdue_count: 0,
    }]];
  }
  if (norm.includes('GROUP BY complaint_category')) return [[]];
  if (norm.includes('GROUP BY priority')) return [[]];
  if (norm.includes('GROUP BY appliance_type')) return [[]];

  if (norm.includes('FROM complaints c LEFT JOIN users u ON u.id = c.user_id')) {
    return [complaints.map((c) => {
      const u = users.find((x) => x.id === c.user_id);
      return { ...c, customer_name: u?.full_name, customer_email: u?.email };
    })];
  }

  if (norm.startsWith('SELECT * FROM knowledge_documents')) {
    return [knowledgeDocs];
  }

  if (norm.startsWith('INSERT INTO technician_profiles')) {
    const [user_id, appliance_expertise_json, brand_expertise_json, service_area, is_available, phone] = params;
    const existing = technicianProfiles.find((p) => p.user_id === Number(user_id));
    if (existing) {
      Object.assign(existing, { appliance_expertise_json, brand_expertise_json, service_area, is_available, phone });
    } else {
      technicianProfiles.push({
        id: nextProfileId++,
        user_id: Number(user_id),
        appliance_expertise_json,
        brand_expertise_json,
        service_area,
        is_available,
        phone,
        updated_at: new Date().toISOString(),
      });
    }
    return [{ insertId: 1 }];
  }

  if (norm.includes('FROM technician_profiles tp INNER JOIN users u')) {
    return [technicianProfiles.map((tp) => {
      const u = users.find((x) => x.id === tp.user_id);
      return { ...tp, full_name: u?.full_name, email: u?.email };
    })];
  }

  if (norm.startsWith('SELECT user_id FROM technician_profiles WHERE user_id = ?')) {
    return [technicianProfiles.filter((tp) => tp.user_id === Number(params[0]) && tp.is_available === 1)];
  }

  if (norm.startsWith('INSERT INTO technician_bookings')) {
    const [booking_code, complaint_id, customer_user_id, technician_user_id, preferred_date, customer_notes] = params;
    const rec = {
      id: nextBookingId++,
      booking_code,
      complaint_id: Number(complaint_id),
      customer_user_id: Number(customer_user_id),
      technician_user_id: Number(technician_user_id),
      preferred_date,
      customer_notes,
      status: 'Pending',
      technician_notes: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    bookings.push(rec);
    return [{ insertId: rec.id }];
  }

  if (norm.startsWith('SELECT * FROM technician_bookings WHERE id = ?')) {
    return [bookings.filter((b) => b.id === Number(params[0]))];
  }

  if (norm.startsWith('UPDATE technician_bookings SET status = ?')) {
    const [status, technician_notes, id] = params;
    const b = bookings.find((x) => x.id === Number(id));
    if (b) {
      b.status = status;
      if (technician_notes) b.technician_notes = technician_notes;
    }
    return [{ affectedRows: 1 }];
  }

  if (norm.includes('FROM technician_bookings b') && norm.includes('WHERE b.complaint_id = ?')) {
    return [bookings.filter((b) => b.complaint_id === Number(params[0]))];
  }

  if (norm.includes('FROM technician_bookings b')) {
    return [bookings.map((b) => {
      const c = complaints.find((x) => x.id === b.complaint_id);
      const cu = users.find((x) => x.id === b.customer_user_id);
      const tu = users.find((x) => x.id === b.technician_user_id);
      return {
        ...b,
        ticket_code: c?.ticket_code,
        appliance_type: c?.appliance_type,
        brand: c?.brand,
        model: c?.model,
        issue_summary: c?.issue_summary,
        customer_name: cu?.full_name,
        customer_email: cu?.email,
        technician_name: tu?.full_name,
        service_area: 'Chennai Central',
      };
    })];
  }

  throw new Error(`Unhandled SQL in resolveai test mock: ${norm}`);
});

function makeToken(user) {
  return jwt.sign({ sub: String(user.id), email: user.email, role: user.role }, process.env.JWT_SECRET, {
    expiresIn: '1h',
  });
}

let server;
let baseUrl;

before(async () => {
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

async function api(path, token, options = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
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

test('Customer complaint -> repeat escalation -> confirmation -> Admin Dashboard -> Technician Booking lifecycle', async () => {
  const customerToken = makeToken(users[0]);
  const adminToken = makeToken(users[1]);
  const techToken = makeToken(users[2]);

  // 1. Customer submits complaint
  const created = await api('/api/complaints', customerToken, {
    method: 'POST',
    body: JSON.stringify({
      applianceType: 'washing_machine',
      brand: 'Samsung',
      model: 'WW70',
      description: 'Washing machine is showing 5C error and not draining water.',
    }),
  });
  assert.equal(created.status, 201);
  assert.ok(created.body.ticket.ticketCode.startsWith('RSV-'));
  assert.equal(created.body.aiSummary.needsCustomerConfirmation, true);

  const complaintId = created.body.ticket.id;

  // 2. Customer repeats complaint -> triggers repeat update & escalation
  const repeated = await api('/api/complaints', customerToken, {
    method: 'POST',
    body: JSON.stringify({
      applianceType: 'washing_machine',
      brand: 'Samsung',
      description: 'Still failing again with 5C error.',
    }),
  });
  assert.equal(repeated.status, 200);
  assert.equal(repeated.body.aiSummary.isRepeatComplaint, true);
  assert.equal(repeated.body.aiSummary.escalated, true);

  // 3. Role protection on Admin routes
  const forbiddenAdmin = await api('/api/admin/overview', customerToken);
  assert.equal(forbiddenAdmin.status, 403);

  // 4. Admin overview & status check
  const overview = await api('/api/admin/overview', adminToken);
  assert.equal(overview.status, 200);
  assert.equal(overview.body.metrics.totalComplaints, 1);
  assert.equal(overview.body.metrics.escalatedCount, 1);
  assert.equal(overview.body.metrics.repeatComplaintCount, 1);

  // 5. Technician sets profile & receives booking
  const techProfile = await api('/api/technicians/me/profile', techToken, {
    method: 'PUT',
    body: JSON.stringify({
      applianceExpertise: ['washing_machine', 'refrigerator'],
      brandExpertise: ['Samsung', 'LG'],
      serviceArea: 'Chennai Central',
      isAvailable: true,
    }),
  });
  assert.equal(techProfile.status, 200);

  const booking = await api('/api/technicians/bookings', customerToken, {
    method: 'POST',
    body: JSON.stringify({
      complaintId,
      technicianUserId: users[2].id,
      preferredDate: '2026-12-22 Morning',
    }),
  });
  assert.equal(booking.status, 201);
  const bookingId = booking.body.booking.id;

  const accepted = await api(`/api/technicians/bookings/${bookingId}/status`, techToken, {
    method: 'PATCH',
    body: JSON.stringify({ status: 'Accepted', technicianNotes: 'Arriving at 10 AM' }),
  });
  assert.equal(accepted.status, 200);
  assert.equal(accepted.body.booking.status, 'Accepted');

  // 6. Customer confirms resolution
  const confirm = await api(`/api/complaints/${complaintId}/confirm-resolution`, customerToken, {
    method: 'POST',
    body: JSON.stringify({ resolved: true, feedback: 'Drain filter cleaned and tested.' }),
  });
  assert.equal(confirm.status, 200);
  assert.equal(confirm.body.complaint.status, 'Resolved');
  assert.equal(confirm.body.complaint.customerConfirmedResolved, true);
});

test('Separate Customer/Technician registration & login enforce role isolation across APIs', async () => {
  // 1. Customer Sign Up
  const custReg = await api('/api/auth/customer/register', null, {
    method: 'POST',
    body: JSON.stringify({
      fullName: 'Meera Krishnan',
      email: 'meera.cust@resolveai.test',
      phone: '+91 9876543210',
      password: 'Password123!',
    }),
  });
  assert.equal(custReg.status, 201);
  assert.equal(custReg.body.user.role, 'customer');

  // 2. Technician Sign Up requires expertise/service area and creates technician profile
  const invalidTechReg = await api('/api/auth/technician/register', null, {
    method: 'POST',
    body: JSON.stringify({
      fullName: 'Arjun Tech',
      email: 'arjun.tech@resolveai.test',
      phone: '+91 9123456789',
      password: 'Password123!',
    }),
  });
  assert.equal(invalidTechReg.status, 400);

  const techReg = await api('/api/auth/technician/register', null, {
    method: 'POST',
    body: JSON.stringify({
      fullName: 'Arjun Tech',
      email: 'arjun.tech@resolveai.test',
      phone: '+91 9123456789',
      password: 'Password123!',
      applianceExpertise: ['washing_machine', 'refrigerator'],
      brandExpertise: ['Samsung', 'LG'],
      serviceArea: 'Bengaluru East',
    }),
  });
  assert.equal(techReg.status, 201);
  assert.equal(techReg.body.user.role, 'technician');
  assert.equal(techReg.body.technicianProfile.serviceArea, 'Bengaluru East');

  // 3. Role mismatch login rejections
  const custInTechLogin = await api('/api/auth/technician/login', null, {
    method: 'POST',
    body: JSON.stringify({
      email: 'meera.cust@resolveai.test',
      password: 'Password123!',
    }),
  });
  assert.equal(custInTechLogin.status, 403);
  assert.match(custInTechLogin.body.message, /Customer Mode/i);

  const techInCustLogin = await api('/api/auth/customer/login', null, {
    method: 'POST',
    body: JSON.stringify({
      email: 'arjun.tech@resolveai.test',
      password: 'Password123!',
    }),
  });
  assert.equal(techInCustLogin.status, 403);
  assert.match(techInCustLogin.body.message, /Technician Mode/i);

  // 4. Customer blocked from Technician APIs; Technician blocked from Customer-only APIs
  const custToken = custReg.body.token;
  const techToken = techReg.body.token;

  const custHitTechProfile = await api('/api/technicians/me/profile', custToken);
  assert.equal(custHitTechProfile.status, 403);

  const techHitCustomerSubmit = await api('/api/complaints', techToken, {
    method: 'POST',
    body: JSON.stringify({
      applianceType: 'washing_machine',
      brand: 'Samsung',
      description: 'Technician attempting customer complaint route',
    }),
  });
  assert.equal(techHitCustomerSubmit.status, 403);

  const techHitCustomerList = await api('/api/complaints', techToken);
  assert.equal(techHitCustomerList.status, 403);

  const techHitBookingCreate = await api('/api/technicians/bookings', techToken, {
    method: 'POST',
    body: JSON.stringify({ complaintId: 1, technicianUserId: techReg.body.user.id }),
  });
  assert.equal(techHitBookingCreate.status, 403);
});
