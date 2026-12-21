import { Router } from 'express';
import multer from 'multer';
import {
  diagnoseAppliance,
  diagnoseWashingMachine,
} from '../controllers/diagnosisController.js';
import { requireAuth, requireRole } from '../middleware/authMiddleware.js';

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);

const ALLOWED_AUDIO_MIME_TYPES = new Set([
  'audio/m4a',
  'audio/x-m4a',
  'audio/mp4',
  'audio/aac',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/wave',
  'audio/x-wav',
  'audio/ogg',
  'audio/flac',
  'audio/webm',
  'audio/opus',
]);

const IMAGE_EXT_TO_MIME = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
};

const AUDIO_EXT_TO_MIME = {
  '.m4a': 'audio/m4a',
  '.mp4': 'audio/mp4',
  '.aac': 'audio/aac',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
  '.webm': 'audio/webm',
  '.opus': 'audio/opus',
};

export const MAX_IMAGE_FILE_BYTES = 8 * 1024 * 1024; // 8 MB max per image
export const MAX_AUDIO_FILE_BYTES = 10 * 1024 * 1024; // 10 MB max
export const MAX_IMAGE_COUNT = 3;

function normalizeMime(rawMime) {
  return String(rawMime || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
}

function resolveUploadMimeType(file) {
  const raw = normalizeMime(file?.mimetype);
  const name = String(file?.originalname || '').toLowerCase();

  if (file?.fieldname === 'audio') {
    if (ALLOWED_AUDIO_MIME_TYPES.has(raw)) {
      if (raw === 'audio/x-m4a') return 'audio/m4a';
      if (raw === 'audio/mp3') return 'audio/mpeg';
      if (raw === 'audio/wave' || raw === 'audio/x-wav') return 'audio/wav';
      return raw;
    }
    if (!raw || raw === 'application/octet-stream' || raw === 'audio/*') {
      const match = Object.entries(AUDIO_EXT_TO_MIME).find(([ext]) => name.endsWith(ext));
      if (match) return match[1];
    }
    return null;
  }

  if (ALLOWED_IMAGE_MIME_TYPES.has(raw)) {
    return raw === 'image/jpg' ? 'image/jpeg' : raw;
  }
  if (!raw || raw === 'application/octet-stream' || raw === 'image/*') {
    const match = Object.entries(IMAGE_EXT_TO_MIME).find(([ext]) => name.endsWith(ext));
    if (match) return match[1];
  }
  return null;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_AUDIO_FILE_BYTES,
    files: 6,
  },
  fileFilter: (_req, file, cb) => {
    if (
      file.fieldname !== 'image' &&
      file.fieldname !== 'images' &&
      file.fieldname !== 'audio'
    ) {
      const err = new Error(
        `Unexpected upload field "${file.fieldname}". Supported fields are "image", "images", and "audio".`
      );
      err.status = 400;
      cb(err);
      return;
    }

    const resolved = resolveUploadMimeType(file);
    if (resolved) {
      file.mimetype = resolved;
      cb(null, true);
      return;
    }

    const message =
      file.fieldname === 'audio'
        ? 'Only audio files (M4A, AAC, MP3, WAV, OGG, FLAC, WEBM, OPUS) are supported.'
        : 'Only image files (JPEG, PNG, WEBP, HEIC) are supported.';
    const err = new Error(message);
    err.status = 400;
    cb(err);
  },
});

function handleImageUpload(req, res, next) {
  upload.fields([
    { name: 'image', maxCount: 4 },
    { name: 'images', maxCount: 4 },
    { name: 'audio', maxCount: 1 },
  ])(req, res, (err) => {
    if (err) {
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          const isAudioField = err.field === 'audio';
          return res.status(400).json({
            message: isAudioField
              ? 'Audio file is too large. Maximum allowed size is 10 MB.'
              : 'File is too large. Maximum allowed size is 8 MB for images and 10 MB for audio.',
          });
        }
        return res.status(400).json({
          message: `Media upload failed: ${err.message}`,
        });
      }

      return res.status(err.status || 400).json({
        message: err.message || 'Invalid media upload.',
      });
    }

    const files = req.files && typeof req.files === 'object' ? req.files : {};
    const singleFieldImages = Array.isArray(files.image) ? files.image : [];
    const multiFieldImages = Array.isArray(files.images) ? files.images : [];
    const imageFiles = [...singleFieldImages, ...multiFieldImages];
    const audioFile = Array.isArray(files.audio) ? files.audio[0] || null : null;

    if (imageFiles.length > MAX_IMAGE_COUNT) {
      for (const img of imageFiles) {
        if (img && typeof img === 'object') img.buffer = null;
      }
      if (audioFile && typeof audioFile === 'object') audioFile.buffer = null;
      return res.status(400).json({
        message: `You can upload up to ${MAX_IMAGE_COUNT} images per diagnosis.`,
      });
    }

    for (const imageFile of imageFiles) {
      if (imageFile && imageFile.size > MAX_IMAGE_FILE_BYTES) {
        for (const img of imageFiles) {
          if (img && typeof img === 'object') img.buffer = null;
        }
        if (audioFile && typeof audioFile === 'object') audioFile.buffer = null;
        return res.status(400).json({
          message: 'Image file is too large. Maximum allowed size is 8 MB.',
        });
      }
    }

    if (audioFile && audioFile.size > MAX_AUDIO_FILE_BYTES) {
      for (const img of imageFiles) {
        if (img && typeof img === 'object') img.buffer = null;
      }
      audioFile.buffer = null;
      return res.status(400).json({
        message: 'Audio file is too large. Maximum allowed size is 10 MB.',
      });
    }

    req.file = imageFiles[0] || null;
    req.imageFiles = imageFiles;
    req.audioFile = audioFile;
    next();
  });
}

const router = Router();

router.post(
  '/analyze',
  requireAuth,
  requireRole('customer', 'admin'),
  handleImageUpload,
  diagnoseAppliance
);

router.post(
  '/washing-machine',
  requireAuth,
  requireRole('customer', 'admin'),
  handleImageUpload,
  diagnoseWashingMachine
);

export default router;
