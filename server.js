require('dotenv').config();

const path = require('node:path');
const express = require('express');
const session = require('express-session');
const mysql = require('mysql2/promise');
const nodemailer = require('nodemailer');
const { hashPassword, verifyPassword } = require('./passwords');
const { createResetToken, hashResetToken, normalizeEmail } = require('./email-auth');

const requiredEnvironment = ['SESSION_SECRET', 'DB_USER', 'DB_PASSWORD'];
const missingEnvironment = requiredEnvironment.filter(function (name) {
  return !process.env[name];
});
if (missingEnvironment.length) {
  console.error('Missing required .env settings: ' + missingEnvironment.join(', '));
  process.exit(1);
}
if (process.env.SESSION_SECRET.length < 32) {
  console.error('SESSION_SECRET must be at least 32 characters long.');
  process.exit(1);
}

const app = express();
const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME || 'tailoring_erp',
  waitForConnections: true,
  connectionLimit: 10,
  charset: 'utf8mb4'
});
const isProduction = process.env.NODE_ENV === 'production';
const rateLimitWindows = new Map();
const passwordResetMessage = 'If an account exists for that email, a password reset link will be sent.';

app.disable('x-powered-by');
app.use(express.json({ limit: '64kb' }));
app.use(session({
  name: 'tailoring.sid',
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'strict',
    secure: isProduction,
    maxAge: 8 * 60 * 60 * 1000
  }
}));

function isRateLimited(request, action, limit, windowMs) {
  const key = action + ':' + request.ip;
  const now = Date.now();
  let window = rateLimitWindows.get(key);
  if (!window || now - window.startedAt >= windowMs) {
    window = { startedAt: now, count: 0 };
    rateLimitWindows.set(key, window);
  }
  if (window.count >= limit) return true;
  window.count += 1;
  if (rateLimitWindows.size > 1000) {
    rateLimitWindows.forEach(function (entry, entryKey) {
      if (now - entry.startedAt >= windowMs) rateLimitWindows.delete(entryKey);
    });
  }
  return false;
}

function hasSmtpConfiguration() {
  return Boolean(
    process.env.SMTP_HOST &&
    process.env.SMTP_PORT &&
    process.env.SMTP_USER &&
    process.env.SMTP_PASSWORD &&
    process.env.SMTP_FROM
  );
}

function requireLogin(request, response, next) {
  if (!request.session.userId) {
    return response.redirect('/');
  }
  next();
}

app.get('/', function (request, response) {
  if (request.session.userId && !request.query.reset) return response.redirect('/dashboard.html');
  response.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/dashboard.html', requireLogin, function (request, response) {
  response.sendFile(path.join(__dirname, 'dashboard.html'));
});

app.use('/assets', express.static(path.join(__dirname, 'assets'), { index: false }));

app.post('/api/login', async function (request, response) {
  const body = request.body && typeof request.body === 'object' ? request.body : {};
  const username = typeof body.username === 'string' ? body.username.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!username || username.length > 100 || !password || password.length > 1024) {
    return response.status(400).json({ error: 'Enter a valid username and password.' });
  }

  try {
    const [users] = await pool.execute(
      'SELECT id, username, password_hash FROM users WHERE username = ? LIMIT 1',
      [username]
    );
    const user = users[0];
    if (!user || !(await verifyPassword(password, user.password_hash))) {
      return response.status(401).json({ error: 'Incorrect username or password.' });
    }

    request.session.regenerate(function (error) {
      if (error) {
        console.error('Could not create sign-in session:', error);
        return response.status(500).json({ error: 'Unable to start a sign-in session.' });
      }
      request.session.userId = user.id;
      request.session.username = user.username;
      request.session.cookie.maxAge = body.remember === true
        ? 30 * 24 * 60 * 60 * 1000
        : 8 * 60 * 60 * 1000;
      request.session.save(function (saveError) {
        if (saveError) {
          console.error('Could not save sign-in session:', saveError);
          return response.status(500).json({ error: 'Unable to save the sign-in session.' });
        }
        response.json({ username: user.username });
      });
    });
  } catch (error) {
    console.error('Database sign-in failed:', error);
    response.status(500).json({ error: 'Sign-in is temporarily unavailable.' });
  }
});

app.post('/api/register', async function (request, response) {
  const body = request.body && typeof request.body === 'object' ? request.body : {};
  const username = typeof body.username === 'string' ? body.username.trim() : '';
  const rawEmail = typeof body.email === 'string' ? body.email.trim() : '';
  const email = rawEmail ? normalizeEmail(rawEmail) : null;
  const password = typeof body.password === 'string' ? body.password : '';

  if (isRateLimited(request, 'register', 5, 60 * 60 * 1000)) {
    return response.status(429).json({ error: 'Too many registration attempts. Please try again later.' });
  }
  if (!username || username.length > 100 || (rawEmail && !email) || !password || password.length < 8 || password.length > 1024) {
    return response.status(400).json({ error: 'Enter a username and password with at least 8 characters; if provided, email must be valid.' });
  }

  try {
    const passwordHash = await hashPassword(password);
    await pool.execute(
      'INSERT INTO users (username, email, password_hash) VALUES (?, ?, ?)',
      [username, email, passwordHash]
    );
    response.status(201).json({ message: 'Account created.' });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      return response.status(409).json({ error: 'That username or email is already registered.' });
    }
    console.error('Account registration failed:', error);
    response.status(500).json({ error: 'Unable to create the account right now.' });
  }
});

app.post('/api/forgot-password', async function (request, response) {
  const body = request.body && typeof request.body === 'object' ? request.body : {};
  const email = normalizeEmail(body.email);
  if (!email) return response.status(400).json({ error: 'Enter a valid account email.' });
  if (isRateLimited(request, 'forgot-password', 5, 60 * 60 * 1000)) {
    return response.status(429).json({ error: 'Too many reset requests. Please try again later.' });
  }
  if (!hasSmtpConfiguration()) {
    return response.status(503).json({ error: 'Password recovery email is not configured yet.' });
  }

  try {
    const [users] = await pool.execute(
      'SELECT id, email FROM users WHERE email = ? LIMIT 1',
      [email]
    );
    if (!users.length) return response.json({ message: passwordResetMessage });

    const user = users[0];
    const token = createResetToken();
    const tokenHash = hashResetToken(token);
    await pool.execute(
      `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
       VALUES (?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 1 HOUR))
       ON DUPLICATE KEY UPDATE token_hash = VALUES(token_hash), expires_at = VALUES(expires_at), created_at = CURRENT_TIMESTAMP`,
      [user.id, tokenHash]
    );

    const baseUrl = process.env.APP_BASE_URL || 'http://127.0.0.1:' + (process.env.PORT || 3000);
    const resetUrl = new URL('/', baseUrl);
    resetUrl.searchParams.set('reset', token);
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT),
      secure: String(process.env.SMTP_SECURE).toLowerCase() === 'true',
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASSWORD
      }
    });

    try {
      await transporter.sendMail({
        from: process.env.SMTP_FROM,
        to: user.email,
        subject: 'Reset your Tailoring ERP password',
        text: 'Use this link within one hour to reset your Tailoring ERP password:\n\n' + resetUrl.toString() + '\n\nIf you did not request this, you can ignore this email.'
      });
    } catch (mailError) {
      console.error('Could not send password reset email:', mailError);
      try {
        await pool.execute(
          'DELETE FROM password_reset_tokens WHERE user_id = ? AND token_hash = ?',
          [user.id, tokenHash]
        );
      } catch (cleanupError) {
        console.error('Could not remove unsent password reset token:', cleanupError);
      }
    }

    response.json({ message: passwordResetMessage });
  } catch (error) {
    console.error('Password reset request failed:', error);
    response.status(500).json({ error: 'Password recovery is temporarily unavailable.' });
  }
});

app.post('/api/reset-password', async function (request, response) {
  const body = request.body && typeof request.body === 'object' ? request.body : {};
  const token = typeof body.token === 'string' ? body.token : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!/^[a-f0-9]{64}$/i.test(token) || password.length < 8 || password.length > 1024) {
    return response.status(400).json({ error: 'The reset link or new password is invalid.' });
  }

  let connection;
  try {
    const passwordHash = await hashPassword(password);
    connection = await pool.getConnection();
    await connection.beginTransaction();
    const [tokens] = await connection.execute(
      'SELECT user_id FROM password_reset_tokens WHERE token_hash = ? AND expires_at > UTC_TIMESTAMP() FOR UPDATE',
      [hashResetToken(token)]
    );
    if (!tokens.length) {
      await connection.rollback();
      return response.status(400).json({ error: 'This reset link is invalid or has expired. Request a new one.' });
    }

    const userId = tokens[0].user_id;
    await connection.execute(
      'UPDATE users SET password_hash = ? WHERE id = ?',
      [passwordHash, userId]
    );
    await connection.execute(
      'DELETE FROM password_reset_tokens WHERE user_id = ?',
      [userId]
    );
    await connection.commit();
    response.json({ message: 'Password updated.' });
  } catch (error) {
    if (connection) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error('Could not roll back password reset:', rollbackError);
      }
    }
    console.error('Password reset failed:', error);
    response.status(500).json({ error: 'Unable to update the password right now.' });
  } finally {
    if (connection) connection.release();
  }
});

app.get('/api/me', requireLogin, function (request, response) {
  response.json({ username: request.session.username });
});

function sqlLiteral(value) {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'number') return String(value);
  if (value instanceof Date) return "'" + value.toISOString().slice(0, 19).replace('T', ' ') + "'";
  return "'" + String(value).replace(/\\/g, '\\\\').replace(/'/g, "''") + "'";
}

app.get('/api/backup', requireLogin, async function (request, response) {
  const tables = [
    'users', 'customers', 'suppliers', 'orders', 'order_items', 'inventory_items',
    'invoices', 'invoice_items', 'purchase_entries', 'purchase_items',
    'quotations', 'quotation_line_items', 'report_headers',
    'legacy_imports', 'legacy_import_maps'
  ];
  try {
    var output = [
      '-- Tailoring ERP MySQL backup',
      '-- Generated: ' + new Date().toISOString(),
      'CREATE DATABASE IF NOT EXISTS `tailoring_erp` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;',
      'USE `tailoring_erp`;',
      'SET FOREIGN_KEY_CHECKS=0;'
    ];
    for (const table of tables) {
      const [rows] = await pool.query('SELECT * FROM `' + table + '`');
      output.push('DELETE FROM `' + table + '`;');
      if (!rows.length) continue;
      const columns = Object.keys(rows[0]);
      for (const row of rows) {
        output.push(
          'INSERT INTO `' + table + '` (`' + columns.join('`, `') + '`) VALUES (' +
          columns.map(function (column) { return sqlLiteral(row[column]); }).join(', ') +
          ');'
        );
      }
    }
    output.push('SET FOREIGN_KEY_CHECKS=1;');
    const filename = 'tailoring-erp-' + new Date().toISOString().slice(0, 10) + '.sql';
    response.setHeader('Content-Type', 'application/sql; charset=utf-8');
    response.setHeader('Content-Disposition', 'attachment; filename="' + filename + '"');
    response.send(output.join('\n'));
  } catch (error) {
    console.error('Database backup failed:', error);
    response.status(500).json({ error: 'Could not create the database backup.' });
  }
});

app.get('/api/dashboard-data', requireLogin, async function (request, response) {
  const results = await Promise.all([
    pool.query('SELECT id, name, phone, email FROM customers ORDER BY id DESC'),
    pool.query(
      `SELECT o.id, o.order_number AS orderNumber, o.customer_id AS customerId,
        c.name AS customerName, c.phone AS customerPhone, o.item_name AS itemName,
        DATE_FORMAT(COALESCE(o.order_date, DATE(o.created_at)), '%Y-%m-%d') AS orderDate,
        DATE_FORMAT(o.due_date, '%Y-%m-%d') AS dueDate, o.amount, o.status
        , o.advance_paid AS advancePaid, o.notes
       FROM orders o JOIN customers c ON c.id = o.customer_id
       ORDER BY o.id DESC`
    ),
    pool.query(
      `SELECT id, name, category, quantity, unit, reorder_level AS reorderLevel, unit_cost AS unitCost,
        sale_rate AS saleRate, gst_percent AS gstPercent
       FROM inventory_items ORDER BY id DESC`
    ),
    pool.query(
      `SELECT i.id, i.invoice_number AS invoiceNumber, i.customer_id AS customerId,
        c.name AS customerName, c.phone AS customerPhone,
        DATE_FORMAT(COALESCE(i.bill_date, DATE(i.created_at)), '%Y-%m-%d') AS billDate,
        DATE_FORMAT(COALESCE(i.bill_date, DATE(i.created_at)), '%Y-%m-%d') AS issuedDate,
        DATE_FORMAT(i.due_date, '%Y-%m-%d') AS dueDate, i.subtotal,
        i.tax_amount AS taxAmount, i.discount, i.amount, i.paid_amount AS paidAmount,
        i.payment_category AS paymentCategory, i.payment_mode AS paymentMode,
        DATE_FORMAT(i.payment_date, '%Y-%m-%d') AS paymentDate, i.status, i.notes
       FROM invoices i JOIN customers c ON c.id = i.customer_id
       ORDER BY i.id DESC`
    ),
    pool.query(
      `SELECT id, supplier_name AS supplierName, invoice_number AS invoiceNumber,
        DATE_FORMAT(purchase_date, '%Y-%m-%d') AS purchaseDate, subtotal,
        tax_amount AS taxAmount, discount, amount, paid_amount AS paidAmount,
        pending_amount AS pendingAmount, payment_category AS paymentCategory,
        payment_mode AS paymentMode, DATE_FORMAT(payment_date, '%Y-%m-%d') AS paymentDate,
        notes
       FROM purchase_entries ORDER BY purchase_date DESC, id DESC`
    ),
    pool.query(
      `SELECT q.id, q.quote_number AS quoteNumber, q.customer_id AS customerId,
        c.name AS customerName, c.phone AS customerPhone,
        DATE_FORMAT(COALESCE(q.quote_date, DATE(q.created_at)), '%Y-%m-%d') AS quotedDate,
        DATE_FORMAT(q.valid_until, '%Y-%m-%d') AS validUntil, q.subtotal,
        q.tax_amount AS taxAmount, q.discount, q.amount, q.status, q.notes
       FROM quotations q JOIN customers c ON c.id = q.customer_id
       ORDER BY q.created_at DESC, q.id DESC`
    ),
    pool.query(
      `SELECT id, purchase_id AS purchaseId, item_name AS itemName, quantity,
        unit_rate AS unitRate, gst_percent AS gstPercent, base_amount AS baseAmount,
        tax_amount AS taxAmount, line_total AS lineTotal
       FROM purchase_items ORDER BY id`
    ),
    pool.query(
      `SELECT id, invoice_id AS invoiceId, item_name AS itemName, quantity,
        unit_rate AS unitRate, gst_percent AS gstPercent, base_amount AS baseAmount,
        tax_amount AS taxAmount, line_total AS lineTotal
       FROM invoice_items ORDER BY id`
    ),
    pool.query(
      `SELECT id, quotation_id AS quotationId, item_name AS itemName, quantity,
        unit_rate AS unitRate, gst_percent AS gstPercent, base_amount AS baseAmount,
        tax_amount AS taxAmount, line_total AS lineTotal
       FROM quotation_line_items ORDER BY id`
    ),
    pool.query(
      `SELECT id, order_id AS orderId, item_name AS itemName, quantity,
        unit_rate AS unitRate, line_total AS lineTotal, measurements
       FROM order_items ORDER BY id`
    ),
    pool.query(
      `SELECT id, name, status, terms_conditions AS termsConditions,
        bank_details AS bankDetails, signature
       FROM report_headers ORDER BY name`
    ),
    pool.query(
      `SELECT id, name, status, mobile, email, gst_number AS gstNumber
       FROM suppliers ORDER BY id DESC`
    )
  ]);
  const attachItems = function (records, items, foreignKey, recordIdKey) {
    const itemsByRecord = new Map();
    items.forEach(function (item) {
      const recordId = Number(item[foreignKey]);
      if (!itemsByRecord.has(recordId)) itemsByRecord.set(recordId, []);
      itemsByRecord.get(recordId).push(item);
    });
    records.forEach(function (record) {
      record.items = itemsByRecord.get(Number(record.id)) || [];
    });
  };
  attachItems(results[1][0], results[9][0], 'orderId', 'id');
  attachItems(results[3][0], results[7][0], 'invoiceId', 'id');
  attachItems(results[4][0], results[6][0], 'purchaseId', 'id');
  attachItems(results[5][0], results[8][0], 'quotationId', 'id');
  response.json({
    customers: results[0][0],
    orders: results[1][0],
    inventory: results[2][0],
    invoices: results[3][0],
    purchases: results[4][0],
    quotations: results[5][0],
    reportHeaders: results[10][0],
    suppliers: results[11][0]
  });
});

function trimmedString(value, maximumLength) {
  return typeof value === 'string' && value.trim().length <= maximumLength
    ? value.trim()
    : null;
}

function validDate(value) {
  if (value === '' || value === null || value === undefined) return true;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validAmount(value) {
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 && amount <= 9999999999.99;
}

function validId(value) {
  return Number.isSafeInteger(Number(value)) && Number(value) > 0;
}

function roundedMoney(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function parseLineItems(value, allowTax, fallbackName, fallbackAmount) {
  let items = value;
  if (!Array.isArray(items) && fallbackAmount !== null && fallbackAmount !== undefined &&
      validAmount(fallbackAmount)) {
    items = [{
      itemName: fallbackName || 'Tailoring service',
      quantity: 1,
      unitRate: Number(fallbackAmount),
      gstPercent: 0
    }];
  }
  if (!Array.isArray(items) || items.length < 1 || items.length > 30) return null;

  const parsed = [];
  for (const item of items) {
    if (!item || typeof item !== 'object') return null;
    const itemName = trimmedString(item.itemName, 150);
    const quantity = Number(item.quantity);
    const unitRate = Number(item.unitRate);
    const gstPercent = allowTax ? Number(item.gstPercent || 0) : 0;
    const measurements = trimmedString(item.measurements || '', 4000);
    if (!itemName || !itemName.length ||
        !Number.isFinite(quantity) || quantity <= 0 || quantity > 999999 ||
        !validAmount(unitRate) || !Number.isFinite(gstPercent) || gstPercent < 0 || gstPercent > 100 ||
        measurements === null) {
      return null;
    }
    const baseAmount = roundedMoney(quantity * unitRate);
    const taxAmount = roundedMoney(baseAmount * gstPercent / 100);
    const lineTotal = roundedMoney(baseAmount + taxAmount);
    if (!validAmount(baseAmount) || !validAmount(taxAmount) || !validAmount(lineTotal)) return null;
    parsed.push({
      itemName: itemName,
      quantity: quantity,
      unitRate: unitRate,
      gstPercent: gstPercent,
      baseAmount: baseAmount,
      taxAmount: taxAmount,
      lineTotal: lineTotal,
      measurements: measurements || null
    });
  }

  return parsed;
}

function calculateTotals(items, discountValue) {
  const subtotal = roundedMoney(items.reduce(function (sum, item) {
    return sum + item.baseAmount;
  }, 0));
  const taxAmount = roundedMoney(items.reduce(function (sum, item) {
    return sum + item.taxAmount;
  }, 0));
  const discount = Number(discountValue || 0);
  const grossAmount = roundedMoney(subtotal + taxAmount);
  if (!validAmount(discount) || discount > grossAmount) return null;
  const amount = roundedMoney(grossAmount - discount);
  if (!validAmount(subtotal) || !validAmount(taxAmount) || !validAmount(amount)) return null;
  return { subtotal: subtotal, taxAmount: taxAmount, discount: discount, amount: amount };
}

function paymentValue(value, allowedValues) {
  if (value === '' || value === null || value === undefined) return null;
  return typeof value === 'string' && allowedValues.includes(value) ? value : undefined;
}

async function withTransaction(handler) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await handler(connection);
    await connection.commit();
    return result;
  } catch (error) {
    try {
      await connection.rollback();
    } catch (rollbackError) {
      console.error('Could not roll back transaction:', rollbackError);
    }
    throw error;
  } finally {
    connection.release();
  }
}

async function storeLineItems(connection, table, foreignKey, recordId, items, includeMeasurements) {
  const columns = [
    foreignKey, 'item_name', 'quantity', 'unit_rate', 'gst_percent',
    'base_amount', 'tax_amount', 'line_total'
  ];
  if (includeMeasurements) columns.push('measurements');
  const placeholders = columns.map(function () { return '?'; }).join(', ');
  const sql = 'INSERT INTO ' + table + ' (' + columns.join(', ') + ') VALUES (' + placeholders + ')';
  for (const item of items) {
    const values = [
      recordId, item.itemName, item.quantity, item.unitRate, item.gstPercent,
      item.baseAmount, item.taxAmount, item.lineTotal
    ];
    if (includeMeasurements) values.push(item.measurements);
    await connection.execute(sql, values);
  }
}

function validatedNotes(value) {
  return trimmedString(value || '', 4000);
}

app.post('/api/customers', requireLogin, async function (request, response) {
  const name = trimmedString(request.body.name, 120);
  const phone = trimmedString(request.body.phone || '', 30);
  const email = trimmedString(request.body.email || '', 254);
  if (!name || !name.length || phone === null || email === null ||
      (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    return response.status(400).json({ error: 'Enter a customer name and valid contact details.' });
  }
  const [result] = await pool.execute(
    'INSERT INTO customers (name, phone, email) VALUES (?, ?, ?)',
    [name, phone || null, email || null]
  );
  response.status(201).json({ id: result.insertId });
});

app.put('/api/customers/:id', requireLogin, async function (request, response) {
  const id = Number(request.params.id);
  const name = trimmedString(request.body.name, 120);
  const phone = trimmedString(request.body.phone || '', 30);
  const email = trimmedString(request.body.email || '', 254);
  if (!validId(id) || !name || phone === null || email === null ||
      (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    return response.status(400).json({ error: 'Enter a customer name and valid contact details.' });
  }
  const [result] = await pool.execute(
    'UPDATE customers SET name = ?, phone = ?, email = ? WHERE id = ?',
    [name, phone || null, email || null, id]
  );
  if (!result.affectedRows) return response.status(404).json({ error: 'Customer not found.' });
  response.json({ id: id });
});

app.post('/api/suppliers', requireLogin, async function (request, response) {
  const name = trimmedString(request.body.name, 200);
  const status = request.body.status || 'Active';
  const mobile = trimmedString(request.body.mobile, 30);
  const email = trimmedString(request.body.email || '', 254);
  const gstNumber = trimmedString(request.body.gstNumber || '', 15);
  const validEmail = email !== null && (!email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email));
  const validGstNumber = gstNumber !== null && (!gstNumber ||
    /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstNumber.toUpperCase()));
  if (!name || !name.length || !mobile || !mobile.length || !validEmail || !validGstNumber ||
      !['Active', 'Inactive'].includes(status)) {
    return response.status(400).json({ error: 'Enter a supplier name, mobile number, valid email, GST number, and status.' });
  }
  const [result] = await pool.execute(
    'INSERT INTO suppliers (name, status, mobile, email, gst_number) VALUES (?, ?, ?, ?, ?)',
    [name, status, mobile, email || null, gstNumber ? gstNumber.toUpperCase() : null]
  );
  response.status(201).json({ id: result.insertId });
});

app.put('/api/suppliers/:id', requireLogin, async function (request, response) {
  const id = Number(request.params.id);
  const name = trimmedString(request.body.name, 200);
  const status = request.body.status;
  const mobile = trimmedString(request.body.mobile, 30);
  const email = trimmedString(request.body.email || '', 254);
  const gstNumber = trimmedString(request.body.gstNumber || '', 15);
  const validEmail = email !== null && (!email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email));
  const validGstNumber = gstNumber !== null && (!gstNumber ||
    /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstNumber.toUpperCase()));
  if (!validId(id) || !name || !name.length || !mobile || !mobile.length ||
      !validEmail || !validGstNumber || !['Active', 'Inactive'].includes(status)) {
    return response.status(400).json({ error: 'Enter a supplier name, mobile number, valid email, GST number, and status.' });
  }
  const [result] = await pool.execute(
    'UPDATE suppliers SET name = ?, status = ?, mobile = ?, email = ?, gst_number = ? WHERE id = ?',
    [name, status, mobile, email || null, gstNumber ? gstNumber.toUpperCase() : null, id]
  );
  if (!result.affectedRows) return response.status(404).json({ error: 'Supplier not found.' });
  response.json({ id: id });
});

app.post('/api/orders', requireLogin, async function (request, response) {
  const customerId = Number(request.body.customerId);
  const items = parseLineItems(request.body.items, false, request.body.itemName, request.body.amount);
  const totals = items && calculateTotals(items, 0);
  const itemName = items && trimmedString(items.map(function (item) { return item.itemName; }).join(', '), 150);
  const orderDate = request.body.orderDate || null;
  const dueDate = request.body.dueDate || null;
  const advancePaid = Number(request.body.advancePaid || 0);
  const notes = validatedNotes(request.body.notes);
  const status = request.body.status || 'In progress';
  if (!validId(customerId) || !items || !totals || !itemName || !itemName.length ||
      !validDate(orderDate) || !validDate(dueDate) ||
      !validAmount(advancePaid) || advancePaid > totals.amount || notes === null ||
      !['In progress', 'Ready', 'Completed', 'Cancelled'].includes(status)) {
    return response.status(400).json({ error: 'Check the customer, dates, garment details, advance payment, and status.' });
  }
  const result = await withTransaction(async function (connection) {
    const [insert] = await connection.execute(
      `INSERT INTO orders
        (customer_id, item_name, order_date, due_date, amount, advance_paid, status, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [customerId, itemName, orderDate, dueDate, totals.amount, advancePaid, status, notes || null]
    );
    const orderNumber = 'ORD-' + String(insert.insertId).padStart(4, '0');
    await connection.execute('UPDATE orders SET order_number = ? WHERE id = ?', [orderNumber, insert.insertId]);
    await storeLineItems(connection, 'order_items', 'order_id', insert.insertId, items, true);
    return { id: insert.insertId, orderNumber: orderNumber };
  });
  response.status(201).json(result);
});

app.put('/api/orders/:id', requireLogin, async function (request, response) {
  const id = Number(request.params.id);
  const customerId = Number(request.body.customerId);
  const items = parseLineItems(request.body.items, false, request.body.itemName, request.body.amount);
  const totals = items && calculateTotals(items, 0);
  const itemName = items && trimmedString(items.map(function (item) { return item.itemName; }).join(', '), 150);
  const orderDate = request.body.orderDate || null;
  const dueDate = request.body.dueDate || null;
  const advancePaid = Number(request.body.advancePaid || 0);
  const notes = validatedNotes(request.body.notes);
  const status = request.body.status || 'In progress';
  if (!validId(id) || !validId(customerId) || !items || !totals || !itemName || !itemName.length ||
      !validDate(orderDate) || !validDate(dueDate) ||
      !validAmount(advancePaid) || advancePaid > totals.amount || notes === null ||
      !['In progress', 'Ready', 'Completed', 'Cancelled'].includes(status)) {
    return response.status(400).json({ error: 'Check the customer, dates, garment details, advance payment, and status.' });
  }
  const result = await withTransaction(async function (connection) {
    const [existing] = await connection.execute('SELECT id FROM orders WHERE id = ? LIMIT 1', [id]);
    if (!existing.length) return null;
    await connection.execute(
      `UPDATE orders SET customer_id = ?, item_name = ?, order_date = ?, due_date = ?,
       amount = ?, advance_paid = ?, status = ?, notes = ? WHERE id = ?`,
      [customerId, itemName, orderDate, dueDate, totals.amount, advancePaid, status, notes || null, id]
    );
    await connection.execute('DELETE FROM order_items WHERE order_id = ?', [id]);
    await storeLineItems(connection, 'order_items', 'order_id', id, items, true);
    return { id: id };
  });
  if (!result) return response.status(404).json({ error: 'Order not found.' });
  response.json(result);
});

app.post('/api/inventory', requireLogin, async function (request, response) {
  const name = trimmedString(request.body.name, 150);
  const category = trimmedString(request.body.category, 80);
  const unit = trimmedString(request.body.unit || 'pcs', 20);
  const quantity = Number(request.body.quantity);
  const reorderLevel = Number(request.body.reorderLevel);
  const saleRate = Number(request.body.saleRate || 0);
  const gstPercent = Number(request.body.gstPercent || 0);
  if (!name || !name.length || !category || !category.length || !unit || !unit.length ||
      !Number.isFinite(quantity) || quantity < 0 || quantity > 9999999999 ||
      !Number.isFinite(reorderLevel) || reorderLevel < 0 || reorderLevel > 9999999999 ||
      !validAmount(request.body.unitCost) || !validAmount(saleRate) ||
      !Number.isFinite(gstPercent) || gstPercent < 0 || gstPercent > 100) {
    return response.status(400).json({ error: 'Check the item, category, quantities, rates, GST, and reorder level.' });
  }
  const [result] = await pool.execute(
    `INSERT INTO inventory_items (name, category, quantity, unit, reorder_level, unit_cost, sale_rate, gst_percent)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [name, category, quantity, unit, reorderLevel, Number(request.body.unitCost), saleRate, gstPercent]
  );
  response.status(201).json({ id: result.insertId });
});

app.put('/api/inventory/:id', requireLogin, async function (request, response) {
  const id = Number(request.params.id);
  const name = trimmedString(request.body.name, 150);
  const category = trimmedString(request.body.category, 80);
  const unit = trimmedString(request.body.unit || 'pcs', 20);
  const quantity = Number(request.body.quantity);
  const reorderLevel = Number(request.body.reorderLevel);
  const saleRate = Number(request.body.saleRate || 0);
  const gstPercent = Number(request.body.gstPercent || 0);
  if (!validId(id) || !name || !category || !unit ||
      !Number.isFinite(quantity) || quantity < 0 || quantity > 9999999999 ||
      !Number.isFinite(reorderLevel) || reorderLevel < 0 || reorderLevel > 9999999999 ||
      !validAmount(request.body.unitCost) || !validAmount(saleRate) ||
      !Number.isFinite(gstPercent) || gstPercent < 0 || gstPercent > 100) {
    return response.status(400).json({ error: 'Check the item, category, quantities, rates, GST, and reorder level.' });
  }
  const [result] = await pool.execute(
    `UPDATE inventory_items SET name = ?, category = ?, quantity = ?, unit = ?,
     reorder_level = ?, unit_cost = ?, sale_rate = ?, gst_percent = ? WHERE id = ?`,
    [name, category, quantity, unit, reorderLevel, Number(request.body.unitCost), saleRate, gstPercent, id]
  );
  if (!result.affectedRows) return response.status(404).json({ error: 'Inventory item not found.' });
  response.json({ id: id });
});

app.post('/api/invoices', requireLogin, async function (request, response) {
  const customerId = Number(request.body.customerId);
  const billDate = request.body.billDate || null;
  const dueDate = request.body.dueDate || null;
  const paymentDate = request.body.paymentDate || null;
  const items = parseLineItems(request.body.items, true, 'Sales bill', request.body.amount);
  const totals = items && calculateTotals(items, request.body.discount);
  const paidAmount = Number(request.body.paidAmount || 0);
  const paymentCategory = paymentValue(request.body.paymentCategory, ['Cash', 'Bank', 'Online', 'Other', 'Offline', 'Bank Transfer']);
  const paymentMode = paymentValue(request.body.paymentMode, [
    'Cash', 'UPI', 'Card', 'Bank Transfer', 'Cheque', 'Bank Transfer (NEFT/RTGS/IMPS)', 'Other'
  ]);
  const notes = validatedNotes(request.body.notes);
  if (!validId(customerId) || !items || !totals ||
      !validDate(billDate) || !validDate(dueDate) || !validDate(paymentDate) ||
      !validAmount(paidAmount) || paidAmount > totals.amount ||
      paymentCategory === undefined || paymentMode === undefined || notes === null) {
    return response.status(400).json({ error: 'Check the customer, bill dates, items, discount, payment, and notes.' });
  }
  const status = paidAmount === 0 ? 'Unpaid' : paidAmount >= totals.amount ? 'Paid' : 'Partially paid';
  const result = await withTransaction(async function (connection) {
    const [insert] = await connection.execute(
      `INSERT INTO invoices
        (customer_id, bill_date, due_date, subtotal, tax_amount, discount, amount,
         paid_amount, payment_category, payment_mode, payment_date, status, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [customerId, billDate, dueDate, totals.subtotal, totals.taxAmount, totals.discount,
        totals.amount, paidAmount, paymentCategory, paymentMode, paymentDate, status, notes || null]
    );
    const invoiceNumber = 'BILL-' + String(insert.insertId).padStart(4, '0');
    await connection.execute('UPDATE invoices SET invoice_number = ? WHERE id = ?', [invoiceNumber, insert.insertId]);
    await storeLineItems(connection, 'invoice_items', 'invoice_id', insert.insertId, items, false);
    return { id: insert.insertId, invoiceNumber: invoiceNumber };
  });
  response.status(201).json(result);
});

app.put('/api/invoices/:id', requireLogin, async function (request, response) {
  const id = Number(request.params.id);
  const customerId = Number(request.body.customerId);
  const billDate = request.body.billDate || null;
  const dueDate = request.body.dueDate || null;
  const paymentDate = request.body.paymentDate || null;
  const items = parseLineItems(request.body.items, true, 'Sales bill', request.body.amount);
  const totals = items && calculateTotals(items, request.body.discount);
  const paidAmount = Number(request.body.paidAmount || 0);
  const paymentCategory = paymentValue(request.body.paymentCategory, ['Cash', 'Bank', 'Online', 'Other', 'Offline', 'Bank Transfer']);
  const paymentMode = paymentValue(request.body.paymentMode, [
    'Cash', 'UPI', 'Card', 'Bank Transfer', 'Cheque', 'Bank Transfer (NEFT/RTGS/IMPS)', 'Other'
  ]);
  const notes = validatedNotes(request.body.notes);
  if (!validId(id) || !validId(customerId) || !items || !totals ||
      !validDate(billDate) || !validDate(dueDate) || !validDate(paymentDate) ||
      !validAmount(paidAmount) || paidAmount > totals.amount ||
      paymentCategory === undefined || paymentMode === undefined || notes === null) {
    return response.status(400).json({ error: 'Check the customer, bill dates, items, discount, payment, and notes.' });
  }
  const status = paidAmount === 0 ? 'Unpaid' : paidAmount >= totals.amount ? 'Paid' : 'Partially paid';
  const result = await withTransaction(async function (connection) {
    const [existing] = await connection.execute('SELECT id FROM invoices WHERE id = ? LIMIT 1', [id]);
    if (!existing.length) return null;
    await connection.execute(
      `UPDATE invoices SET customer_id = ?, bill_date = ?, due_date = ?, subtotal = ?,
       tax_amount = ?, discount = ?, amount = ?, paid_amount = ?, payment_category = ?,
       payment_mode = ?, payment_date = ?, status = ?, notes = ? WHERE id = ?`,
      [customerId, billDate, dueDate, totals.subtotal, totals.taxAmount, totals.discount,
        totals.amount, paidAmount, paymentCategory, paymentMode, paymentDate, status, notes || null, id]
    );
    await connection.execute('DELETE FROM invoice_items WHERE invoice_id = ?', [id]);
    await storeLineItems(connection, 'invoice_items', 'invoice_id', id, items, false);
    return { id: id };
  });
  if (!result) return response.status(404).json({ error: 'Invoice not found.' });
  response.json(result);
});

app.post('/api/purchases', requireLogin, async function (request, response) {
  const supplierName = trimmedString(request.body.supplierName, 200);
  const invoiceNumber = trimmedString(request.body.invoiceNumber || '', 50);
  const purchaseDate = request.body.purchaseDate;
  const paymentDate = request.body.paymentDate || null;
  const items = parseLineItems(request.body.items, true, 'Purchase item', request.body.amount);
  const totals = items && calculateTotals(items, request.body.discount);
  const paidAmount = Number(request.body.paidAmount || 0);
  const paymentCategory = paymentValue(request.body.paymentCategory, ['Cash', 'Bank', 'Online', 'Other', 'Offline', 'Bank Transfer']);
  const paymentMode = paymentValue(request.body.paymentMode, [
    'Cash', 'UPI', 'Card', 'Bank Transfer', 'Cheque', 'Bank Transfer (NEFT/RTGS/IMPS)', 'Other'
  ]);
  const notes = validatedNotes(request.body.notes);
  if (!supplierName || !supplierName.length || invoiceNumber === null || !validDate(purchaseDate) ||
      !purchaseDate || !items || !totals || !validDate(paymentDate) ||
      !validAmount(paidAmount) || paidAmount > totals.amount ||
      paymentCategory === undefined || paymentMode === undefined || notes === null) {
    return response.status(400).json({ error: 'Check the supplier, purchase date, items, discount, payment, and notes.' });
  }
  const result = await withTransaction(async function (connection) {
    const [insert] = await connection.execute(
      `INSERT INTO purchase_entries
        (supplier_name, invoice_number, purchase_date, subtotal, tax_amount, discount,
         amount, paid_amount, pending_amount, payment_category, payment_mode, payment_date, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [supplierName, invoiceNumber || null, purchaseDate, totals.subtotal, totals.taxAmount,
        totals.discount, totals.amount, paidAmount, roundedMoney(totals.amount - paidAmount),
        paymentCategory, paymentMode, paymentDate, notes || null]
    );
    await storeLineItems(connection, 'purchase_items', 'purchase_id', insert.insertId, items, false);
    return { id: insert.insertId };
  });
  response.status(201).json(result);
});

app.put('/api/purchases/:id', requireLogin, async function (request, response) {
  const id = Number(request.params.id);
  const supplierName = trimmedString(request.body.supplierName, 200);
  const invoiceNumber = trimmedString(request.body.invoiceNumber || '', 50);
  const purchaseDate = request.body.purchaseDate;
  const paymentDate = request.body.paymentDate || null;
  const items = parseLineItems(request.body.items, true, 'Purchase item', request.body.amount);
  const totals = items && calculateTotals(items, request.body.discount);
  const paidAmount = Number(request.body.paidAmount || 0);
  const paymentCategory = paymentValue(request.body.paymentCategory, ['Cash', 'Bank', 'Online', 'Other', 'Offline', 'Bank Transfer']);
  const paymentMode = paymentValue(request.body.paymentMode, [
    'Cash', 'UPI', 'Card', 'Bank Transfer', 'Cheque', 'Bank Transfer (NEFT/RTGS/IMPS)', 'Other'
  ]);
  const notes = validatedNotes(request.body.notes);
  if (!validId(id) || !supplierName || invoiceNumber === null || !validDate(purchaseDate) ||
      !purchaseDate || !items || !totals || !validDate(paymentDate) ||
      !validAmount(paidAmount) || paidAmount > totals.amount ||
      paymentCategory === undefined || paymentMode === undefined || notes === null) {
    return response.status(400).json({ error: 'Check the supplier, purchase date, items, discount, payment, and notes.' });
  }
  const result = await withTransaction(async function (connection) {
    const [existing] = await connection.execute('SELECT id FROM purchase_entries WHERE id = ? LIMIT 1', [id]);
    if (!existing.length) return null;
    await connection.execute(
      `UPDATE purchase_entries SET supplier_name = ?, invoice_number = ?, purchase_date = ?,
       subtotal = ?, tax_amount = ?, discount = ?, amount = ?, paid_amount = ?, pending_amount = ?,
       payment_category = ?, payment_mode = ?, payment_date = ?, notes = ? WHERE id = ?`,
      [supplierName, invoiceNumber || null, purchaseDate, totals.subtotal, totals.taxAmount,
        totals.discount, totals.amount, paidAmount, roundedMoney(totals.amount - paidAmount),
        paymentCategory, paymentMode, paymentDate, notes || null, id]
    );
    await connection.execute('DELETE FROM purchase_items WHERE purchase_id = ?', [id]);
    await storeLineItems(connection, 'purchase_items', 'purchase_id', id, items, false);
    return { id: id };
  });
  if (!result) return response.status(404).json({ error: 'Purchase not found.' });
  response.json(result);
});

app.post('/api/quotations', requireLogin, async function (request, response) {
  const customerId = Number(request.body.customerId);
  const quoteDate = request.body.quoteDate || null;
  const validUntil = request.body.validUntil || null;
  const items = parseLineItems(request.body.items, true, 'Quotation item', request.body.amount);
  const totals = items && calculateTotals(items, request.body.discount);
  const status = request.body.status || 'Draft';
  const notes = validatedNotes(request.body.notes);
  if (!validId(customerId) || !items || !totals || !validDate(quoteDate) || !validDate(validUntil) ||
      (quoteDate && validUntil && validUntil < quoteDate) ||
      !['Draft', 'Sent', 'Accepted', 'Rejected'].includes(status) || notes === null) {
    return response.status(400).json({ error: 'Check the customer, quotation dates, items, discount, and status.' });
  }
  const result = await withTransaction(async function (connection) {
    const [insert] = await connection.execute(
      `INSERT INTO quotations
        (customer_id, quote_date, valid_until, subtotal, tax_amount, discount, amount, status, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [customerId, quoteDate, validUntil, totals.subtotal, totals.taxAmount,
        totals.discount, totals.amount, status, notes || null]
    );
    const quoteNumber = 'QUO-' + String(insert.insertId).padStart(4, '0');
    await connection.execute('UPDATE quotations SET quote_number = ? WHERE id = ?', [quoteNumber, insert.insertId]);
    await storeLineItems(connection, 'quotation_line_items', 'quotation_id', insert.insertId, items, false);
    return { id: insert.insertId, quoteNumber: quoteNumber };
  });
  response.status(201).json(result);
});

app.put('/api/quotations/:id', requireLogin, async function (request, response) {
  const id = Number(request.params.id);
  const customerId = Number(request.body.customerId);
  const quoteDate = request.body.quoteDate || null;
  const validUntil = request.body.validUntil || null;
  const items = parseLineItems(request.body.items, true, 'Quotation item', request.body.amount);
  const totals = items && calculateTotals(items, request.body.discount);
  const status = request.body.status || 'Draft';
  const notes = validatedNotes(request.body.notes);
  if (!validId(id) || !validId(customerId) || !items || !totals ||
      !validDate(quoteDate) || !validDate(validUntil) ||
      (quoteDate && validUntil && validUntil < quoteDate) ||
      !['Draft', 'Sent', 'Accepted', 'Rejected'].includes(status) || notes === null) {
    return response.status(400).json({ error: 'Check the customer, quotation dates, items, discount, and status.' });
  }
  const result = await withTransaction(async function (connection) {
    const [existing] = await connection.execute('SELECT id FROM quotations WHERE id = ? LIMIT 1', [id]);
    if (!existing.length) return null;
    await connection.execute(
      `UPDATE quotations SET customer_id = ?, quote_date = ?, valid_until = ?, subtotal = ?,
       tax_amount = ?, discount = ?, amount = ?, status = ?, notes = ? WHERE id = ?`,
      [customerId, quoteDate, validUntil, totals.subtotal, totals.taxAmount,
        totals.discount, totals.amount, status, notes || null, id]
    );
    await connection.execute('DELETE FROM quotation_line_items WHERE quotation_id = ?', [id]);
    await storeLineItems(connection, 'quotation_line_items', 'quotation_id', id, items, false);
    return { id: id };
  });
  if (!result) return response.status(404).json({ error: 'Quotation not found.' });
  response.json(result);
});

app.post('/api/report-headers', requireLogin, async function (request, response) {
  const name = request.body.name;
  const status = request.body.status || 'Active';
  const termsConditions = trimmedString(request.body.termsConditions || '', 10000);
  const bankDetails = trimmedString(request.body.bankDetails || '', 5000);
  const signature = trimmedString(request.body.signature || '', 500);
  if (!['Invoice', 'Quotation'].includes(name) || !['Active', 'Inactive'].includes(status) ||
      termsConditions === null || bankDetails === null || signature === null) {
    return response.status(400).json({ error: 'Check the report type, status, and header details.' });
  }
  try {
    const [result] = await pool.execute(
      `INSERT INTO report_headers (name, status, terms_conditions, bank_details, signature)
       VALUES (?, ?, ?, ?, ?)`,
      [name, status, termsConditions || null, bankDetails || null, signature || null]
    );
    response.status(201).json({ id: result.insertId });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      return response.status(409).json({ error: 'A report header already exists for this document type.' });
    }
    throw error;
  }
});

app.put('/api/report-headers/:id', requireLogin, async function (request, response) {
  const id = Number(request.params.id);
  const name = request.body.name;
  const status = request.body.status;
  const termsConditions = trimmedString(request.body.termsConditions || '', 10000);
  const bankDetails = trimmedString(request.body.bankDetails || '', 5000);
  const signature = trimmedString(request.body.signature || '', 500);
  if (!validId(id) || !['Invoice', 'Quotation'].includes(name) ||
      !['Active', 'Inactive'].includes(status) ||
      termsConditions === null || bankDetails === null || signature === null) {
    return response.status(400).json({ error: 'Check the report type, status, and header details.' });
  }
  try {
    const [result] = await pool.execute(
      `UPDATE report_headers
       SET name = ?, status = ?, terms_conditions = ?, bank_details = ?, signature = ?
       WHERE id = ?`,
      [name, status, termsConditions || null, bankDetails || null, signature || null, id]
    );
    if (!result.affectedRows) {
      const [existing] = await pool.execute('SELECT id FROM report_headers WHERE id = ? LIMIT 1', [id]);
      if (!existing.length) return response.status(404).json({ error: 'Report header not found.' });
    }
    response.json({ id: id });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      return response.status(409).json({ error: 'A report header already exists for this document type.' });
    }
    throw error;
  }
});

app.post('/api/logout', requireLogin, function (request, response) {
  request.session.destroy(function (error) {
    if (error) {
      console.error('Could not end sign-out session:', error);
      return response.status(500).json({ error: 'Unable to sign out.' });
    }
    response.clearCookie('tailoring.sid', {
      httpOnly: true,
      sameSite: 'strict',
      secure: isProduction
    });
    response.sendStatus(204);
  });
});

app.use(function (error, request, response, next) {
  console.error('Request failed:', error);
  if (response.headersSent) return next(error);
  if (error.type === 'entity.parse.failed') {
    const message = 'Request body must be a JSON object.';
    if (request.path.startsWith('/api/')) return response.status(400).json({ error: message });
    return response.status(400).send(message);
  }
  if (request.path.startsWith('/api/')) {
    return response.status(500).json({ error: 'The request could not be completed.' });
  }
  response.status(500).send('The request could not be completed.');
});

async function start() {
  await pool.query('SELECT id FROM users LIMIT 0');
  await pool.query('SELECT user_id FROM password_reset_tokens LIMIT 0');
  const port = Number(process.env.PORT || 3000);
  app.listen(port, '127.0.0.1', function () {
    console.log('Tailoring ERP is available at http://127.0.0.1:' + port);
  });
}

start().catch(async function (error) {
  console.error('Could not start the app. Check MySQL, .env, and db/schema.sql:', error.message);
  await pool.end();
  process.exit(1);
});
