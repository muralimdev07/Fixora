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

    console.log('[DB] "users" columns:', columnNames.join(', '));
  } finally {
    connection.release();
  }
}
