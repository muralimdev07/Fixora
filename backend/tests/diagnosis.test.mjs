import assert from 'node:assert/strict';
import http from 'node:http';
import test, { after, before } from 'node:test';
import jwt from 'jsonwebtoken';

process.env.JWT_SECRET = 'test-jwt-secret-for-unit-verification-only-32chars';
process.env.DB_HOST = '127.0.0.1';
process.env.DB_USER = 'root';
process.env.DB_NAME = 'fixora_ai_db';

const { default: app } = await import('../src/app.js');
const { parseAndValidateSymptoms } = await import('../src/controllers/diagnosisController.js');

const SAMPLE_PNG_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
  'base64'
);

let server;
let baseUrl;
let validToken;

before(async () => {
  validToken = jwt.sign(
    { sub: '1', email: 'test@fixora.ai', role: 'customer' },
    process.env.JWT_SECRET,
    { expiresIn: '1h' }
  );
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

test('parseAndValidateSymptoms handles image-only and combined symptoms', () => {
  assert.deepEqual(parseAndValidateSymptoms({}), []);
  assert.deepEqual(
    parseAndValidateSymptoms({
      symptoms: JSON.stringify(['Water not draining', 'Unusual noise']),
    }),
    ['Water not draining', 'Unusual noise']
  );
  assert.deepEqual(
    parseAndValidateSymptoms({
      symptoms: JSON.stringify(['Water leakage', 'Other problem']),
      otherProblem: '  Door seal smells burnt  ',
    }),
    ['Water leakage', 'Other problem: Door seal smells burnt']
  );
});

test('POST /api/diagnosis/washing-machine auth, file, and symptom validation guards', async () => {
  // 1. Rejects missing Authorization header
  const unauth = await fetch(`${baseUrl}/api/diagnosis/washing-machine`, {
    method: 'POST',
  });
  assert.equal(unauth.status, 401);

  // 2. Rejects missing image field
  const noFile = await fetch(`${baseUrl}/api/diagnosis/washing-machine`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${validToken}` },
  });
  assert.equal(noFile.status, 400);

  // 3. Rejects non-image MIME type
  const badMimeForm = new FormData();
  badMimeForm.append(
    'image',
    new Blob(['hello world'], { type: 'text/plain' }),
    'notes.txt'
  );
  const badType = await fetch(`${baseUrl}/api/diagnosis/washing-machine`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${validToken}` },
    body: badMimeForm,
  });
  assert.equal(badType.status, 400);
  const badBody = await badType.json();
  assert.match(badBody.message, /Only image files/i);

  // 4. Rejects malformed symptoms JSON
  const malformedForm = new FormData();
  malformedForm.append(
    'image',
    new Blob([SAMPLE_PNG_BUFFER], { type: 'image/png' }),
    'washer.png'
  );
  malformedForm.append('symptoms', 'not-json');
  const malformedRes = await fetch(`${baseUrl}/api/diagnosis/washing-machine`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${validToken}` },
    body: malformedForm,
  });
  assert.equal(malformedRes.status, 400);

  // 5. Rejects unsupported symptom label
  const unsupportedForm = new FormData();
  unsupportedForm.append(
    'image',
    new Blob([SAMPLE_PNG_BUFFER], { type: 'image/png' }),
    'washer.png'
  );
  unsupportedForm.append('symptoms', JSON.stringify(['Oven not heating']));
  const unsupportedRes = await fetch(`${baseUrl}/api/diagnosis/washing-machine`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${validToken}` },
    body: unsupportedForm,
  });
  assert.equal(unsupportedRes.status, 400);

  // 6. Rejects "Other problem" with missing description
  const missingOtherForm = new FormData();
  missingOtherForm.append(
    'image',
    new Blob([SAMPLE_PNG_BUFFER], { type: 'image/png' }),
    'washer.png'
  );
  missingOtherForm.append('symptoms', JSON.stringify(['Other problem']));
  const missingOtherRes = await fetch(`${baseUrl}/api/diagnosis/washing-machine`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${validToken}` },
    body: missingOtherForm,
  });
  assert.equal(missingOtherRes.status, 400);

  // 7. Rejects custom otherProblem text when "Other problem" is not selected
  const orphanOtherForm = new FormData();
  orphanOtherForm.append(
    'image',
    new Blob([SAMPLE_PNG_BUFFER], { type: 'image/png' }),
    'washer.png'
  );
  orphanOtherForm.append('symptoms', JSON.stringify(['Water leakage']));
  orphanOtherForm.append('otherProblem', 'Extra text without Other selected');
  const orphanOtherRes = await fetch(`${baseUrl}/api/diagnosis/washing-machine`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${validToken}` },
    body: orphanOtherForm,
  });
  assert.equal(orphanOtherRes.status, 400);
});
