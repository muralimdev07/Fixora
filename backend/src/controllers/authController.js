import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { pool, schemaCapabilities } from '../config/db.js';
import { env } from '../config/env.js';

const BCRYPT_ROUNDS = 12;

function sanitizeUser(row) {
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    role: row.role || 'customer',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function signAccessToken(user, expiresIn = env.jwtExpiresIn) {
  return jwt.sign(
    {
      sub: String(user.id),
      email: user.email,
      role: user.role || 'customer',
    },
    env.jwtSecret,
    { expiresIn }
  );
}

function getUserSelectColumns(includePassword = false) {
  const cols = ['id', 'full_name', 'email'];
  if (includePassword) cols.push('password_hash');
  if (schemaCapabilities.hasRoleColumn) cols.push('role');
  cols.push('created_at', 'updated_at');
  return cols.join(', ');
}

export async function register(req, res, next) {
  try {
    const fullName = String(req.body.fullName || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');

    const [existing] = await pool.query(
      'SELECT id FROM users WHERE email = ? LIMIT 1',
      [email]
    );

    if (existing.length > 0) {
      return res.status(409).json({
        message: 'An account with this email already exists. Please sign in instead.',
      });
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

    const [insertResult] = schemaCapabilities.hasRoleColumn
      ? await pool.query(
          'INSERT INTO users (full_name, email, password_hash, role) VALUES (?, ?, ?, ?)',
          [fullName, email, passwordHash, 'customer']
        )
      : await pool.query(
          'INSERT INTO users (full_name, email, password_hash) VALUES (?, ?, ?)',
          [fullName, email, passwordHash]
        );

    const [rows] = await pool.query(
      `SELECT ${getUserSelectColumns(false)} FROM users WHERE id = ? LIMIT 1`,
      [insertResult.insertId]
    );

    const user = sanitizeUser(rows[0]);
    const token = signAccessToken(user);

    return res.status(201).json({
      message: 'Account registered successfully.',
      token,
      user,
    });
  } catch (error) {
    if (error && error.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({
        message: 'An account with this email already exists. Please sign in instead.',
      });
    }
    return next(error);
  }
}

export async function login(req, res, next) {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const rememberMe = req.body.rememberMe !== false;

    const [rows] = await pool.query(
      `SELECT ${getUserSelectColumns(true)} FROM users WHERE email = ? LIMIT 1`,
      [email]
    );

    if (rows.length === 0) {
      return res.status(401).json({
        message: 'Invalid email or password.',
      });
    }

    const userRow = rows[0];
    const passwordValid = await bcrypt.compare(password, userRow.password_hash);
    if (!passwordValid) {
      return res.status(401).json({
        message: 'Invalid email or password.',
      });
    }

    const user = sanitizeUser(userRow);
    const token = signAccessToken(user, rememberMe ? env.jwtExpiresIn : '1d');

    return res.status(200).json({
      message: 'Login successful.',
      token,
      user,
    });
  } catch (error) {
    return next(error);
  }
}

export async function getCurrentUser(req, res, next) {
  try {
    const [rows] = await pool.query(
      `SELECT ${getUserSelectColumns(false)} FROM users WHERE id = ? LIMIT 1`,
      [req.auth.userId]
    );

    if (rows.length === 0) {
      return res.status(401).json({
        message: 'Authenticated user record not found.',
      });
    }

    return res.status(200).json({
      user: sanitizeUser(rows[0]),
    });
  } catch (error) {
    return next(error);
  }
}
