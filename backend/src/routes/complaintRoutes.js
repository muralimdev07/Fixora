import { Router } from 'express';
import multer from 'multer';
import {
  addComplaintFollowupMessage,
  confirmComplaintResolution,
  getComplaintDetails,
  listCustomerComplaints,
  submitComplaint,
} from '../controllers/complaintController.js';
import { requireAuth, requireRole } from '../middleware/authMiddleware.js';

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 8 * 1024 * 1024,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const normalized = String(file?.mimetype || '').split(';')[0].trim().toLowerCase();
    if (ALLOWED_IMAGE_MIME_TYPES.has(normalized)) {
      file.mimetype = normalized === 'image/jpg' ? 'image/jpeg' : normalized;
      cb(null, true);
      return;
    }
    const err = new Error('Only JPEG, PNG, WEBP, or HEIC images are supported.');
    err.status = 400;
    cb(err);
  },
});

export function optionalSingleImageUpload(req, res, next) {
  const contentType = String(req.headers['content-type'] || '').toLowerCase();
  if (!contentType.includes('multipart/form-data')) {
    return next();
  }
  upload.single('image')(req, res, (err) => {
    if (err) {
      return res.status(err.status || 400).json({
        message: err.message || 'Image upload failed.',
      });
    }
    return next();
  });
}

const router = Router();

router.use(requireAuth);

router.get('/', requireRole('customer', 'admin'), listCustomerComplaints);
router.post('/', requireRole('customer'), optionalSingleImageUpload, submitComplaint);
router.get('/:id', getComplaintDetails);
router.post(
  '/:id/messages',
  requireRole('customer'),
  optionalSingleImageUpload,
  addComplaintFollowupMessage
);
router.post(
  '/:id/confirm-resolution',
  requireRole('customer'),
  confirmComplaintResolution
);

export default router;
