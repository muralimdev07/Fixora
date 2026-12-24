import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  formatCompactAgentTrace,
  formatCustomerCategoryLabel,
  formatTicketConversationMessages,
  parseSolutionSummary,
  sanitizeCustomerFacingText,
} from '../../../packages/shared/src/utils/ticketPresentation.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MOBILE_DETAIL_PATH = path.resolve(__dirname, '../src/screens/ComplaintDetailScreen.tsx');
const MOBILE_HISTORY_PATH = path.resolve(__dirname, '../src/screens/HistoryScreen.tsx');
const MOBILE_PROFILE_PATH = path.resolve(__dirname, '../src/screens/ProfileScreen.tsx');
const WEB_DASHBOARD_PATH = path.resolve(__dirname, '../../web/src/pages/DashboardPage.tsx');

test('parseSolutionSummary splits explanation and numbered troubleshooting steps', () => {
  const raw =
    'Unusual noise from your Bosch AC may indicate loose mounting or fan debris.\n\nRecommended Steps:\n1. Turn off mains power at the MCB.\n2. Inspect the outdoor unit grille for leaves.\n3. Book a technician if rattling continues.';
  const parsed = parseSolutionSummary(raw);

  assert.equal(
    parsed.explanation,
    'Unusual noise from your Bosch AC may indicate loose mounting or fan debris.'
  );
  assert.deepEqual(parsed.steps, [
    'Turn off mains power at the MCB.',
    'Inspect the outdoor unit grille for leaves.',
    'Book a technician if rattling continues.',
  ]);
});

test('formatCompactAgentTrace normalizes all 5 agents with concise descriptions and COMPLETED badges', () => {
  const formatted = formatCompactAgentTrace([
    {
      agent: 'Agent 1: Customer Understanding',
      status: 'completed',
      summary: 'Identified Bosch air conditioner (noise_and_heating). Additional extra sentence stripped.',
      result: 'noise_and_heating | High urgency',
    },
    {
      agent: 'Agent 2: Previous Complaint Recognition',
      status: 'matched_repeat',
      summary: 'Checked previous complaints and matched unresolved duplicate.',
      result: 'Linked repeat #2',
    },
    {
      agent: 'Agent 3: Knowledge Retrieval & Solution',
      status: 'completed',
      summary: 'Retrieved relevant repair knowledge and generated safe troubleshooting guidance.',
      result: '4 knowledge chunks retrieved | Guidance generated',
    },
    {
      agent: 'Agent 4: Resolution & Ticket Management',
      status: 'completed',
      summary: 'Created and saved the complaint ticket in MySQL.',
      result: 'Ticket created | Awaiting confirmation',
    },
    {
      agent: 'Agent 5: Follow-up & Escalation',
      status: 'escalated',
      summary: 'Evaluated priority and escalation conditions.',
      result: 'Escalated to Admin Operations',
    },
  ]);

  assert.equal(formatted.length, 5);
  assert.equal(formatted[0].title, 'Agent 1 – Customer Understanding');
  assert.equal(formatted[0].statusLabel, 'COMPLETED');
  assert.equal(
    formatted[0].explanation,
    'Identified Bosch air conditioner (noise_and_heating).'
  );
  assert.equal(formatted[1].statusLabel, 'COMPLETED • REPEAT');
  assert.equal(formatted[1].tone, 'repeat');
  assert.equal(formatted[4].statusLabel, 'COMPLETED • ESCALATED');
  assert.equal(formatted[4].tone, 'escalated');
});

test('formatTicketConversationMessages avoids repeating full AI solution in conversation log', () => {
  const solution =
    'Check the inlet strainer first.\n\nRecommended Steps:\n1. Turn off tap.\n2. Clean mesh filter.';
  const msgs = [
    {
      id: 1,
      complaintId: 10,
      senderType: 'customer',
      agentName: null,
      messageText: 'Washer is not filling properly.',
      createdAt: '2026-12-21T10:00:00Z',
    },
    {
      id: 2,
      complaintId: 10,
      senderType: 'ai_agent',
      agentName: 'Agent 3 & 4 - Solution & Ticket Manager',
      messageText: solution,
      createdAt: '2026-12-21T10:00:01Z',
    },
    {
      id: 3,
      complaintId: 10,
      senderType: 'customer',
      agentName: null,
      messageText: 'Cleaned mesh filter, still slow flow.',
      createdAt: '2026-12-21T10:05:00Z',
    },
  ];

  const formatted = formatTicketConversationMessages(msgs, solution);
  assert.equal(formatted[0].displayText, 'Washer is not filling properly.');
  assert.equal(formatted[0].isSolutionReference, false);
  assert.equal(formatted[1].isSolutionReference, true);
  assert.match(formatted[1].displayText, /AI Recommended Solution/i);
  assert.equal(formatted[2].displayText, 'Cleaned mesh filter, still slow flow.');
});

test('Mobile and Web ticket detail screens preserve minimal layout, 5-agent visibility, confirmation, and collapsible KB/conversation', async () => {
  const [mobileCode, webCode] = await Promise.all([
    fs.readFile(MOBILE_DETAIL_PATH, 'utf8'),
    fs.readFile(WEB_DASHBOARD_PATH, 'utf8'),
  ]);

  for (const code of [mobileCode, webCode]) {
    assert.match(code, /AI Complaint Analysis – Five Agents/);
    assert.match(code, /AI Recommended Solution/);
    assert.match(code, /Did this resolve your complaint\?/);
    assert.match(code, /Yes, Resolved/);
    assert.match(code, /Escalate Issue/);
    assert.match(code, /Technician Service/);
    assert.match(code, /Need Technician/);
    assert.match(code, /Your technician is booked/);
    assert.match(code, /Knowledge Base Sources/);
    assert.match(code, /Ticket Conversation/);
    assert.match(code, /expandedSourceIdx/);
    assert.match(code, /expandedAgentIdx/);
  }

  assert.match(mobileCode, /AI Complaint Resolution/);
  assert.match(mobileCode, /Problem Identified/);
  assert.match(mobileCode, /AI Suggested Solution/);
  assert.match(mobileCode, /Safety Assessment/);
  assert.match(mobileCode, /Ticket Status/);
  assert.match(mobileCode, /AI Agents Journey/);

  const [historyCode, profileCode] = await Promise.all([
    fs.readFile(MOBILE_HISTORY_PATH, 'utf8'),
    fs.readFile(MOBILE_PROFILE_PATH, 'utf8'),
  ]);

  assert.match(historyCode, /listMobileComplaintsApi/);
  assert.match(historyCode, /parentTicketCode/);
  assert.match(historyCode, /agent2Summary/);
  assert.match(historyCode, /technicianNotes/);
  assert.match(historyCode, /resolvedAt/);

  assert.match(profileCode, /listMobileComplaintsApi/);
  assert.match(profileCode, /My Persisted Complaint History/);
  assert.match(profileCode, /parentTicketCode/);
  assert.match(profileCode, /technicianNotes/);
});

test('formatCustomerCategoryLabel and sanitizeCustomerFacingText prevent leaking raw internal names', () => {
  assert.equal(formatCustomerCategoryLabel('noise_or_vibration'), 'Unusual Noise or Vibration');
  assert.equal(formatCustomerCategoryLabel('power_failure'), 'Appliance Not Turning On');
  assert.equal(formatCustomerCategoryLabel('water_leakage'), 'Water Leakage');
  assert.equal(formatCustomerCategoryLabel('cooling_or_frost_issue'), 'Cooling Problem');
  assert.equal(formatCustomerCategoryLabel('safety_electrical_hazard'), 'Electrical or Safety Concern');

  const sanitized = sanitizeCustomerFacingText(
    'ChromaDB retrieved guide for noise_or_vibration with unassigned_(3_available)'
  );
  assert.equal(
    sanitized,
    'AI checked available product documentation guide for Unusual Noise or Vibration with 3 specialist(s) available'
  );
  assert.ok(!/ChromaDB|noise_or_vibration|unassigned_/i.test(sanitized));
});
