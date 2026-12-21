import { Router } from 'express';
import {
  createTechnicianBooking,
  getMyTechnicianProfile,
  listAvailableTechnicians,
  listBookings,
  updateBookingStatus,
  upsertMyTechnicianProfile,
} from '../controllers/technicianController.js';
import { requireAuth, requireRole } from '../middleware/authMiddleware.js';

const router = Router();

router.use(requireAuth);

// Customers & admins can discover available technicians and request bookings
router.get('/', requireRole('customer', 'admin', 'shop_owner'), listAvailableTechnicians);
router.post('/bookings', requireRole('customer', 'admin'), createTechnicianBooking);

// Role-filtered bookings list (customers see theirs, technicians see theirs, admin sees all)
router.get('/bookings', listBookings);

// Technician-only status updates & profile management
router.patch(
  '/bookings/:id/status',
  requireRole('technician', 'admin', 'shop_owner'),
  updateBookingStatus
);
router.get(
  '/me/profile',
  requireRole('technician', 'admin', 'shop_owner'),
  getMyTechnicianProfile
);
router.put(
  '/me/profile',
  requireRole('technician', 'admin', 'shop_owner'),
  upsertMyTechnicianProfile
);

export default router;
