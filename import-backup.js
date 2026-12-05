require('dotenv').config();

const fs = require('node:fs');
const path = require('node:path');
const mysql = require('mysql2/promise');

const allowedTables = new Set([
  'category_master',
  'customer_master',
  'product_master',
  'purchase_entry_items',
  'purchase_entry_master',
  'quotation_items',
  'quotation_master',
  'report_header_master',
  'sales_bill_items',
  'sales_bill_master',
  'supplier_master',
  'tailoring_order_items',
  'tailoring_orders',
  'unit_master'
]);
const skippedTables = new Set(['ci_sessions', 'login_master']);
const requiredTables = [
  'category_master',
  'customer_master',
  'product_master',
  'purchase_entry_master',
  'quotation_master',
  'sales_bill_master',
  'supplier_master',
  'tailoring_order_items',
  'tailoring_orders',
  'unit_master'
];

function splitSqlStatements(sql) {
  const statements = [];
  let start = 0;
  let quote = '';
  let lineComment = false;
  let blockComment = false;

  for (let index = 0; index < sql.length; index += 1) {
    const character = sql[index];
    const next = sql[index + 1];

    if (lineComment) {
      if (character === '\n') lineComment = false;
      continue;
    }
    if (blockComment) {
      if (character === '*' && next === '/') {
        blockComment = false;
        index += 1;
      }
      continue;
    }
    if (quote) {
      if ((quote === "'" || quote === '"') && character === '\\') {
        index += 1;
        continue;
      }
      if (character === quote) {
        if (next === quote) {
          index += 1;
        } else {
          quote = '';
        }
      }
      continue;
    }

    if (character === "'" || character === '"' || character === '`') {
      quote = character;
    } else if (character === '/' && next === '*') {
      blockComment = true;
      index += 1;
    } else if (character === '#' || (character === '-' && next === '-' &&
        (index + 2 === sql.length || /\s/.test(sql[index + 2])))) {
      lineComment = true;
      if (character === '-') index += 1;
    } else if (character === ';') {
      statements.push(sql.slice(start, index).trim());
      start = index + 1;
    }
  }

  if (quote || blockComment) throw new Error('The SQL backup has an unfinished quote or comment.');
  const finalStatement = sql.slice(start).trim();
  if (finalStatement) statements.push(finalStatement);
  return statements.filter(Boolean);
}

function stripLeadingComments(statement) {
  let result = statement.trim();
  let previous;
  do {
    previous = result;
    result = result
      .replace(/^(?:--[^\r\n]*(?:\r?\n|$)|#[^\r\n]*(?:\r?\n|$))\s*/, '')
      .replace(/^\/\*[\s\S]*?\*\/\s*/, '');
  } while (result !== previous);
  return result.trim();
}

function hasOnlyLiteralValues(payload) {
  let index = 0;
  function skipWhitespace() {
    while (/\s/.test(payload[index] || '')) index += 1;
  }
  function readValue() {
    if (payload[index] === "'") {
      index += 1;
      while (index < payload.length) {
        if (payload[index] === '\\') {
          index += 2;
        } else if (payload[index] === "'") {
          if (payload[index + 1] === "'") index += 2;
          else {
            index += 1;
            return true;
          }
        } else {
          index += 1;
        }
      }
      return false;
    }

    const literal = /^(?:NULL|[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?)(?=$|[\s,)])/i
      .exec(payload.slice(index));
    if (!literal) return false;
    index += literal[0].length;
    return true;
  }

  skipWhitespace();
  while (index < payload.length) {
    if (payload[index] !== '(') return false;
    index += 1;
    skipWhitespace();
    if (!readValue()) return false;
    while (true) {
      skipWhitespace();
      if (payload[index] === ',') {
        index += 1;
        skipWhitespace();
        if (!readValue()) return false;
      } else if (payload[index] === ')') {
        index += 1;
        break;
      } else {
        return false;
      }
    }
    skipWhitespace();
    if (index === payload.length) return true;
    if (payload[index] !== ',') return false;
    index += 1;
    skipWhitespace();
  }
  return false;
}

function filterBackupStatements(sql) {
  const statements = [];
  const createdTables = new Set();

  splitSqlStatements(sql).forEach(function (statement) {
    const clean = stripLeadingComments(statement);
    if (!clean) return;
    if (/^SET\s+FOREIGN_KEY_CHECKS\s*=\s*[01]$/i.test(clean)) {
      statements.push(clean);
      return;
    }

    const match = /^(DROP\s+TABLE\s+IF\s+EXISTS|CREATE\s+TABLE|INSERT\s+INTO)\s+`?([a-z0-9_]+)`?/i.exec(clean);
    if (!match) throw new Error('The backup contains an unsupported SQL statement.');
    const tableName = match[2].toLowerCase();
    if (skippedTables.has(tableName)) return;
    if (!allowedTables.has(tableName)) {
      throw new Error('The backup contains a table outside the approved import list.');
    }
    if (match[1].toUpperCase() === 'INSERT INTO') {
      const prefix = new RegExp(
        '^INSERT\\s+INTO\\s+`?' + tableName + '`?\\s+VALUES\\s*',
        'i'
      ).exec(clean);
      if (!prefix || !hasOnlyLiteralValues(clean.slice(prefix[0].length))) {
        throw new Error('The backup contains an unsupported data import statement.');
      }
    }
    if (match[1].toUpperCase() === 'CREATE TABLE') createdTables.add(tableName);
    statements.push(clean);
  });

  const missingTables = requiredTables.filter(function (tableName) {
    return !createdTables.has(tableName);
  });
  if (missingTables.length) {
    throw new Error('The backup is missing required tables: ' + missingTables.join(', ') + '.');
  }
  return statements;
}

function quoteIdentifier(identifier) {
  if (!/^[a-zA-Z0-9_]+$/.test(identifier)) {
    throw new Error('Database names may contain only letters, numbers, and underscores.');
  }
  return '`' + identifier + '`';
}

async function findExistingImport(connection) {
  const [imports] = await connection.execute(
    'SELECT import_key, source_filename FROM legacy_imports WHERE import_key = ? LIMIT 1',
    ['garment-backup-v1']
  );
  return imports[0] || null;
}

async function importBusinessData(connection, legacyDatabase, sourceFilename) {
  const legacy = quoteIdentifier(legacyDatabase);
  const offsets = {};
  for (const tableName of [
    'customers',
    'inventory_items',
    'orders',
    'invoices',
    'purchase_entries',
    'quotations'
  ]) {
    const [rows] = await connection.query(
      'SELECT COALESCE(MAX(id), 0) AS maxId FROM ' + tableName
    );
    offsets[tableName] = Number(rows[0].maxId);
  }

  await connection.beginTransaction();
  try {
    await connection.query(
      `INSERT INTO customers (id, name, phone, email, created_at)
       SELECT ? + c.id, LEFT(c.customer_name, 120), NULLIF(c.mobile, ''),
         NULLIF(c.email, ''), c.created_at
       FROM ${legacy}.customer_master c
       WHERE c.status = 1 AND c.is_active = 1 AND c.is_deleted = 0 AND c.deleted_date IS NULL`,
      [offsets.customers]
    );
    await connection.query(
      `INSERT INTO legacy_import_maps (entity, source_id, target_id)
       SELECT 'customer', c.id, ? + c.id
       FROM ${legacy}.customer_master c
       WHERE c.status = 1 AND c.is_active = 1 AND c.is_deleted = 0 AND c.deleted_date IS NULL`,
      [offsets.customers]
    );
    await connection.query(
      `INSERT INTO inventory_items
        (id, name, category, quantity, unit, reorder_level, unit_cost, created_at)
       SELECT ? + p.id, LEFT(p.product_name, 150),
         COALESCE(NULLIF(c.category_name, ''), 'Uncategorized'),
         p.current_stock, COALESCE(NULLIF(u.short_name, ''), 'pcs'), 0,
         p.purchase_rate, p.created_at
       FROM ${legacy}.product_master p
       LEFT JOIN ${legacy}.category_master c ON c.id = p.category_id
       LEFT JOIN ${legacy}.unit_master u ON u.id = p.unit_id
       WHERE p.status = 1 AND p.is_active = 1 AND p.is_deleted = 0`,
      [offsets.inventory_items]
    );
    await connection.query(
      `INSERT INTO legacy_import_maps (entity, source_id, target_id)
       SELECT 'product', p.id, ? + p.id
       FROM ${legacy}.product_master p
       WHERE p.status = 1 AND p.is_active = 1 AND p.is_deleted = 0`,
      [offsets.inventory_items]
    );
    await connection.query(
      `INSERT INTO orders
        (id, order_number, customer_id, item_name, due_date, amount, status, created_at)
       SELECT ? + o.id, CONCAT('BKP-', LEFT(o.order_no, 26)), cm.target_id,
         LEFT(COALESCE(NULLIF(GROUP_CONCAT(DISTINCT NULLIF(i.garment_type, '')
           ORDER BY i.id SEPARATOR ', '), ''), NULLIF(o.notes, ''), 'Garment order'), 150),
         o.delivery_date, o.total_charge,
         CASE o.order_status
           WHEN 'Ready' THEN 'Ready'
           WHEN 'Delivered' THEN 'Completed'
           WHEN 'Cancelled' THEN 'Cancelled'
           ELSE 'In progress'
         END,
         o.created_at
       FROM ${legacy}.tailoring_orders o
       INNER JOIN ${legacy}.customer_master c
         ON c.id = o.customer_id AND c.status = 1 AND c.is_active = 1
           AND c.is_deleted = 0 AND c.deleted_date IS NULL
       INNER JOIN legacy_import_maps cm
         ON cm.entity = 'customer' AND cm.source_id = o.customer_id
       LEFT JOIN ${legacy}.tailoring_order_items i
         ON i.order_id = o.id AND i.is_active = 1 AND i.deleted_date IS NULL
       WHERE o.status = 1 AND o.is_active = 1 AND o.deleted_date IS NULL
       GROUP BY o.id`,
      [offsets.orders]
    );
    await connection.query(
      `INSERT INTO legacy_import_maps (entity, source_id, target_id)
       SELECT 'order', o.id, ? + o.id
       FROM ${legacy}.tailoring_orders o
       INNER JOIN legacy_import_maps cm
         ON cm.entity = 'customer' AND cm.source_id = o.customer_id
       WHERE o.status = 1 AND o.is_active = 1 AND o.deleted_date IS NULL`,
      [offsets.orders]
    );
    await connection.query(
      `INSERT INTO invoices
        (id, invoice_number, customer_id, due_date, amount, status, created_at)
       SELECT ? + b.id, CONCAT('BKP-', LEFT(b.bill_no, 26)), cm.target_id, NULL, b.net_payable,
         CASE WHEN b.pending_payment > 0 THEN 'Unpaid' ELSE 'Paid' END,
         b.bill_date
       FROM ${legacy}.sales_bill_master b
       INNER JOIN ${legacy}.customer_master c
         ON c.id = b.customer_id AND c.status = 1 AND c.is_active = 1
           AND c.is_deleted = 0 AND c.deleted_date IS NULL
       INNER JOIN legacy_import_maps cm
         ON cm.entity = 'customer' AND cm.source_id = b.customer_id
       WHERE b.status = 1 AND b.is_active = 1 AND b.deleted_date IS NULL`,
      [offsets.invoices]
    );
    await connection.query(
      `INSERT INTO legacy_import_maps (entity, source_id, target_id)
       SELECT 'sale', b.id, ? + b.id
       FROM ${legacy}.sales_bill_master b
       INNER JOIN legacy_import_maps cm
         ON cm.entity = 'customer' AND cm.source_id = b.customer_id
       WHERE b.status = 1 AND b.is_active = 1 AND b.deleted_date IS NULL`,
      [offsets.invoices]
    );
    await connection.query(
      `INSERT INTO purchase_entries
        (id, supplier_name, invoice_number, purchase_date, amount, paid_amount, pending_amount, created_at)
       SELECT ? + p.id, LEFT(s.supplier_name, 200), NULLIF(p.invoice_no, ''), p.purchase_date,
         p.grand_total, p.paid_amount, p.pending_payment, p.created_at
       FROM ${legacy}.purchase_entry_master p
       INNER JOIN ${legacy}.supplier_master s
         ON s.id = p.supplier_id AND s.status = 1 AND s.is_active = 1
           AND s.is_deleted = 0 AND s.deleted_date IS NULL
       WHERE p.status = 1 AND p.is_active = 1 AND p.deleted_date IS NULL`,
      [offsets.purchase_entries]
    );
    await connection.query(
      `INSERT INTO legacy_import_maps (entity, source_id, target_id)
       SELECT 'purchase', p.id, ? + p.id
       FROM ${legacy}.purchase_entry_master p
       INNER JOIN ${legacy}.supplier_master s
         ON s.id = p.supplier_id AND s.status = 1 AND s.is_active = 1
           AND s.is_deleted = 0 AND s.deleted_date IS NULL
       WHERE p.status = 1 AND p.is_active = 1 AND p.deleted_date IS NULL`,
      [offsets.purchase_entries]
    );
    await importQuotations(connection, legacyDatabase, offsets.quotations);
    await connection.execute(
      'INSERT INTO legacy_imports (import_key, source_filename) VALUES (?, ?)',
      ['garment-backup-v1', sourceFilename]
    );
    await connection.execute(
      'INSERT INTO legacy_imports (import_key, source_filename) VALUES (?, ?)',
      ['garment-backup-quotations-v1', sourceFilename]
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  }
}

async function importQuotations(connection, legacyDatabase, offset) {
  const legacy = quoteIdentifier(legacyDatabase);
  await connection.query(
    `INSERT INTO quotations (id, quote_number, customer_id, amount, created_at)
     SELECT ? + q.id, CONCAT('BKP-', LEFT(q.bill_no, 26)), cm.target_id,
       q.net_payable, q.created_at
     FROM ${legacy}.quotation_master q
     INNER JOIN legacy_import_maps cm
       ON cm.entity = 'customer' AND cm.source_id = q.customer_id
     WHERE q.status = 1 AND q.is_active = 1 AND q.deleted_date IS NULL`,
    [offset]
  );
  await connection.query(
    `INSERT INTO legacy_import_maps (entity, source_id, target_id)
     SELECT 'quotation', q.id, ? + q.id
     FROM ${legacy}.quotation_master q
     INNER JOIN legacy_import_maps cm
       ON cm.entity = 'customer' AND cm.source_id = q.customer_id
     WHERE q.status = 1 AND q.is_active = 1 AND q.deleted_date IS NULL`,
    [offset]
  );
}

async function main() {
  const backupPath = process.argv[2];
  if (!backupPath) throw new Error('Provide the backup .sql file path as the command argument.');
  const resolvedPath = path.resolve(backupPath);
  if (path.extname(resolvedPath).toLowerCase() !== '.sql') {
    throw new Error('The backup file must have a .sql extension.');
  }
  if (!process.env.DB_USER || !process.env.DB_PASSWORD) {
    throw new Error('Run npm run setup-env first.');
  }
  const targetDatabase = process.env.DB_NAME || 'tailoring_erp';
  const legacyDatabase = process.env.DB_LEGACY_NAME || 'tailoring_erp_legacy';
  if (targetDatabase === legacyDatabase) {
    throw new Error('DB_LEGACY_NAME must be different from DB_NAME.');
  }

  const sql = fs.readFileSync(resolvedPath, 'utf8').replace(/^\uFEFF/, '');
  const statements = filterBackupStatements(sql);
  const options = {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    charset: 'utf8mb4'
  };
  let adminConnection;
  let legacyConnection;
  let targetConnection;

  try {
    targetConnection = await mysql.createConnection({ ...options, database: targetDatabase });
    const previousImport = await findExistingImport(targetConnection);
    if (previousImport && previousImport.source_filename !== path.basename(resolvedPath)) {
      throw new Error('A different backup has already been imported into the application database.');
    }
    if (previousImport) {
      const [quotationImports] = await targetConnection.execute(
        'SELECT import_key FROM legacy_imports WHERE import_key = ? LIMIT 1',
        ['garment-backup-quotations-v1']
      );
      if (quotationImports.length) {
        throw new Error('This backup has already been imported into the application database.');
      }
    }
    adminConnection = await mysql.createConnection(options);
    await adminConnection.query(
      'CREATE DATABASE IF NOT EXISTS ' + quoteIdentifier(legacyDatabase) +
      ' CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci'
    );
    legacyConnection = await mysql.createConnection({
      ...options,
      database: legacyDatabase
    });
    await legacyConnection.query("SET SESSION sql_mode = ''");
    for (const statement of statements) {
      await legacyConnection.query(statement);
    }
    if (previousImport) {
      const [rows] = await targetConnection.query(
        'SELECT COALESCE(MAX(id), 0) AS maxId FROM quotations'
      );
      await targetConnection.beginTransaction();
      try {
        await importQuotations(targetConnection, legacyDatabase, Number(rows[0].maxId));
        await targetConnection.execute(
          'INSERT INTO legacy_imports (import_key, source_filename) VALUES (?, ?)',
          ['garment-backup-quotations-v1', path.basename(resolvedPath)]
        );
        await targetConnection.commit();
      } catch (error) {
        await targetConnection.rollback();
        throw error;
      }
    } else {
      await importBusinessData(targetConnection, legacyDatabase, path.basename(resolvedPath));
    }

    const [counts] = await targetConnection.query(
      `SELECT
        (SELECT COUNT(*) FROM customers) AS customers,
        (SELECT COUNT(*) FROM orders) AS orders,
        (SELECT COUNT(*) FROM inventory_items) AS products,
        (SELECT COUNT(*) FROM invoices) AS sales,
        (SELECT COUNT(*) FROM purchase_entries) AS purchases,
        (SELECT COUNT(*) FROM quotations) AS quotations`
    );
    console.log('Backup imported. Imported records:', counts[0]);
    console.log('Legacy login and session tables were not imported.');
  } finally {
    if (legacyConnection) await legacyConnection.end();
    if (adminConnection) await adminConnection.end();
    if (targetConnection) await targetConnection.end();
  }
}

if (require.main === module) {
  main().catch(function (error) {
    console.error('Could not import the backup:', error.message);
    process.exitCode = 1;
  });
}

module.exports = { filterBackupStatements, hasOnlyLiteralValues, splitSqlStatements };
