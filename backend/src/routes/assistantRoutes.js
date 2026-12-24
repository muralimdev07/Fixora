import { Router } from 'express';
import { askAssistant } from '../controllers/assistantController.js';
import { requireAuth, requireRole } from '../middleware/authMiddleware.js';
import { optionalSingleImageUpload } from './complaintRoutes.js';

const router = Router();

router.use(requireAuth);
router.post('/ask', requireRole('customer', 'admin', 'technician'), optionalSingleImageUpload, askAssistant);

export default router;
