Tailoring ERP - MySQL sign-in
=============================
REQUIREMENTS
  Node.js 20 or newer and a running MySQL server.

SETUP
  1. In MySQL Workbench, connect to your local MySQL server and run
     db/schema.sql. This creates the tailoring_erp database and application tables.
  2. In Workbench, create an app-only database account (replace the example
     password with a strong one):

       CREATE USER 'tailoring_app'@'127.0.0.1'
         IDENTIFIED BY 'replace-with-a-strong-database-password';
       GRANT SELECT, INSERT, UPDATE ON tailoring_erp.users
         TO 'tailoring_app'@'127.0.0.1';
       GRANT SELECT, INSERT, UPDATE ON tailoring_erp.suppliers
         TO 'tailoring_app'@'127.0.0.1';
       GRANT SELECT, INSERT, UPDATE, DELETE ON tailoring_erp.password_reset_tokens
         TO 'tailoring_app'@'127.0.0.1';
       GRANT SELECT, INSERT ON tailoring_erp.customers
         TO 'tailoring_app'@'127.0.0.1';
       GRANT SELECT, INSERT, UPDATE ON tailoring_erp.orders
         TO 'tailoring_app'@'127.0.0.1';
       GRANT SELECT, INSERT, UPDATE ON tailoring_erp.inventory_items
         TO 'tailoring_app'@'127.0.0.1';
       GRANT SELECT, INSERT, UPDATE ON tailoring_erp.invoices
         TO 'tailoring_app'@'127.0.0.1';
       GRANT SELECT ON tailoring_erp.purchase_entries
         TO 'tailoring_app'@'127.0.0.1';
       GRANT SELECT ON tailoring_erp.quotations
         TO 'tailoring_app'@'127.0.0.1';

  3. Copy .env.example to .env. Use a MySQL setup account in DB_USER and
     DB_PASSWORD for schema setup and the backup import. Set SESSION_SECRET to
     a random value of at least 32 characters. Keep .env private.
  4. Run npm install.
  5. Run npm run setup-db to create/update the tables and migrate existing
     users with the optional recovery-email field and inventory sale-rate/GST
     fields.
     Connect with a MySQL account that can create tables in tailoring_erp.
  6. To import the downloaded legacy backup, stop the app and run:

       npm run import-backup -- "C:\path\to\backup.sql"

     DB_LEGACY_NAME is an isolated staging database (defaults to
     tailoring_erp_legacy). The importer copies customers, orders, products,
     quotations, sales, and purchases into tailoring_erp without replacing
     existing rows. Imported records are appended (customers with matching
     names are not automatically merged); imported order, bill, and quote
     numbers get a BKP- prefix. Old login/session tables are skipped. Use a
     MySQL account allowed to create and write the staging DB.
  7. Run npm run create-admin. Press Enter to use username "admin", then enter
     and confirm a login password of at least 8 characters. Password entry is
     hidden. The password is stored as a secure hash, never as plain text.
     For an existing account, run npm run set-user-email and enter its username
     and recovery email. This does not change the account password.
  8. Configure Gmail password recovery in .env: SMTP_USER and SMTP_FROM should
     be the sender address, and SMTP_PASSWORD must be a Gmail app password.
     Keep that password only in .env; never commit it. APP_BASE_URL must be the
     URL where the app is reachable.
  9. Run npm start and open http://127.0.0.1:3001 in your browser.
     For normal app use, change DB_USER and DB_PASSWORD in .env to the
     restricted tailoring_app account from step 2.

DATABASE AND LOGIN
  db/schema.sql creates the application database and tables.
  Do not insert plain-text passwords into SQL. Create users with
  npm run create-admin; it hashes passwords before storing them.
  New-user registration is open and requires only a username and password;
  new accounts have the same ERP access as the administrator. Email recovery
  works only for accounts with a saved recovery email. Password reset links
  are single-use and expire after one hour; the database stores only a hash of
  each reset token.
  Login requires the Node server; opening index.html directly will not work.
  This local setup uses in-memory sessions and is not intended for production
  hosting without a persistent session store and HTTPS.
  Customers, orders, inventory items, and invoices created in the dashboard
  are saved in MySQL. Orders and invoices require an existing customer.
  The legacy import appends imported rows and does not overwrite existing
  business records.

FILES
  server.js              MySQL-backed login, registration, recovery, and dashboard
  create-admin.js        interactive login-user setup
  set-user-email.js      associate an existing account with its recovery email
  email-auth.js          email normalization and password-reset token helpers
  import-backup.js       guarded import for the legacy MySQL backup
  passwords.js           password hashing and verification
  db/schema.sql          MySQL database and login table
  dashboard.html         signed-in dashboard sections
  assets/js/              login and dashboard browser behavior
  assets/css/             login and dashboard styles
  assets/img/             Shree Swami Samarth logo and Comtranse logo
  assets/webfonts/        Font Awesome icon fonts
