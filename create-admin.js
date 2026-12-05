require('dotenv').config();

const mysql = require('mysql2/promise');
const readline = require('node:readline/promises');
const { stdin, stdout } = require('node:process');
const { hashPassword } = require('./passwords');

function askHidden(prompt) {
  return new Promise(function (resolve, reject) {
    if (!stdin.isTTY || typeof stdin.setRawMode !== 'function') {
      reject(new Error('Run this command in an interactive terminal to enter the password safely.'));
      return;
    }

    stdout.write(prompt);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    let value = '';

    function onData(character) {
      if (character === '\u0003') {
        stdin.setRawMode(false);
        stdin.pause();
        stdin.removeListener('data', onData);
        reject(new Error('Password entry cancelled.'));
        return;
      }
      if (character === '\r' || character === '\n') {
        stdin.setRawMode(false);
        stdin.pause();
        stdin.removeListener('data', onData);
        stdout.write('\n');
        resolve(value);
        return;
      }
      if (character === '\u0008' || character === '\u007f') {
        value = value.slice(0, -1);
        return;
      }
      value += character;
    }

    stdin.on('data', onData);
  });
}

async function main() {
  const prompts = readline.createInterface({ input: stdin, output: stdout });
  const enteredUsername = process.env.ADMIN_USERNAME || await prompts.question('New username [admin]: ');
  const username = enteredUsername.trim() || 'admin';
  prompts.close();

  if (!username || username.length > 100) {
    throw new Error('Username must be between 1 and 100 characters.');
  }

  const password = process.env.ADMIN_PASSWORD || await askHidden('New password (minimum 8 characters): ');
  const confirmation = process.env.ADMIN_PASSWORD ? password : await askHidden('Confirm password: ');
  if (password.length < 8) throw new Error('Password must be at least 8 characters long.');
  if (password !== confirmation) throw new Error('Passwords do not match.');

  const passwordHash = await hashPassword(password);
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME || 'tailoring_erp'
  });

  try {
    await connection.execute(
      `INSERT INTO users (username, password_hash)
       VALUES (?, ?)
       ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash)`,
      [username, passwordHash]
    );
    console.log('Login user created or updated. The password was stored as a hash.');
  } finally {
    await connection.end();
  }
}

main().catch(function (error) {
  console.error('Could not create login user:', error.message);
  process.exitCode = 1;
});
