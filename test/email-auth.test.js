const test = require('node:test');
const assert = require('node:assert/strict');
const { createResetToken, hashResetToken, normalizeEmail } = require('../email-auth');

test('email normalization trims and lowercases valid addresses', function () {
  assert.equal(normalizeEmail('  Example.User@Example.com '), 'example.user@example.com');
  assert.equal(normalizeEmail('not-an-email'), null);
  assert.equal(normalizeEmail('user@example.com\r\nBcc: other@example.com'), null);
  assert.equal(normalizeEmail('user<@example.com>'), null);
  assert.equal(normalizeEmail('a'.repeat(250) + '@example.com'), null);
  assert.equal(normalizeEmail(null), null);
});

test('reset tokens are random, URL-safe, and stored as one-way hashes', function () {
  const first = createResetToken();
  const second = createResetToken();
  assert.match(first, /^[a-f0-9]{64}$/);
  assert.notEqual(first, second);
  assert.match(hashResetToken(first), /^[a-f0-9]{64}$/);
  assert.notEqual(hashResetToken(first), first);
  assert.equal(hashResetToken(first), hashResetToken(first));
});
