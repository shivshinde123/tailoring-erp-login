const test = require('node:test');
const assert = require('node:assert/strict');
const { filterBackupStatements, hasOnlyLiteralValues, splitSqlStatements } = require('../import-backup');

test('SQL splitting keeps semicolons inside quoted values', function () {
  const statements = splitSqlStatements(
    "INSERT INTO `customer_master` VALUES ('1', 'A; B');\nSET FOREIGN_KEY_CHECKS=1;"
  );
  assert.equal(statements.length, 2);
  assert.match(statements[0], /A; B/);
});

test('backup filtering skips credentials and session tables', function () {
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
  const dump = [
    'SET FOREIGN_KEY_CHECKS=0;',
    'DROP TABLE IF EXISTS `login_master`;',
    'CREATE TABLE `login_master` (`password` varchar(255));',
    "INSERT INTO `login_master` VALUES ('admin','not-for-import');",
    'DROP TABLE IF EXISTS `customer_master`;',
    'CREATE TABLE `customer_master` (`id` int);',
    "INSERT INTO `customer_master` VALUES ('1');",
    'DROP TABLE IF EXISTS `ci_sessions`;',
    'CREATE TABLE `ci_sessions` (`data` blob);',
    ...requiredTables.filter(function (name) { return name !== 'customer_master'; })
      .map(function (name) { return 'CREATE TABLE `' + name + '` (`id` int);'; })
  ].join('\n');

  const statements = filterBackupStatements(dump);
  assert.equal(statements.some(function (statement) { return /login_master|ci_sessions/.test(statement); }), false);
  assert.equal(statements.length, requiredTables.length + 3);
});

test('backup filtering rejects SQL outside the legacy schema allowlist', function () {
  assert.throws(function () {
    filterBackupStatements('DROP DATABASE tailoring_erp;');
  }, /unsupported SQL statement/);
});

test('backup import accepts literal values and rejects executable SQL expressions', function () {
  assert.equal(hasOnlyLiteralValues("('1', 'A; B', NULL, -12.50)"), true);
  assert.equal(hasOnlyLiteralValues("(LOAD_FILE('/etc/passwd'))"), false);
});
