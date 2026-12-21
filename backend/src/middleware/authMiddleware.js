import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

export function requireAuth(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({
      message: 'Authentication required. Missing Bearer token.',
    });
  }

  const token = header.slice('Bearer '.length).trim();
  if (!token) {
    return res.status(401).json({
      message: 'Authentication required. Empty token.',
    });
  }

  try {
    const decoded = jwt.verify(token, env.jwtSecret);
    if (!decoded || typeof decoded !== 'object' || !decoded.sub) {
      return res.status(401).json({ message: 'Invalid authentication token.' });
    }

    req.auth = {
      userId: decoded.sub,
      email: typeof decoded.email === 'string' ? decoded.email : null,
      role: typeof decoded.role === 'string' ? decoded.role : 'customer',
    };
    return next();
  } catch (error) {
    if (error && error.name === 'TokenExpiredError') {
      return res.status(401).json({
        message: 'Your session has expired. Please sign in again.',
      });
    }
    return res.status(401).json({
      message: 'Invalid authentication token.',
    });
  }
}

export function requireRole(...allowedRoles) {
  const normalizedAllowed = new Set(allowedRoles.map((r) => String(r).toLowerCase()));
  return (req, res, next) => {
    const role = String(req.auth?.role || 'customer').toLowerCase();
    if (!normalizedAllowed.has(role)) {
      return res.status(403).json({
        message: `Access denied. Required role: ${Array.from(normalizedAllowed).join(' or ')}.`,
      });
    }
    return next();
  };
}
