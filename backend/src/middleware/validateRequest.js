import { validationResult } from 'express-validator';

export function validateRequest(req, res, next) {
  const result = validationResult(req);
  if (result.isEmpty()) {
    return next();
  }

  const errors = result.array().map((err) => ({
    field: err.type === 'field' ? err.path : 'request',
    message: err.msg,
  }));

  return res.status(400).json({
    message: errors[0]?.message || 'Validation failed.',
    errors,
  });
}
