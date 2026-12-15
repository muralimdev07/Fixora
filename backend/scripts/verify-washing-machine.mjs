/**
 * Live verification script for POST /api/diagnosis/washing-machine.
 * Tests BOTH:
 * 1. Image-only request
 * 2. Image + multiple selected symptoms + "Other problem" text
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import { initDatabase, pool } from '../src/config/db.js';
import { env, validateEnv } from '../src/config/env.js';
import app from '../src/app.js';

const SAMPLE_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';

function assertStructuredAnalysis(data, expectedSymptoms) {
  assert.equal(data.appliance, 'Washing Machine');
  const a = data.analysis;
  assert.ok(Array.isArray(a?.visibleObservations));
  assert.ok(Array.isArray(a?.identifiedComponents));
  assert.ok(Array.isArray(a?.possibleVisibleFaults));
  assert.deepEqual(a?.reportedSymptoms, expectedSymptoms);
  assert.ok(Array.isArray(a?.potentialCauses));
  assert.ok(Array.isArray(a?.recommendedChecks) && a.recommendedChecks.length > 0);
  assert.ok(Array.isArray(a?.safetyWarnings) && a.safetyWarnings.length > 0);
  assert.ok(a?.confidenceAndLimitations?.confidenceLevel);
  assert.ok(a?.confidenceAndLimitations?.summary);
  assert.ok(Array.isArray(a?.confidenceAndLimitations?.limitations));
}

async function run() {
  validateEnv();
  await initDatabase();

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;
    const token = jwt.sign(
      { sub: '1', email: 'verify@fixora.ai', role: 'customer' },
      env.jwtSecret,
      { expiresIn: '5m' }
    );
    const pngBuffer = Buffer.from(SAMPLE_PNG_BASE64, 'base64');

    // 1. Image-only request
    const imageOnlyForm = new FormData();
    imageOnlyForm.append(
      'image',
      new Blob([pngBuffer], { type: 'image/png' }),
      'washer-only.png'
    );
    const res1 = await fetch(`${baseUrl}/api/diagnosis/washing-machine`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: imageOnlyForm,
    });
    const data1 = await res1.json();
    assert.equal(res1.status, 200, `Image-only failed: ${data1.message}`);
    assertStructuredAnalysis(data1, []);
    console.log('✓ 1. Image-only Gemini Vision response verified (200 OK)');

    // 2. Image + symptoms request
    const combinedForm = new FormData();
    combinedForm.append(
      'image',
      new Blob([pngBuffer], { type: 'image/png' }),
      'washer-symptoms.png'
    );
    combinedForm.append(
      'symptoms',
      JSON.stringify(['Water not draining', 'Unusual noise', 'Other problem'])
    );
    combinedForm.append('otherProblem', 'Error E24 appears before spin cycle');

    const res2 = await fetch(`${baseUrl}/api/diagnosis/washing-machine`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: combinedForm,
    });
    const data2 = await res2.json();
    assert.equal(res2.status, 200, `Image+symptoms failed: ${data2.message}`);
    assertStructuredAnalysis(data2, [
      'Water not draining',
      'Unusual noise',
      'Other problem: Error E24 appears before spin cycle',
    ]);
    console.log('✓ 2. Image + symptoms Gemini Vision response verified (200 OK)');
    console.log('\nSample combined analysis JSON:\n', JSON.stringify(data2, null, 2));
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await pool.end();
  }
}

run().catch((err) => {
  console.error('\nVerification failed:', err.message || err);
  process.exit(1);
});
