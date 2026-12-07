process.env.SESSION_SECRET = 'test-session-secret-that-is-long-enough';
process.env.DB_USER = 'test';
process.env.DB_PASSWORD = 'test';

const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../server');

test('public registration is disabled', async function (t) {
  const server = app.listen(0, '127.0.0.1');
  t.after(function () {
    return new Promise(function (resolve, reject) {
      server.close(function (error) {
        if (error) return reject(error);
        resolve();
      });
    });
  });
  await new Promise(function (resolve) {
    server.once('listening', resolve);
  });

  const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'visitor', password: 'a-long-password' })
  });
  assert.equal(response.status, 403);
  assert.match((await response.json()).error, /registration is disabled/i);
});
