require('dotenv').config();

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { stdin, stdout } = require('node:process');

function askHidden(prompt) {
  return new Promise(function (resolve, reject) {
    if (!stdin.isTTY || typeof stdin.setRawMode !== 'function') {
      reject(new Error('Run this command in an interactive terminal.'));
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
  const password = await askHidden('MySQL root password: ');
  const sessionSecret = crypto.randomBytes(48).toString('hex');
  const env = [
    'PORT=3000',
    'NODE_ENV=development',
    'SESSION_SECRET=' + sessionSecret,
    '',
    'DB_HOST=127.0.0.1',
    'DB_PORT=3306',
    'DB_USER=root',
    'DB_PASSWORD=' + password,
    'DB_NAME=tailoring_erp',
    'DB_LEGACY_NAME=tailoring_erp_legacy',
    ''
  ].join('\n');

  fs.writeFileSync(path.join(__dirname, '.env'), env, { encoding: 'utf8', mode: 0o600 });
  console.log('.env created with MySQL credentials and a random session secret.');
  console.log('Do not commit the .env file.');
}

main().catch(function (error) {
  console.error(error.message);
  process.exitCode = 1;
});
