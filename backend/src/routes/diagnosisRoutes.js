import { Router } from 'express';
import multer from 'multer';
import { diagnoseWashingMachine } from '../controllers/diagnosisController.js';
import { requireAuth } from '../middleware/authMiddleware.js';

const ALLOWED_MIME_TYPES = new Set([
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
    fileSize: 8 * 1024 * 1024, // 8 MB max
  },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_MIME_TYPES.has(file.mimetype.toLowerCase())) {
      cb(null, true);
      return;
    }
    const err = new Error('Only image files (JPEG, PNG, WEBP, HEIC) are supported.');
    err.status = 400;
    cb(err);
  },
});

function handleImageUpload(req, res, next) {
  upload.single('image')(req, res, (err) => {
    if (!err) {
      next();
      return;
    }

    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({
          message: 'Image file is too large. Maximum allowed size is 8 MB.',
        });
      }
      return res.status(400).json({
        message: `Image upload failed: ${err.message}`,
      });
    }

    return res.status(err.status || 400).json({
      message: err.message || 'Invalid image upload.',
    });
  });
}

const router = Router();

router.post(
  '/washing-machine',
  requireAuth,
  handleImageUpload,
  diagnoseWashingMachine
);

export default router;
