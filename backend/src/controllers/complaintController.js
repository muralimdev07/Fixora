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
    row.status !== 'Closed' &&
    overdueAfter.getTime() < Date.now();
  const agentTrace = safeParseJson(row.agent_trace_json, []);
  const agent2Step = Array.isArray(agentTrace)
    ? agentTrace.find((s) => /agent\s*2/i.test(String(s?.agent || '')))
    : null;
  let agent2Relationship = null;
  if (agent2Step?.decision) {
    const m = String(agent2Step.decision).match(
      /(exact_duplicate|similar_previous_complaint|repeated_after_resolution|uncertain_relationship|unrelated_history|no_previous_complaint)/i
    );
    if (m) agent2Relationship = m[1].toLowerCase();
  }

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
    escalationStatus:
      row.escalation_status || (row.status === 'Escalated' ? 'escalated' : 'none'),
    customerConfirmationStatus:
      row.customer_confirmation_status ||
      (row.customer_confirmed_resolved
        ? 'confirmed'
        : row.needs_customer_confirmation
          ? 'pending'
          : 'not_requested'),
    assignedQueue: row.assigned_queue || null,
    technicianAssignmentStatus: row.technician_assignment_status || 'unassigned',
    customerNotificationStatus: row.customer_notification_status || 'pending',
    diagnosisConfidence: row.diagnosis_confidence || null,
    repeatCount: Number(row.repeat_count || 1),
    parentTicketId: row.parent_ticket_id ? Number(row.parent_ticket_id) : null,
    parentTicketCode: row.parent_ticket_code || null,
    parentIssueSummary: row.parent_issue_summary || null,
    parentSolutionSummary: row.parent_solution_summary || null,
    aiSolutionSummary: row.ai_solution_summary || null,
    latestBooking: row.latest_booking || null,
    agent2Summary: agent2Step
      ? {
          relationship: agent2Relationship,
          explanation: agent2Step.explanation || agent2Step.summary || null,
          result: agent2Step.result || null,
          evidence: agent2Step.evidence || null,
        }
      : null,
    ragSources: safeParseJson(row.rag_sources_json, []),
    visionAnalysis: safeParseJson(row.vision_analysis_json, null),
    safetyWarnings: safeParseJson(row.safety_warnings_json, []),
    agentTrace,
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

export async function enrichComplaintRowsWithMeta(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return rows;

  const complaintIds = [...new Set(rows.map((r) => Number(r.id)).filter((n) => n > 0))];
  const parentIds = [
    ...new Set(rows.map((r) => (r.parent_ticket_id ? Number(r.parent_ticket_id) : 0)).filter((n) => n > 0)),
  ];

  const parentMap = new Map();
  if (parentIds.length > 0) {
    const placeholders = parentIds.map(() => '?').join(',');
    const [parentRows] = await pool.query(
      `SELECT id, ticket_code, issue_summary, ai_solution_summary FROM complaints WHERE id IN (${placeholders})`,
      parentIds
    );
    for (const p of parentRows || []) {
      parentMap.set(Number(p.id), p);
    }
  }

  const bookingMap = new Map();
  if (complaintIds.length > 0) {
    const placeholders = complaintIds.map(() => '?').join(',');
    const [bookingRows] = await pool.query(
      `SELECT b.complaint_id, b.booking_code, b.status, b.preferred_date, b.technician_notes,
              u.full_name AS technician_name, tp.service_area
       FROM technician_bookings b
       LEFT JOIN users u ON u.id = b.technician_user_id
       LEFT JOIN technician_profiles tp ON tp.user_id = b.technician_user_id
       WHERE b.complaint_id IN (${placeholders})
       ORDER BY b.created_at DESC, b.id DESC`,
      complaintIds
    );
    for (const b of bookingRows || []) {
      const cid = Number(b.complaint_id);
      if (!bookingMap.has(cid)) {
        bookingMap.set(cid, {
          bookingCode: b.booking_code,
          status: b.status,
          preferredDate: b.preferred_date || null,
          technicianName: b.technician_name || null,
          serviceArea: b.service_area || null,
          technicianNotes: b.technician_notes || null,
        });
      }
    }
  }

  return rows.map((row) => {
    const parent = row.parent_ticket_id ? parentMap.get(Number(row.parent_ticket_id)) : null;
    const booking = bookingMap.get(Number(row.id)) || null;
    return {
      ...row,
      parent_ticket_code: parent?.ticket_code || row.parent_ticket_code || null,
      parent_issue_summary: parent?.issue_summary || row.parent_issue_summary || null,
      parent_ai_solution_summary:
        parent?.ai_solution_summary || row.parent_ai_solution_summary || null,
      latest_booking: booking,
    };
  });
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

export const secondaryVisionDeps = {
  analyzeApplianceImage,
};

async function runOptionalSecondaryVision({ imageFile, applianceType, brand, model, description }) {
  if (!imageFile || !Buffer.isBuffer(imageFile.buffer) || imageFile.buffer.length === 0) {
    return null;
  }

  const visionAppliance = mapApplianceForVision(applianceType);
  const analysis = await secondaryVisionDeps.analyzeApplianceImage({
    applianceType: visionAppliance,
    applianceName: applianceType.replace(/_/g, ' '),
    images: [
      {
        buffer: imageFile.buffer,
        mimeType: imageFile.mimetype || 'image/jpeg',
      },
    ],
    reportedSymptoms: description ? [description.slice(0, 120)] : [],
    brand,
    model,
  });

  const normalizedSafetyRisk =
    typeof analysis.safety_risk === 'string'
      ? analysis.safety_risk
      : analysis.safety_risk?.level || 'low';
  const normalizedConfidence =
    analysis.confidence_level ||
    analysis.confidenceAndLimitations?.confidenceLevel ||
    analysis.confidence_and_limitations?.confidenceLevel ||
    'low';

  return {
    appliance_type: analysis.appliance_type || applianceType,
    detected_appliance_id: analysis.detected_appliance_id || null,
    condition_classification: analysis.condition_classification || 'uncertain',
    fault_category: analysis.fault_category || null,
    visible_observations: analysis.visible_observations || [],
    identified_components: analysis.identified_components || [],
    possible_faults: analysis.possible_faults || [],
    safety_risk: normalizedSafetyRisk,
    safety_warnings: analysis.safetyWarnings || [],
    confidence_level: normalizedConfidence,
    verification_status: analysis.verification_status || 'unverified_visual_assessment',
    missing_details: analysis.missing_information?.missing_details || [],
    limitations_note:
      analysis.condition_classification === 'unrelated_image'
        ? `Attached photo did not match selected "${applianceType.replace(/_/g, ' ')}" and was flagged as unrelated/mismatched.`
        : 'Visual extraction reflects exterior observations only and does not confirm concealed internal faults.',
  };
}

export async function safeRunOptionalSecondaryVision({
  imageFile,
  applianceType,
  brand,
  model,
  description,
}) {
  if (!imageFile) {
    return null;
  }
  try {
    return await runOptionalSecondaryVision({
      imageFile,
      applianceType,
      brand,
      model,
      description,
    });
  } catch (visionErr) {
    return {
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

const userSubmissionTail = new Map();

async function withUserSubmissionLock(userId, workFn) {
  const key = String(userId);
  const previous = userSubmissionTail.get(key) || Promise.resolve();
  let releaseLock;
  const current = new Promise((resolve) => {
    releaseLock = resolve;
  });
  userSubmissionTail.set(key, previous.catch(() => {}).then(() => current));

  await previous.catch(() => {});
  try {
    return await workFn();
  } finally {
    releaseLock();
    if (userSubmissionTail.get(key) === current) {
      userSubmissionTail.delete(key);
    }
  }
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
    const confirmRecurrence =
      req.body.confirmRecurrence === true ||
      String(req.body.confirmRecurrence || '').toLowerCase() === 'true';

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

    const outcome = await withUserSubmissionLock(req.auth.userId, async () => {
      const visionContext = await safeRunOptionalSecondaryVision({
        imageFile: req.file,
        applianceType,
        brand,
        model,
        description,
      });

      const aiResponse = await aiServiceClient.resolveComplaint({
        user_id: Number(req.auth.userId),
        customer_name: userRow.full_name,
        appliance_type: applianceType,
        brand,
        model,
        complaint_text: description,
        ticket_id: req.body.ticketId ? Number(req.body.ticketId) : null,
        confirm_recurrence: confirmRecurrence,
        vision_context: visionContext,
      });

      const ticketId = Number(aiResponse?.ticket?.id || aiResponse?.parentTicketId || 0);
      let ticketRecord = null;
      let messages = [];

      if (ticketId > 0) {
        const [rows] = await pool.query(
          'SELECT * FROM complaints WHERE id = ? LIMIT 1',
          [ticketId]
        );
        if (rows.length > 0) {
          const enriched = await enrichComplaintRowsWithMeta(rows);
          ticketRecord = formatComplaintRow(enriched[0]);
          const [msgRows] = await pool.query(
            'SELECT * FROM complaint_messages WHERE complaint_id = ? ORDER BY created_at ASC, id ASC',
            [ticketId]
          );
          messages = msgRows.map(formatMessageRow);
        }
      }

      return { aiResponse, visionContext, ticketRecord, messages };
    });

    const { aiResponse, visionContext, ticketRecord, messages } = outcome;
    const recurrenceConfirmationNeeded = Boolean(
      aiResponse.recurrenceConfirmationNeeded ||
        aiResponse.ticketAction === 'ask_recurrence_confirmation'
    );
    const isDuplicateUpdate = aiResponse.ticketAction === 'update_existing_ticket';

    let responseMessage = `Created support ticket ${aiResponse.ticketCode}.`;
    if (recurrenceConfirmationNeeded) {
      const priorSummary =
        aiResponse.matchedPreviousSolution ||
        aiResponse.matchedTechnicianRemarks ||
        'Marked resolved previously.';
      responseMessage = `We found a previously resolved ticket ${
        aiResponse.matchedTicketCode || aiResponse.ticketCode
      } (${aiResponse.matchedPreviousDiagnosis || description.slice(0, 80)}). Previous resolution: ${String(
        priorSummary
      ).slice(
        0,
        220
      )}. Has the same problem returned? Confirm recurrence to create a linked follow-up ticket.`;
    } else if (isDuplicateUpdate) {
      const prevUpdate =
        aiResponse.matchedPreviousSolution ||
        aiResponse.solutionText ||
        `Ticket is currently ${aiResponse.status || 'Open'}.`;
      const brandAppliance =
        [aiResponse.brand, String(aiResponse.applianceType || '').replace(/_/g, ' ')]
          .filter(
            (part) => part && !['generic', 'unknown', 'other', 'unspecified'].includes(String(part).toLowerCase())
          )
          .join(' ')
          .trim() || 'appliance';
      responseMessage = `We found that you previously reported ${
        aiResponse.matchedPreviousDiagnosis || description.slice(0, 100)
      } in your ${brandAppliance}. Your complaint is already registered under ticket ${
        aiResponse.ticketCode
      } (Status: ${aiResponse.status}). Here is the previous update: ${String(prevUpdate).slice(
        0,
        240
      )}. No new ticket has been created.`;
    }

    return res.status(aiResponse.ticketAction === 'create_new_ticket' ? 201 : 200).json({
      message: responseMessage,
      duplicatePrevented: isDuplicateUpdate || recurrenceConfirmationNeeded,
      recurrenceConfirmationNeeded,
      ticket: ticketRecord,
      messages,
      aiSummary: {
        ticketCode: aiResponse.ticketCode,
        status: aiResponse.status,
        escalationStatus: aiResponse.escalationStatus || 'none',
        customerConfirmationStatus: aiResponse.customerConfirmationStatus || 'not_requested',
        isRepeatComplaint: aiResponse.isRepeatComplaint,
        recurrenceConfirmationNeeded,
        historyRelationship: aiResponse.historyRelationship || 'no_previous_complaint',
        historyEvidence: aiResponse.historyEvidence || {},
        matchedTicketCode: aiResponse.matchedTicketCode || null,
        matchedTicketStatus: aiResponse.matchedTicketStatus || null,
        parentTicketCode: aiResponse.parentTicketCode || ticketRecord?.parentTicketCode || null,
        matchedPreviousDiagnosis: aiResponse.matchedPreviousDiagnosis || null,
        matchedPreviousSolution: aiResponse.matchedPreviousSolution || null,
        matchedTechnicianRemarks: aiResponse.matchedTechnicianRemarks || null,
        matchedResolvedAt: aiResponse.matchedResolvedAt || null,
        historyMissingDetails: aiResponse.historyMissingDetails || [],
        repeatCount: aiResponse.repeatCount,
        parentTicketId: aiResponse.parentTicketId || null,
        ticketAction: aiResponse.ticketAction,
        complaintCategory: aiResponse.complaintCategory,
        faultClassification: aiResponse.faultClassification || aiResponse.complaintCategory,
        priority: aiResponse.priority,
        severity: aiResponse.severity || aiResponse.priority,
        safetyRisk: aiResponse.safetyRisk,
        safetyWarnings: aiResponse.safetyWarnings || [],
        extractedFacts: aiResponse.extractedFacts || {},
        aiAssumptions: aiResponse.aiAssumptions || {},
        missingInformation: aiResponse.missingInformation || [],
        reportedSymptoms: aiResponse.reportedSymptoms || aiResponse.extractedFacts?.reported_symptoms || [],
        reportedFaultCategories:
          aiResponse.reportedFaultCategories || aiResponse.extractedFacts?.reported_fault_categories || [],
        clarificationNeeded: Boolean(aiResponse.clarificationNeeded),
        clarificationQuestions:
          aiResponse.clarificationQuestions || aiResponse.extractedFacts?.clarification_questions || [],
        solutionText: aiResponse.solutionText || '',
        troubleshootingSteps: aiResponse.troubleshootingSteps || [],
        ragSources: aiResponse.ragSources || [],
        rejectedMismatchedSources: aiResponse.rejectedMismatchedSources || [],
        compatibilitySummary: aiResponse.compatibilitySummary || '',
        relevantFaultEvidence: aiResponse.relevantFaultEvidence || [],
        diagnosisConfidence: aiResponse.diagnosisConfidence || 'medium',
        withheldReason: aiResponse.withheldReason || null,
        llmAvailable: aiResponse.llmAvailable !== false,
        needsCustomerConfirmation: Boolean(aiResponse.needsCustomerConfirmation),
        escalated: Boolean(aiResponse.escalated),
        escalationReason: aiResponse.escalationReason || null,
        escalationEvidence: aiResponse.escalationEvidence || [],
        assignedQueue: aiResponse.assignedQueue || null,
        technicianAssignmentStatus: aiResponse.technicianAssignmentStatus || 'unassigned',
        requiredNextAction: aiResponse.requiredNextAction || '',
        customerNotificationStatus: aiResponse.customerNotificationStatus || 'pending',
        availableTechniciansCount: Number(aiResponse.availableTechniciansCount || 0),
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
    const enriched = await enrichComplaintRowsWithMeta(rows);
    return res.status(200).json({
      complaints: enriched.map(formatComplaintRow),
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
    if (role === 'customer' && Number(row.user_id) !== Number(req.auth.userId)) {
      return res.status(403).json({ message: 'You do not have access to this complaint.' });
    }
    if (role === 'technician') {
      const [assignedRows] = await pool.query(
        'SELECT id FROM technician_bookings WHERE complaint_id = ? AND technician_user_id = ? LIMIT 1',
        [complaintId, req.auth.userId]
      );
      if (assignedRows.length === 0) {
        return res.status(403).json({ message: 'You are not assigned to this complaint.' });
      }
    } else if (role !== 'customer' && role !== 'admin') {
      return res.status(403).json({ message: 'You do not have access to this complaint.' });
    }

    const enrichedRows = await enrichComplaintRowsWithMeta([row]);
    const formatted = formatComplaintRow(enrichedRows[0]);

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
        ...formatted,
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

    const visionContext = await safeRunOptionalSecondaryVision({
      imageFile: req.file,
      applianceType: existing.appliance_type,
      brand: existing.brand,
      model: existing.model,
      description: messageText,
    });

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

    if (rows[0].status === 'Closed') {
      return res.status(400).json({
        message: 'Closed tickets cannot be modified. Please submit a new complaint if an issue recurs.',
      });
    }

    const resolved = req.body.resolved === true || req.body.resolved === 'true';
    const feedback = String(req.body.feedback || '').trim().slice(0, 500);

    if (resolved) {
      await pool.query(
        `UPDATE complaints
         SET status = 'Resolved',
             escalation_status = 'none',
             customer_confirmation_status = 'confirmed',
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
             escalation_status = 'escalated',
             customer_confirmation_status = 'rejected',
             customer_confirmed_resolved = 0,
             needs_customer_confirmation = 0,
             assigned_queue = COALESCE(assigned_queue, 'Admin Escalation Queue'),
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
