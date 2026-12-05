require('dotenv').config();

const mysql = require('mysql2/promise');
const readline = require('node:readline/promises');
const { stdin, stdout } = require('node:process');
const { normalizeEmail } = require('./email-auth');

async function main() {
  const prompts = readline.createInterface({ input: stdin, output: stdout });
  try {
    const username = (process.env.ADMIN_USERNAME || await prompts.question('Existing account username: ')).trim();
    const enteredEmail = process.env.ADMIN_EMAIL || await prompts.question('Recovery email address: ');
    const email = normalizeEmail(enteredEmail);
    if (!username || username.length > 100) {
      throw new Error('Username must be between 1 and 100 characters.');
    }
    if (!email) throw new Error('Enter a valid recovery email address.');

    const connection = await mysql.createConnection({
      host: process.env.DB_HOST || '127.0.0.1',
      port: Number(process.env.DB_PORT || 3306),
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      database: process.env.DB_NAME || 'tailoring_erp'
    });

    try {
      const [users] = await connection.execute(
        'SELECT id FROM users WHERE username = ? LIMIT 1',
        [username]
      );
      if (!users.length) throw new Error('No account was found with that username.');

      const [result] = await connection.execute(
        'UPDATE users SET email = ? WHERE username = ?',
        [email, username]
      );
      console.log(result.affectedRows
        ? 'Recovery email saved for the selected account.'
        : 'Recovery email is already set for the selected account.');
    } finally {
      await connection.end();
    }
  } finally {
    prompts.close();
  }
}

main().catch(function (error) {
  console.error('Could not save the recovery email:', error.message);
  process.exitCode = 1;
});
