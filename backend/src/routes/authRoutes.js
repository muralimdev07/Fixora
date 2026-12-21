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

const registerValidationRules = [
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
];

const loginValidationRules = [
  body('email')
    .trim()
    .notEmpty()
    .withMessage('Email address is required.')
    .isEmail()
    .withMessage('Please enter a valid email address.'),
  body('password').notEmpty().withMessage('Password is required.'),
];

router.post(
  '/register',
  normalizeRegisterBody,
  registerValidationRules,
  validateRequest,
  register
);

router.post(
  '/customer/register',
  normalizeRegisterBody,
  (req, _res, next) => {
    req.body.role = 'customer';
    next();
  },
  registerValidationRules,
  validateRequest,
  register
);

router.post(
  '/technician/register',
  normalizeRegisterBody,
  (req, _res, next) => {
    req.body.role = 'technician';
    req.requireTechnicianProfile = true;
    next();
  },
  registerValidationRules,
  validateRequest,
  register
);

router.post('/login', loginValidationRules, validateRequest, login);

router.post(
  '/customer/login',
  (req, _res, next) => {
    req.body.expectedRole = 'customer';
    next();
  },
  loginValidationRules,
  validateRequest,
  login
);

router.post(
  '/technician/login',
  (req, _res, next) => {
    req.body.expectedRole = 'technician';
    next();
  },
  loginValidationRules,
  validateRequest,
  login
);

router.get('/me', requireAuth, getCurrentUser);

export default router;
