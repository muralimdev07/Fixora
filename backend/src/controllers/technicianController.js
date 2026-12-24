import crypto from 'node:crypto';
import { pool } from '../config/db.js';

const VALID_BOOKING_STATUSES = new Set([
  'Pending',
  'Accepted',
  'Rejected',
  'In Service',
  'Completed',
  'Cancelled',
]);

function safeParseJsonArray(val) {
  if (Array.isArray(val)) return val;
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function formatTechnicianProfile(row) {
  return {
    id: Number(row.id),
    userId: Number(row.user_id),
    fullName: row.full_name,
    email: row.email,
    applianceExpertise: safeParseJsonArray(row.appliance_expertise_json),
    brandExpertise: safeParseJsonArray(row.brand_expertise_json),
    serviceArea: row.service_area,
    isAvailable: Boolean(row.is_available),
    phone: row.phone || null,
  };
}

function formatBookingRow(row) {
  return {
    id: Number(row.id),
    bookingCode: row.booking_code,
    complaintId: Number(row.complaint_id),
    ticketCode: row.ticket_code || undefined,
    applianceType: row.appliance_type || undefined,
    brand: row.brand || undefined,
    model: row.model || undefined,
    issueSummary: row.issue_summary || undefined,
    customerUserId: Number(row.customer_user_id),
    customerName: row.customer_name || undefined,
    customerEmail: row.customer_email || undefined,
    technicianUserId: Number(row.technician_user_id),
    technicianName: row.technician_name || undefined,
    serviceArea: row.service_area || undefined,
    preferredDate: row.preferred_date || null,
    customerNotes: row.customer_notes || null,
    status: row.status,
    technicianNotes: row.technician_notes || null,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

function normalizeTechnicianAppliance(raw) {
  const clean = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if (!clean) return '';
  if (/(washing_machine|washer|laundry)/.test(clean)) return 'washing_machine';
  if (/(refrigerator|fridge|freezer)/.test(clean)) return 'refrigerator';
  if (/(air_conditioner|split_ac|window_ac|\bac\b|hvac)/.test(clean)) return 'air_conditioner';
  if (/(microwave)/.test(clean)) return 'microwave';
  if (/(dishwasher)/.test(clean)) return 'dishwasher';
  if (/(water_purifier|ro_purifier|\bro\b)/.test(clean)) return 'water_purifier';
  if (/(television|smart_tv|\btv\b)/.test(clean)) return 'television';
  return clean;
}

export async function listAvailableTechnicians(req, res, next) {
  try {
    const applianceFilter = normalizeTechnicianAppliance(req.query.applianceType || '');
    const brandFilter = String(req.query.brand || '').trim().toLowerCase();

    const [rows] = await pool.query(`
      SELECT tp.*, u.full_name, u.email
      FROM technician_profiles tp
      INNER JOIN users u ON u.id = tp.user_id
      WHERE tp.is_available = 1
      ORDER BY tp.updated_at DESC
    `);

    let list = rows.map(formatTechnicianProfile);
    if (applianceFilter && applianceFilter !== 'other_appliance') {
      list = list.filter(
        (tech) =>
          tech.applianceExpertise.length === 0 ||
          tech.applianceExpertise.some(
            (a) => normalizeTechnicianAppliance(a) === applianceFilter
          )
      );
    }

    const hasMeaningfulBrand =
      Boolean(brandFilter) &&
      !['other', 'generic', 'unspecified', 'unknown'].includes(brandFilter);

    list = list.map((tech) => {
      const exactApplianceMatch = Boolean(
        applianceFilter &&
          tech.applianceExpertise.some(
            (a) => normalizeTechnicianAppliance(a) === applianceFilter
          )
      );
      const exactBrandMatch = hasMeaningfulBrand
        ? tech.brandExpertise.some((b) => String(b).trim().toLowerCase() === brandFilter)
        : false;
      return {
        ...tech,
        exactApplianceMatch,
        exactBrandMatch,
      };
    });

    list.sort(
      (a, b) =>
        Number(b.exactApplianceMatch) - Number(a.exactApplianceMatch) ||
        Number(b.exactBrandMatch) - Number(a.exactBrandMatch)
    );

    return res.status(200).json({ technicians: list });
  } catch (error) {
    return next(error);
  }
}

export async function getMyTechnicianProfile(req, res, next) {
  try {
    const [rows] = await pool.query(
      `SELECT tp.*, u.full_name, u.email
       FROM technician_profiles tp
       INNER JOIN users u ON u.id = tp.user_id
       WHERE tp.user_id = ? LIMIT 1`,
      [req.auth.userId]
    );

    if (rows.length === 0) {
      return res.status(200).json({ profile: null });
    }

    return res.status(200).json({ profile: formatTechnicianProfile(rows[0]) });
  } catch (error) {
    return next(error);
  }
}

export async function upsertMyTechnicianProfile(req, res, next) {
  try {
    const applianceExpertise = Array.isArray(req.body.applianceExpertise)
      ? req.body.applianceExpertise.map((v) => String(v).trim()).filter(Boolean)
      : [];
    const brandExpertise = Array.isArray(req.body.brandExpertise)
      ? req.body.brandExpertise.map((v) => String(v).trim()).filter(Boolean)
      : [];
    const serviceArea = String(req.body.serviceArea || '').trim();
    const isAvailable = req.body.isAvailable !== false;
    const phone = String(req.body.phone || '').trim().slice(0, 40) || null;

    if (!serviceArea || serviceArea.length < 2) {
      return res.status(400).json({ message: 'Service area is required.' });
    }
    if (applianceExpertise.length === 0) {
      return res
        .status(400)
        .json({ message: 'Select at least one appliance category expertise.' });
    }

    await pool.query(
      `INSERT INTO technician_profiles
         (user_id, appliance_expertise_json, brand_expertise_json, service_area, is_available, phone)
       VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         appliance_expertise_json = VALUES(appliance_expertise_json),
         brand_expertise_json = VALUES(brand_expertise_json),
         service_area = VALUES(service_area),
         is_available = VALUES(is_available),
         phone = VALUES(phone)`,
      [
        req.auth.userId,
        JSON.stringify(applianceExpertise),
        JSON.stringify(brandExpertise),
        serviceArea.slice(0, 160),
        isAvailable ? 1 : 0,
        phone,
      ]
    );

    const [rows] = await pool.query(
      `SELECT tp.*, u.full_name, u.email
       FROM technician_profiles tp
       INNER JOIN users u ON u.id = tp.user_id
       WHERE tp.user_id = ? LIMIT 1`,
      [req.auth.userId]
    );

    return res.status(200).json({
      message: 'Technician profile saved successfully.',
      profile: formatTechnicianProfile(rows[0]),
    });
  } catch (error) {
    return next(error);
  }
}

export async function createTechnicianBooking(req, res, next) {
  try {
    const complaintId = Number(req.body.complaintId);
    const technicianUserId = Number(req.body.technicianUserId);
    const preferredDate = String(req.body.preferredDate || '').trim().slice(0, 40) || null;
    const customerNotes = String(req.body.customerNotes || '').trim().slice(0, 1000) || null;

    if (!Number.isInteger(complaintId) || !Number.isInteger(technicianUserId)) {
      return res.status(400).json({
        message: 'Valid complaintId and technicianUserId are required.',
      });
    }

    const [complaintRows] = await pool.query(
      'SELECT * FROM complaints WHERE id = ? AND user_id = ? LIMIT 1',
      [complaintId, req.auth.userId]
    );
    if (complaintRows.length === 0) {
      return res.status(404).json({ message: 'Complaint ticket not found.' });
    }

    const [techRows] = await pool.query(
      'SELECT user_id FROM technician_profiles WHERE user_id = ? AND is_available = 1 LIMIT 1',
      [technicianUserId]
    );
    if (techRows.length === 0) {
      return res.status(404).json({ message: 'Selected technician is not currently available.' });
    }

    const bookingCode = `BK-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const [insertResult] = await pool.query(
      `INSERT INTO technician_bookings
         (booking_code, complaint_id, customer_user_id, technician_user_id, preferred_date, customer_notes, status)
       VALUES (?, ?, ?, ?, ?, ?, 'Pending')`,
      [bookingCode, complaintId, req.auth.userId, technicianUserId, preferredDate, customerNotes]
    );

    await pool.query(
      `INSERT INTO complaint_messages (complaint_id, sender_type, agent_name, message_text)
       VALUES (?, 'system', 'Technician Dispatch', ?)`,
      [
        complaintId,
        `Service booking ${bookingCode} submitted to technician${
          preferredDate ? ` for ${preferredDate}` : ''
        }.`,
      ]
    );

    const [rows] = await pool.query(
      `SELECT b.*, c.ticket_code, c.appliance_type, c.brand, c.model, c.issue_summary,
              cu.full_name AS customer_name, cu.email AS customer_email,
              tu.full_name AS technician_name, tp.service_area
       FROM technician_bookings b
       INNER JOIN complaints c ON c.id = b.complaint_id
       INNER JOIN users cu ON cu.id = b.customer_user_id
       INNER JOIN users tu ON tu.id = b.technician_user_id
       LEFT JOIN technician_profiles tp ON tp.user_id = b.technician_user_id
       WHERE b.id = ? LIMIT 1`,
      [insertResult.insertId]
    );

    return res.status(201).json({
      message: `Booking request ${bookingCode} sent to technician.`,
      booking: formatBookingRow(rows[0]),
    });
  } catch (error) {
    return next(error);
  }
}

export async function listBookings(req, res, next) {
  try {
    const role = String(req.auth.role || 'customer').toLowerCase();
    let whereSql = 'WHERE b.customer_user_id = ?';
    let params = [req.auth.userId];

    if (role === 'technician') {
      whereSql = 'WHERE b.technician_user_id = ?';
    } else if (role === 'admin' || role === 'shop_owner') {
      whereSql = '';
      params = [];
    }

    const [rows] = await pool.query(
      `SELECT b.*, c.ticket_code, c.appliance_type, c.brand, c.model, c.issue_summary,
              cu.full_name AS customer_name, cu.email AS customer_email,
              tu.full_name AS technician_name, tp.service_area
       FROM technician_bookings b
       INNER JOIN complaints c ON c.id = b.complaint_id
       INNER JOIN users cu ON cu.id = b.customer_user_id
       INNER JOIN users tu ON tu.id = b.technician_user_id
       LEFT JOIN technician_profiles tp ON tp.user_id = b.technician_user_id
       ${whereSql}
       ORDER BY b.updated_at DESC
       LIMIT 100`,
      params
    );

    return res.status(200).json({ bookings: rows.map(formatBookingRow) });
  } catch (error) {
    return next(error);
  }
}

export async function updateBookingStatus(req, res, next) {
  try {
    const bookingId = Number(req.params.id);
    const status = String(req.body.status || '').trim();
    const technicianNotes = String(req.body.technicianNotes || '').trim().slice(0, 1000) || null;

    if (!Number.isInteger(bookingId) || !VALID_BOOKING_STATUSES.has(status)) {
      return res.status(400).json({
        message: 'Valid booking ID and status (Accepted, Rejected, In Service, Completed) are required.',
      });
    }

    const [rows] = await pool.query('SELECT * FROM technician_bookings WHERE id = ? LIMIT 1', [
      bookingId,
    ]);
    if (rows.length === 0) {
      return res.status(404).json({ message: 'Booking not found.' });
    }

    const booking = rows[0];
    const role = String(req.auth.role || '').toLowerCase();
    if (
      Number(booking.technician_user_id) !== Number(req.auth.userId) &&
      role !== 'admin' &&
      role !== 'shop_owner'
    ) {
      return res.status(403).json({ message: 'Only the assigned technician can update this booking.' });
    }

    await pool.query(
      `UPDATE technician_bookings
       SET status = ?, technician_notes = COALESCE(?, technician_notes)
       WHERE id = ?`,
      [status, technicianNotes, bookingId]
    );

    // Reflect technician service transition cleanly on the linked complaint ticket
    if (status === 'Rejected') {
      await pool.query(
        `UPDATE complaints
         SET status = 'Escalated',
             escalation_status = 'escalated',
             customer_confirmation_status = 'not_requested',
             technician_assignment_status = 'rejected_needs_reassignment',
             needs_customer_confirmation = 0,
             escalated_reason = 'Technician rejected service booking; needs re-assignment',
             escalated_at = COALESCE(escalated_at, NOW())
         WHERE id = ? AND status NOT IN ('Resolved', 'Closed')`,
        [booking.complaint_id]
      );
    } else if (status === 'Accepted') {
      await pool.query(
        `UPDATE complaints
         SET status = CASE WHEN status IN ('Open', 'Escalated') THEN 'Assigned' ELSE status END,
             escalation_status = 'none',
             technician_assignment_status = ?
         WHERE id = ? AND status NOT IN ('Resolved', 'Closed')`,
        [`assigned (${booking.booking_code})`, booking.complaint_id]
      );
    } else if (status === 'In Service') {
      await pool.query(
        `UPDATE complaints
         SET status = CASE WHEN status IN ('Open', 'Assigned', 'Escalated') THEN 'In Progress' ELSE status END,
             escalation_status = 'none',
             technician_assignment_status = ?
         WHERE id = ? AND status NOT IN ('Resolved', 'Closed')`,
        [`in_service (${booking.booking_code})`, booking.complaint_id]
      );
    } else if (status === 'Completed') {
      await pool.query(
        `UPDATE complaints
         SET status = 'Awaiting Customer Confirmation',
             escalation_status = 'none',
             customer_confirmation_status = 'pending',
             needs_customer_confirmation = 1,
             technician_assignment_status = ?
         WHERE id = ? AND status NOT IN ('Resolved', 'Closed')`,
        [`completed (${booking.booking_code})`, booking.complaint_id]
      );
    }

    await pool.query(
      `INSERT INTO complaint_messages (complaint_id, sender_type, agent_name, message_text)
       VALUES (?, 'technician', 'Technician Service Update', ?)`,
      [
        booking.complaint_id,
        status === 'Accepted'
          ? `Your technician is booked! Booking ${booking.booking_code} accepted${
              technicianNotes ? `: ${technicianNotes}` : '.'
            }`
          : `Booking ${booking.booking_code} updated to ${status}${
              technicianNotes ? `: ${technicianNotes}` : '.'
            }`,
      ]
    );

    const [updatedRows] = await pool.query(
      `SELECT b.*, c.ticket_code, c.appliance_type, c.brand, c.model, c.issue_summary,
              cu.full_name AS customer_name, cu.email AS customer_email,
              tu.full_name AS technician_name, tp.service_area
       FROM technician_bookings b
       INNER JOIN complaints c ON c.id = b.complaint_id
       INNER JOIN users cu ON cu.id = b.customer_user_id
       INNER JOIN users tu ON tu.id = b.technician_user_id
       LEFT JOIN technician_profiles tp ON tp.user_id = b.technician_user_id
       WHERE b.id = ? LIMIT 1`,
      [bookingId]
    );

    return res.status(200).json({
      message: `Booking ${booking.booking_code} marked ${status}.`,
      booking: formatBookingRow(updatedRows[0]),
    });
  } catch (error) {
    return next(error);
  }
}
