import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import { env } from './env.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATION_PATH = path.resolve(__dirname, '../../sql/001_create_users_table.sql');
const RESOLVEAI_MIGRATION_PATH = path.resolve(
  __dirname,
  '../../sql/002_create_resolveai_tables.sql'
);

export const pool = mysql.createPool({
  host: env.db.host,
  port: env.db.port,
  user: env.db.user,
  password: env.db.password,
  database: env.db.database,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
});

export const schemaCapabilities = {
  hasRoleColumn: true,
  hasPhoneColumn: false,
};

/**
 * Inspect existing tables in fixora_ai_db and safely create the users table
 * only if it does not already exist. Existing tables are never dropped or altered.
 */
export async function initDatabase() {
  const connection = await pool.getConnection();
  try {
    await connection.ping();

    const [tableRows] = await connection.query('SHOW TABLES');
    const existingTables = tableRows.map((row) => Object.values(row)[0]);
    console.log(
      `[DB] Connected to "${env.db.database}". Existing tables:`,
      existingTables.length > 0 ? existingTables.join(', ') : '(none)'
    );

    const hasUsersTable = existingTables.some(
      (name) => String(name).toLowerCase() === 'users'
    );

    if (!hasUsersTable) {
      const migrationSql = await fs.readFile(MIGRATION_PATH, 'utf8');
      await connection.query(migrationSql);
      console.log('[DB] Created "users" table via 001_create_users_table.sql');
    } else {
      console.log('[DB] Preserving existing "users" table.');
    }

    const [columnRows] = await connection.query('SHOW COLUMNS FROM users');
    const columnNames = columnRows.map((col) => String(col.Field).toLowerCase());
    schemaCapabilities.hasRoleColumn = columnNames.includes('role');

    const roleCol = columnRows.find((col) => String(col.Field).toLowerCase() === 'role');
    if (roleCol && typeof roleCol.Type === 'string' && !roleCol.Type.includes("'technician'")) {
      await connection.query(
        "ALTER TABLE users MODIFY COLUMN role ENUM('customer', 'shop_owner', 'technician', 'admin') NOT NULL DEFAULT 'customer'"
      );
      console.log('[DB] Extended "users.role" enum with "technician" role.');
    }

    if (!columnNames.includes('phone')) {
      await connection.query(
        'ALTER TABLE users ADD COLUMN phone VARCHAR(40) NULL AFTER email'
      );
      console.log('[DB] Added "phone" column to "users" table.');
      schemaCapabilities.hasPhoneColumn = true;
    } else {
      schemaCapabilities.hasPhoneColumn = true;
    }

    const resolveSql = await fs.readFile(RESOLVEAI_MIGRATION_PATH, 'utf8');
    const cleanedSql = resolveSql
      .split(/\r?\n/)
      .filter((line) => !line.trim().startsWith('--'))
      .join('\n');
    const statements = cleanedSql
      .split(/;\s*(?:\r?\n|$)/)
      .map((stmt) => stmt.trim())
      .filter((stmt) => stmt.length > 0);

    for (const statement of statements) {
      await connection.query(statement);
    }

    const [complaintCols] = await connection.query('SHOW COLUMNS FROM complaints');
    const complaintColNames = complaintCols.map((col) => String(col.Field).toLowerCase());
    const statusCol = complaintCols.find((col) => String(col.Field).toLowerCase() === 'status');
    if (
      statusCol &&
      typeof statusCol.Type === 'string' &&
      !statusCol.Type.includes("'Awaiting Customer Confirmation'")
    ) {
      await connection.query(
        "ALTER TABLE complaints MODIFY COLUMN status ENUM('Open', 'Assigned', 'In Progress', 'Awaiting Customer Confirmation', 'Escalated', 'Resolved', 'Closed') NOT NULL DEFAULT 'Open'"
      );
      console.log('[DB] Extended "complaints.status" enum with full ticket lifecycle.');
    }

    const additiveComplaintColumns = [
      {
        name: 'escalation_status',
        sql: "ALTER TABLE complaints ADD COLUMN escalation_status ENUM('none', 'escalated') NOT NULL DEFAULT 'none' AFTER status",
        backfill: "UPDATE complaints SET escalation_status = 'escalated' WHERE status = 'Escalated'",
      },
      {
        name: 'customer_confirmation_status',
        sql: "ALTER TABLE complaints ADD COLUMN customer_confirmation_status ENUM('not_requested', 'pending', 'confirmed', 'rejected') NOT NULL DEFAULT 'not_requested' AFTER escalation_status",
        backfill:
          "UPDATE complaints SET customer_confirmation_status = CASE WHEN customer_confirmed_resolved = 1 THEN 'confirmed' WHEN needs_customer_confirmation = 1 THEN 'pending' ELSE 'not_requested' END",
      },
      {
        name: 'assigned_queue',
        sql: 'ALTER TABLE complaints ADD COLUMN assigned_queue VARCHAR(64) NULL AFTER customer_confirmation_status',
      },
      {
        name: 'technician_assignment_status',
        sql: "ALTER TABLE complaints ADD COLUMN technician_assignment_status VARCHAR(64) NOT NULL DEFAULT 'unassigned' AFTER assigned_queue",
      },
      {
        name: 'customer_notification_status',
        sql: "ALTER TABLE complaints ADD COLUMN customer_notification_status VARCHAR(64) NOT NULL DEFAULT 'pending' AFTER technician_assignment_status",
      },
      {
        name: 'diagnosis_confidence',
        sql: 'ALTER TABLE complaints ADD COLUMN diagnosis_confidence VARCHAR(24) NULL AFTER customer_notification_status',
      },
      {
        name: 'idempotency_key',
        sql: 'ALTER TABLE complaints ADD COLUMN idempotency_key VARCHAR(128) NULL AFTER diagnosis_confidence',
      },
    ];

    for (const colDef of additiveComplaintColumns) {
      if (!complaintColNames.includes(colDef.name)) {
        await connection.query(colDef.sql);
        if (colDef.backfill) {
          await connection.query(colDef.backfill);
        }
        console.log(`[DB] Added "${colDef.name}" column to "complaints" table.`);
      }
    }

    console.log('[DB] "users" columns:', columnNames.join(', '));
  } finally {
    connection.release();
  }
}
