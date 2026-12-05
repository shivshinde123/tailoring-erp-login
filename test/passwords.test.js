const test = require('node:test');
const assert = require('node:assert/strict');
const { hashPassword, verifyPassword } = require('../passwords');

test('password hash accepts the original password and rejects a different one', async function () {
  const hash = await hashPassword('a-long-example-password');
  assert.notEqual(hash, 'a-long-example-password');
  assert.equal(await verifyPassword('a-long-example-password', hash), true);
  assert.equal(await verifyPassword('another-password', hash), false);
});

test('password verification rejects malformed and unsupported hashes', async function () {
  assert.equal(await verifyPassword('password', ''), false);
  assert.equal(await verifyPassword('password', 'plain$password'), false);
  assert.equal(await verifyPassword('password', 'scrypt$00$00'), false);
});
