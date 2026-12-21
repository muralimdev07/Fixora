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
    phone: row.phone || null,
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
  if (schemaCapabilities.hasPhoneColumn) cols.push('phone');
  if (includePassword) cols.push('password_hash');
  if (schemaCapabilities.hasRoleColumn) cols.push('role');
  cols.push('created_at', 'updated_at');
  return cols.join(', ');
}

function formatRoleLabel(role) {
  const norm = String(role || 'customer').toLowerCase();
  if (norm === 'technician') return 'Technician';
  if (norm === 'admin') return 'Admin';
  if (norm === 'shop_owner') return 'Shop Owner';
  return 'Customer';
}

export async function register(req, res, next) {
  try {
    const fullName = String(req.body.fullName || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const phone = String(req.body.phone || '').trim().slice(0, 40) || null;
    const password = String(req.body.password || '');
    const requestedRole = String(req.body.role || 'customer').trim().toLowerCase();

    let assignedRole = 'customer';
    if (requestedRole === 'technician') {
      assignedRole = 'technician';
    } else if (requestedRole === 'admin') {
      const expectedCode = String(env.adminInviteCode || '').trim();
      const providedCode = String(req.body.adminInviteCode || '').trim();
      if (!expectedCode || providedCode !== expectedCode) {
        return res.status(403).json({
          message: 'Valid admin invite code is required to create an admin account.',
        });
      }
      assignedRole = 'admin';
    } else if (requestedRole !== 'customer' && requestedRole !== '') {
      return res.status(400).json({
        message: 'Unsupported account role. Allowed roles: customer, technician.',
      });
    }

    // Validate technician profile inputs when signing up via technician portal or supplying profile fields
    const serviceArea = String(req.body.serviceArea || '').trim().slice(0, 160);
    const applianceExpertise = Array.isArray(req.body.applianceExpertise)
      ? req.body.applianceExpertise.map((v) => String(v).trim()).filter(Boolean)
      : [];
    const brandExpertise = Array.isArray(req.body.brandExpertise)
      ? req.body.brandExpertise.map((v) => String(v).trim()).filter(Boolean)
      : [];

    if (req.requireTechnicianProfile) {
      if (!phone || phone.length < 7) {
        return res.status(400).json({
          message: 'Please provide a valid phone number for your technician account.',
        });
      }
      if (!serviceArea || serviceArea.length < 2) {
        return res.status(400).json({
          message: 'Service area / city is required for technician registration.',
        });
      }
      if (applianceExpertise.length === 0) {
        return res.status(400).json({
          message: 'Select at least one appliance expertise category.',
        });
      }
    }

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

    let insertResult;
    if (schemaCapabilities.hasPhoneColumn && schemaCapabilities.hasRoleColumn) {
      [insertResult] = await pool.query(
        'INSERT INTO users (full_name, email, phone, password_hash, role) VALUES (?, ?, ?, ?, ?)',
        [fullName, email, phone, passwordHash, assignedRole]
      );
    } else if (schemaCapabilities.hasRoleColumn) {
      [insertResult] = await pool.query(
        'INSERT INTO users (full_name, email, password_hash, role) VALUES (?, ?, ?, ?)',
        [fullName, email, passwordHash, assignedRole]
      );
    } else {
      [insertResult] = await pool.query(
        'INSERT INTO users (full_name, email, password_hash) VALUES (?, ?, ?)',
        [fullName, email, passwordHash]
      );
    }

    let technicianProfile = null;
    if (
      assignedRole === 'technician' &&
      (req.requireTechnicianProfile || serviceArea || applianceExpertise.length > 0)
    ) {
      const effectiveAppliances =
        applianceExpertise.length > 0 ? applianceExpertise : ['washing_machine'];
      const effectiveBrands =
        brandExpertise.length > 0 ? brandExpertise : ['Samsung', 'LG'];
      const effectiveArea = serviceArea || 'Service Area Pending';
      await pool.query(
        `INSERT INTO technician_profiles
           (user_id, appliance_expertise_json, brand_expertise_json, service_area, is_available, phone)
         VALUES (?, ?, ?, ?, 1, ?)
         ON DUPLICATE KEY UPDATE
           appliance_expertise_json = VALUES(appliance_expertise_json),
           brand_expertise_json = VALUES(brand_expertise_json),
           service_area = VALUES(service_area),
           phone = VALUES(phone)`,
        [
          insertResult.insertId,
          JSON.stringify(effectiveAppliances),
          JSON.stringify(effectiveBrands),
          effectiveArea,
          phone,
        ]
      );
      technicianProfile = {
        userId: Number(insertResult.insertId),
        fullName,
        email,
        applianceExpertise: effectiveAppliances,
        brandExpertise: effectiveBrands,
        serviceArea: effectiveArea,
        isAvailable: true,
        phone,
      };
    }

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
      ...(technicianProfile ? { technicianProfile } : {}),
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
    const expectedRole = String(req.body.expectedRole || '').trim().toLowerCase();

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
    const actualRole = String(user.role || 'customer').toLowerCase();

    if (expectedRole && actualRole !== expectedRole) {
      return res.status(403).json({
        message: `This account is registered as a ${formatRoleLabel(
          actualRole
        )}. Please sign in through ${formatRoleLabel(actualRole)} Mode.`,
      });
    }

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
