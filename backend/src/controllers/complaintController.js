import { pool } from '../config/db.js';
import { analyzeApplianceImage } from '../services/geminiVisionService.js';
import { aiServiceClient } from '../services/aiServiceClient.js';

const RESOLVE_APPLIANCE_MAP = new Map([
  ['washing_machine', 'washing_machine'],
  ['refrigerator', 'refrigerator'],
  ['air_conditioner', 'air_conditioner'],
  ['microwave', 'microwave'],
  ['dishwasher', 'dishwasher'],
  ['water_purifier', 'water_purifier'],
  ['television', 'television'],
  ['other_appliance', 'other_appliance'],
]);

function mapApplianceForVision(applianceType) {
  if (
    applianceType === 'washing_machine' ||
    applianceType === 'refrigerator' ||
    applianceType === 'air_conditioner' ||
    applianceType === 'television'
  ) {
    return applianceType;
  }
  return 'other_appliance';
}

function safeParseJson(value, fallback) {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'object') return value;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch {
      return fallback;
    }
  }
  return fallback;
}

export function formatComplaintRow(row) {
  if (!row) return null;
  const overdueAfter = row.overdue_after ? new Date(row.overdue_after) : null;
  const isOverdue =
    Boolean(overdueAfter) &&
    row.status !== 'Resolved' &&
    overdueAfter.getTime() < Date.now();

  return {
    id: Number(row.id),
    ticketCode: row.ticket_code,
    userId: Number(row.user_id),
    customerName: row.customer_name || undefined,
    customerEmail: row.customer_email || undefined,
    applianceType: row.appliance_type,
    brand: row.brand || '',
    model: row.model || '',
    complaintCategory: row.complaint_category,
    issueSummary: row.issue_summary,
    issueSignature: row.issue_signature,
    description: row.description,
    priority: row.priority,
    safetyRisk: row.safety_risk,
    status: row.status,
    repeatCount: Number(row.repeat_count || 1),
    parentTicketId: row.parent_ticket_id ? Number(row.parent_ticket_id) : null,
    aiSolutionSummary: row.ai_solution_summary || null,
    ragSources: safeParseJson(row.rag_sources_json, []),
    visionAnalysis: safeParseJson(row.vision_analysis_json, null),
    safetyWarnings: safeParseJson(row.safety_warnings_json, []),
    agentTrace: safeParseJson(row.agent_trace_json, []),
    needsCustomerConfirmation: Boolean(row.needs_customer_confirmation),
    customerConfirmedResolved: Boolean(row.customer_confirmed_resolved),
    escalatedReason: row.escalated_reason || null,
    escalatedAt: row.escalated_at ? new Date(row.escalated_at).toISOString() : null,
    overdueAfter: overdueAfter ? overdueAfter.toISOString() : null,
    isOverdue,
    lastCustomerActivityAt: row.last_customer_activity_at
      ? new Date(row.last_customer_activity_at).toISOString()
      : undefined,
    resolvedAt: row.resolved_at ? new Date(row.resolved_at).toISOString() : null,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

function formatMessageRow(row) {
  return {
    id: Number(row.id),
    complaintId: Number(row.complaint_id),
    senderType: row.sender_type,
    agentName: row.agent_name || null,
    messageText: row.message_text,
    metadata: safeParseJson(row.metadata_json, null),
    createdAt: new Date(row.created_at).toISOString(),
  };
}

async function runOptionalSecondaryVision({ imageFile, applianceType, brand, model, description }) {
  if (!imageFile || !Buffer.isBuffer(imageFile.buffer) || imageFile.buffer.length === 0) {
    return null;
  }

  const visionAppliance = mapApplianceForVision(applianceType);
  const analysis = await analyzeApplianceImage({
    applianceType: visionAppliance,
    applianceName: applianceType.replace(/_/g, ' '),
    imageBuffer: imageFile.buffer,
    mimeType: imageFile.mimetype || 'image/jpeg',
    symptoms: description ? [description.slice(0, 120)] : [],
    otherProblem: '',
    brand,
    model,
  });

  return {
    appliance_type: analysis.appliance_type || applianceType,
    visible_observations: analysis.visible_observations || [],
    possible_faults: analysis.possible_faults || [],
    safety_risk: analysis.safety_risk || 'low',
    confidence_level: analysis.confidence_level || 'low',
    verification_status: analysis.verification_status || 'unverified_visual_assessment',
    limitations_note:
      'Visual extraction reflects exterior observations only and does not confirm concealed internal faults.',
  };
}

export async function submitComplaint(req, res, next) {
  try {
    const rawAppliance = String(req.body.applianceType || 'other_appliance')
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, '_');
    const applianceType = RESOLVE_APPLIANCE_MAP.get(rawAppliance) || 'other_appliance';
    const brand = String(req.body.brand || '').trim().slice(0, 80);
    const model = String(req.body.model || '').trim().slice(0, 100);
    const description = String(req.body.description || req.body.complaintText || '').trim();

    if (description.length < 5 || description.length > 4000) {
      return res.status(400).json({
        message: 'Please describe the appliance issue (between 5 and 4000 characters).',
      });
    }

    const [userRows] = await pool.query(
      'SELECT id, full_name, email FROM users WHERE id = ? LIMIT 1',
      [req.auth.userId]
    );
    if (userRows.length === 0) {
      return res.status(401).json({ message: 'Authenticated user not found.' });
    }
    const userRow = userRows[0];

    let visionContext = null;
    if (req.file) {
      try {
        visionContext = await runOptionalSecondaryVision({
          imageFile: req.file,
          applianceType,
          brand,
          model,
          description,
        });
      } catch (visionErr) {
        visionContext = {
          appliance_type: applianceType,
          visible_observations: [],
          possible_faults: [],
          safety_risk: 'low',
          error_note: `Optional secondary image analysis unavailable: ${
            visionErr instanceof Error ? visionErr.message : 'Vision check failed'
          }`,
        };
      }
    }

    const aiResponse = await aiServiceClient.resolveComplaint({
      user_id: Number(req.auth.userId),
      customer_name: userRow.full_name,
      appliance_type: applianceType,
      brand,
      model,
      complaint_text: description,
      ticket_id: req.body.ticketId ? Number(req.body.ticketId) : null,
      vision_context: visionContext,
    });

    const ticketId = Number(aiResponse?.ticket?.id || 0);
    let ticketRecord = null;
    let messages = [];

    if (ticketId > 0) {
      const [rows] = await pool.query(
        'SELECT * FROM complaints WHERE id = ? LIMIT 1',
        [ticketId]
      );
      ticketRecord = formatComplaintRow(rows[0]);
      const [msgRows] = await pool.query(
        'SELECT * FROM complaint_messages WHERE complaint_id = ? ORDER BY created_at ASC, id ASC',
        [ticketId]
      );
      messages = msgRows.map(formatMessageRow);
    }

    return res.status(aiResponse.ticketAction === 'create_new_ticket' ? 201 : 200).json({
      message: aiResponse.isRepeatComplaint
        ? `Updated existing unresolved ticket ${aiResponse.ticketCode} (repeat #${aiResponse.repeatCount}).`
        : `Created support ticket ${aiResponse.ticketCode}.`,
      ticket: ticketRecord,
      messages,
      aiSummary: {
        ticketCode: aiResponse.ticketCode,
        status: aiResponse.status,
        isRepeatComplaint: aiResponse.isRepeatComplaint,
        repeatCount: aiResponse.repeatCount,
        ticketAction: aiResponse.ticketAction,
        complaintCategory: aiResponse.complaintCategory,
        priority: aiResponse.priority,
        safetyRisk: aiResponse.safetyRisk,
        safetyWarnings: aiResponse.safetyWarnings || [],
        solutionText: aiResponse.solutionText || '',
        troubleshootingSteps: aiResponse.troubleshootingSteps || [],
        ragSources: aiResponse.ragSources || [],
        needsCustomerConfirmation: Boolean(aiResponse.needsCustomerConfirmation),
        escalated: Boolean(aiResponse.escalated),
        escalationReason: aiResponse.escalationReason || null,
        followUpStatus: aiResponse.followUpStatus || null,
        agentTrace: aiResponse.agentTrace || [],
        visionContext,
      },
    });
  } catch (error) {
    if (error && error.isAppError) {
      return res.status(error.status || 503).json({ message: error.message });
    }
    return next(error);
  } finally {
    if (req.file && typeof req.file === 'object') {
      req.file.buffer = null;
    }
  }
}

export async function listCustomerComplaints(req, res, next) {
  try {
    const [rows] = await pool.query(
      'SELECT * FROM complaints WHERE user_id = ? ORDER BY updated_at DESC, created_at DESC LIMIT 100',
      [req.auth.userId]
    );
    return res.status(200).json({
      complaints: rows.map(formatComplaintRow),
    });
  } catch (error) {
    return next(error);
  }
}

export async function getComplaintDetails(req, res, next) {
  try {
    const complaintId = Number(req.params.id);
    if (!Number.isInteger(complaintId) || complaintId <= 0) {
      return res.status(400).json({ message: 'Invalid complaint ID.' });
    }

    const [rows] = await pool.query(
      `SELECT c.*, u.full_name AS customer_name, u.email AS customer_email
       FROM complaints c
       LEFT JOIN users u ON u.id = c.user_id
       WHERE c.id = ? LIMIT 1`,
      [complaintId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ message: 'Complaint ticket not found.' });
    }

    const row = rows[0];
    const role = String(req.auth.role || 'customer').toLowerCase();
    if (
      Number(row.user_id) !== Number(req.auth.userId) &&
      role !== 'admin' &&
      role !== 'technician'
    ) {
      return res.status(403).json({ message: 'You do not have access to this complaint.' });
    }

    const [msgRows] = await pool.query(
      'SELECT * FROM complaint_messages WHERE complaint_id = ? ORDER BY created_at ASC, id ASC',
      [complaintId]
    );

    const [bookingRows] = await pool.query(
      `SELECT b.*, u.full_name AS technician_name, tp.service_area
       FROM technician_bookings b
       LEFT JOIN users u ON u.id = b.technician_user_id
       LEFT JOIN technician_profiles tp ON tp.user_id = b.technician_user_id
       WHERE b.complaint_id = ?
       ORDER BY b.created_at DESC
       LIMIT 1`,
      [complaintId]
    );

    return res.status(200).json({
      complaint: {
        ...formatComplaintRow(row),
        messages: msgRows.map(formatMessageRow),
      },
      latestBooking: bookingRows[0]
        ? {
            id: Number(bookingRows[0].id),
            bookingCode: bookingRows[0].booking_code,
            status: bookingRows[0].status,
            preferredDate: bookingRows[0].preferred_date,
            technicianName: bookingRows[0].technician_name,
            serviceArea: bookingRows[0].service_area,
            technicianNotes: bookingRows[0].technician_notes,
          }
        : null,
    });
  } catch (error) {
    return next(error);
  }
}

export async function addComplaintFollowupMessage(req, res, next) {
  try {
    const complaintId = Number(req.params.id);
    if (!Number.isInteger(complaintId) || complaintId <= 0) {
      return res.status(400).json({ message: 'Invalid complaint ID.' });
    }

    const [rows] = await pool.query(
      'SELECT * FROM complaints WHERE id = ? AND user_id = ? LIMIT 1',
      [complaintId, req.auth.userId]
    );
    if (rows.length === 0) {
      return res.status(404).json({ message: 'Complaint ticket not found.' });
    }

    const existing = rows[0];
    if (existing.status === 'Resolved') {
      return res.status(400).json({
        message: 'This complaint is already marked Resolved. Please open a new complaint for a new issue.',
      });
    }

    const messageText = String(req.body.message || req.body.description || '').trim();
    if (messageText.length < 3 || messageText.length > 4000) {
      return res.status(400).json({ message: 'Follow-up message must be 3 to 4000 characters.' });
    }

    const [userRows] = await pool.query(
      'SELECT full_name FROM users WHERE id = ? LIMIT 1',
      [req.auth.userId]
    );

    let visionContext = null;
    if (req.file) {
      visionContext = await runOptionalSecondaryVision({
        imageFile: req.file,
        applianceType: existing.appliance_type,
        brand: existing.brand,
        model: existing.model,
        description: messageText,
      });
    }

    const aiResponse = await aiServiceClient.resolveComplaint({
      user_id: Number(req.auth.userId),
      customer_name: userRows[0]?.full_name || 'Customer',
      appliance_type: existing.appliance_type,
      brand: existing.brand,
      model: existing.model,
      complaint_text: messageText,
      ticket_id: complaintId,
      vision_context: visionContext,
    });

    const [updatedRows] = await pool.query('SELECT * FROM complaints WHERE id = ? LIMIT 1', [
      complaintId,
    ]);
    const [msgRows] = await pool.query(
      'SELECT * FROM complaint_messages WHERE complaint_id = ? ORDER BY created_at ASC, id ASC',
      [complaintId]
    );

    return res.status(200).json({
      message: aiResponse.escalated
        ? `Ticket ${existing.ticket_code} escalated for Admin/Technician review.`
        : `Updated ticket ${existing.ticket_code} with new troubleshooting guidance.`,
      ticket: formatComplaintRow(updatedRows[0]),
      messages: msgRows.map(formatMessageRow),
      aiSummary: aiResponse,
    });
  } catch (error) {
    if (error && error.isAppError) {
      return res.status(error.status || 503).json({ message: error.message });
    }
    return next(error);
  } finally {
    if (req.file && typeof req.file === 'object') {
      req.file.buffer = null;
    }
  }
}

export async function confirmComplaintResolution(req, res, next) {
  try {
    const complaintId = Number(req.params.id);
    if (!Number.isInteger(complaintId) || complaintId <= 0) {
      return res.status(400).json({ message: 'Invalid complaint ID.' });
    }

    const [rows] = await pool.query(
      'SELECT * FROM complaints WHERE id = ? AND user_id = ? LIMIT 1',
      [complaintId, req.auth.userId]
    );
    if (rows.length === 0) {
      return res.status(404).json({ message: 'Complaint ticket not found.' });
    }

    const resolved = req.body.resolved === true || req.body.resolved === 'true';
    const feedback = String(req.body.feedback || '').trim().slice(0, 500);

    if (resolved) {
      await pool.query(
        `UPDATE complaints
         SET status = 'Resolved',
             customer_confirmed_resolved = 1,
             needs_customer_confirmation = 0,
             resolved_at = NOW(),
             last_customer_activity_at = NOW()
         WHERE id = ?`,
        [complaintId]
      );
      await pool.query(
        `INSERT INTO complaint_messages (complaint_id, sender_type, agent_name, message_text)
         VALUES (?, 'customer', 'Customer Confirmation', ?)`,
        [
          complaintId,
          feedback
            ? `Customer confirmed the issue is resolved: "${feedback}"`
            : 'Customer confirmed that the suggested solution resolved the issue. Ticket marked Resolved.',
        ]
      );
    } else {
      const reason = feedback
        ? `Customer reported issue persists: ${feedback}`
        : 'Customer confirmed suggested troubleshooting steps did not resolve the issue.';
      await pool.query(
        `UPDATE complaints
         SET status = 'Escalated',
             customer_confirmed_resolved = 0,
             needs_customer_confirmation = 0,
             escalated_reason = ?,
             escalated_at = COALESCE(escalated_at, NOW()),
             last_customer_activity_at = NOW()
         WHERE id = ?`,
        [reason.slice(0, 255), complaintId]
      );
      await pool.query(
        `INSERT INTO complaint_messages (complaint_id, sender_type, agent_name, message_text)
         VALUES (?, 'ai_agent', 'Agent 5 - Follow-up & Escalation', ?)`,
        [
          complaintId,
          `${reason} Ticket has been escalated to the Admin Operations Dashboard and technician service queue.`,
        ]
      );
    }

    const [updatedRows] = await pool.query('SELECT * FROM complaints WHERE id = ? LIMIT 1', [
      complaintId,
    ]);
    const [msgRows] = await pool.query(
      'SELECT * FROM complaint_messages WHERE complaint_id = ? ORDER BY created_at ASC, id ASC',
      [complaintId]
    );

    return res.status(200).json({
      message: resolved
        ? 'Thank you for confirming. Your ticket is now Resolved.'
        : 'We have escalated your unresolved complaint to our support team.',
      complaint: {
        ...formatComplaintRow(updatedRows[0]),
        messages: msgRows.map(formatMessageRow),
      },
    });
  } catch (error) {
    return next(error);
  }
}
