import { Router } from 'express';
import { body } from 'express-validator';
import { getCurrentUser, login, register } from '../controllers/authController.js';
import { requireAuth } from '../middleware/authMiddleware.js';
import { validateRequest } from '../middleware/validateRequest.js';

const router = Router();

function normalizeRegisterBody(req, _res, next) {
  if (!req.body.fullName && typeof req.body.full_name === 'string') {
    req.body.fullName = req.body.full_name;
  }
  next();
}

router.post(
  '/register',
  normalizeRegisterBody,
  [
    body('fullName')
      .trim()
      .notEmpty()
      .withMessage('Full name is required.')
      .isLength({ min: 2, max: 120 })
      .withMessage('Full name must be between 2 and 120 characters.'),
    body('email')
      .trim()
      .notEmpty()
      .withMessage('Email address is required.')
      .isEmail()
      .withMessage('Please enter a valid email address.')
      .isLength({ max: 255 })
      .withMessage('Email address is too long.'),
    body('password')
      .notEmpty()
      .withMessage('Password is required.')
      .isLength({ min: 8, max: 128 })
      .withMessage('Password must be at least 8 characters long.'),
  ],
  validateRequest,
  register
);

router.post(
  '/login',
  [
    body('email')
      .trim()
      .notEmpty()
      .withMessage('Email address is required.')
      .isEmail()
      .withMessage('Please enter a valid email address.'),
    body('password').notEmpty().withMessage('Password is required.'),
  ],
  validateRequest,
  login
);

router.get('/me', requireAuth, getCurrentUser);

export default router;
