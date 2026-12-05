require('dotenv').config();

const fs = require('node:fs');
const path = require('node:path');
const mysql = require('mysql2/promise');

async function ensureColumn(connection, table, column, definition) {
  const identifier = function (value) {
    if (!/^[a-z_]+$/.test(value)) throw new Error('Invalid database identifier.');
    return '`' + value + '`';
  };
  const [columns] = await connection.query(
    'SHOW COLUMNS FROM tailoring_erp.' + identifier(table) + ' LIKE ?',
    [column]
  );
  if (!columns.length) {
    await connection.query(
      'ALTER TABLE tailoring_erp.' + identifier(table) +
      ' ADD COLUMN ' + identifier(column) + ' ' + definition
    );
  }
}

async function main() {
  if (!process.env.DB_PASSWORD) {
    throw new Error('Run npm run setup-env first.');
  }

  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    multipleStatements: true
  });

  try {
    const sql = fs.readFileSync(path.join(__dirname, 'db', 'schema.sql'), 'utf8');
    await connection.query(sql);
    const [emailColumns] = await connection.query(
      "SHOW COLUMNS FROM tailoring_erp.users LIKE 'email'"
    );
    if (!emailColumns.length) {
      await connection.query(
        'ALTER TABLE tailoring_erp.users ADD COLUMN email VARCHAR(254) NULL AFTER username'
      );
    }

    const [emailIndexes] = await connection.query(
      "SHOW INDEX FROM tailoring_erp.users WHERE Key_name = 'uq_users_email'"
    );
    if (!emailIndexes.length) {
      await connection.query(
        'ALTER TABLE tailoring_erp.users ADD UNIQUE KEY uq_users_email (email)'
      );
    }

    const migrations = {
      orders: [
        ['order_date', 'DATE NULL'],
        ['advance_paid', 'DECIMAL(12,2) NOT NULL DEFAULT 0'],
        ['notes', 'TEXT NULL']
      ],
      inventory_items: [
        ['sale_rate', 'DECIMAL(12,2) NOT NULL DEFAULT 0'],
        ['gst_percent', 'DECIMAL(5,2) NOT NULL DEFAULT 0']
      ],
      invoices: [
        ['bill_date', 'DATE NULL'],
        ['subtotal', 'DECIMAL(12,2) NOT NULL DEFAULT 0'],
        ['tax_amount', 'DECIMAL(12,2) NOT NULL DEFAULT 0'],
        ['discount', 'DECIMAL(12,2) NOT NULL DEFAULT 0'],
        ['paid_amount', 'DECIMAL(12,2) NOT NULL DEFAULT 0'],
        ['payment_category', 'VARCHAR(40) NULL'],
        ['payment_mode', 'VARCHAR(40) NULL'],
        ['payment_date', 'DATE NULL'],
        ['notes', 'TEXT NULL']
      ],
      purchase_entries: [
        ['subtotal', 'DECIMAL(12,2) NOT NULL DEFAULT 0'],
        ['tax_amount', 'DECIMAL(12,2) NOT NULL DEFAULT 0'],
        ['discount', 'DECIMAL(12,2) NOT NULL DEFAULT 0'],
        ['payment_category', 'VARCHAR(40) NULL'],
        ['payment_mode', 'VARCHAR(40) NULL'],
        ['payment_date', 'DATE NULL'],
        ['notes', 'TEXT NULL']
      ],
      quotations: [
        ['quote_date', 'DATE NULL'],
        ['valid_until', 'DATE NULL'],
        ['subtotal', 'DECIMAL(12,2) NOT NULL DEFAULT 0'],
        ['tax_amount', 'DECIMAL(12,2) NOT NULL DEFAULT 0'],
        ['discount', 'DECIMAL(12,2) NOT NULL DEFAULT 0'],
        ['status', "ENUM('Draft', 'Sent', 'Accepted', 'Rejected') NOT NULL DEFAULT 'Draft'"],
        ['notes', 'TEXT NULL']
      ],
      order_items: [
        ['gst_percent', 'DECIMAL(5,2) NOT NULL DEFAULT 0'],
        ['base_amount', 'DECIMAL(12,2) NOT NULL DEFAULT 0'],
        ['tax_amount', 'DECIMAL(12,2) NOT NULL DEFAULT 0'],
        ['line_total', 'DECIMAL(12,2) NOT NULL DEFAULT 0'],
        ['measurements', 'TEXT NULL']
      ],
      invoice_items: [
        ['gst_percent', 'DECIMAL(5,2) NOT NULL DEFAULT 0'],
        ['base_amount', 'DECIMAL(12,2) NOT NULL DEFAULT 0'],
        ['tax_amount', 'DECIMAL(12,2) NOT NULL DEFAULT 0'],
        ['line_total', 'DECIMAL(12,2) NOT NULL DEFAULT 0']
      ],
      purchase_items: [
        ['gst_percent', 'DECIMAL(5,2) NOT NULL DEFAULT 0'],
        ['base_amount', 'DECIMAL(12,2) NOT NULL DEFAULT 0'],
        ['tax_amount', 'DECIMAL(12,2) NOT NULL DEFAULT 0'],
        ['line_total', 'DECIMAL(12,2) NOT NULL DEFAULT 0']
      ],
      quotation_line_items: [
        ['gst_percent', 'DECIMAL(5,2) NOT NULL DEFAULT 0'],
        ['base_amount', 'DECIMAL(12,2) NOT NULL DEFAULT 0'],
        ['tax_amount', 'DECIMAL(12,2) NOT NULL DEFAULT 0'],
        ['line_total', 'DECIMAL(12,2) NOT NULL DEFAULT 0']
      ]
    };
    for (const [table, columns] of Object.entries(migrations)) {
      for (const [column, definition] of columns) {
        await ensureColumn(connection, table, column, definition);
      }
    }

    await connection.query(
      "ALTER TABLE tailoring_erp.invoices MODIFY COLUMN status ENUM('Unpaid', 'Partially paid', 'Paid') NOT NULL DEFAULT 'Unpaid'"
    );
    await connection.query(
      'ALTER TABLE tailoring_erp.quotations MODIFY COLUMN quote_number VARCHAR(30) NULL'
    );
    await connection.query(
      `UPDATE tailoring_erp.orders
       SET order_date = DATE(created_at)
       WHERE order_date IS NULL`
    );
    await connection.query(
      `UPDATE tailoring_erp.invoices
       SET bill_date = COALESCE(bill_date, DATE(created_at)),
           subtotal = IF(subtotal = 0 AND amount > 0, amount, subtotal)
       WHERE bill_date IS NULL OR (subtotal = 0 AND amount > 0)`
    );
    await connection.query(
      `UPDATE tailoring_erp.purchase_entries
       SET subtotal = amount
       WHERE subtotal = 0 AND amount > 0`
    );
    await connection.query(
      `UPDATE tailoring_erp.quotations
       SET quote_date = COALESCE(quote_date, DATE(created_at)),
           subtotal = IF(subtotal = 0 AND amount > 0, amount, subtotal)
       WHERE quote_date IS NULL OR (subtotal = 0 AND amount > 0)`
    );
    await connection.query(
      `UPDATE tailoring_erp.order_items
       SET base_amount = ROUND(quantity * unit_rate, 2),
           line_total = ROUND(quantity * unit_rate, 2)
       WHERE line_total = 0 AND unit_rate > 0`
    );
    await connection.query(
      "INSERT IGNORE INTO tailoring_erp.report_headers (name, status) VALUES ('Invoice', 'Active'), ('Quotation', 'Active')"
    );

    console.log('Database tailoring_erp and application tables are ready.');
  } finally {
    await connection.end();
  }
}

main().catch(function (error) {
  console.error('Could not initialize MySQL:', error.message);
  process.exitCode = 1;
});
