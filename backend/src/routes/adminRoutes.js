import { Router } from 'express';
import {
  getAdminOverview,
  ingestKnowledgeDocument,
  listAdminComplaints,
  listKnowledgeDocuments,
  triggerOverdueEscalationScan,
  updateAdminComplaintStatus,
} from '../controllers/adminController.js';
import { requireAuth, requireRole } from '../middleware/authMiddleware.js';

const router = Router();

router.use(requireAuth, requireRole('admin', 'shop_owner'));

router.get('/overview', getAdminOverview);
router.get('/complaints', listAdminComplaints);
router.patch('/complaints/:id/status', updateAdminComplaintStatus);
router.post('/complaints/escalation-scan', triggerOverdueEscalationScan);
router.get('/knowledge', listKnowledgeDocuments);
router.post('/knowledge/ingest', ingestKnowledgeDocument);

export default router;
