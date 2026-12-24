import { pool } from '../config/db.js';
import { enrichComplaintRowsWithMeta, formatComplaintRow } from './complaintController.js';
import { aiServiceClient } from '../services/aiServiceClient.js';

const VALID_TICKET_STATUSES = new Set([
  'Open',
  'Assigned',
  'In Progress',
  'Awaiting Customer Confirmation',
  'Escalated',
  'Resolved',
  'Closed',
]);

const ALLOWED_STATUS_TRANSITIONS = new Map([
  ['Open', new Set(['Open', 'Assigned', 'In Progress', 'Awaiting Customer Confirmation', 'Escalated', 'Resolved'])],
  ['Assigned', new Set(['Assigned', 'In Progress', 'Awaiting Customer Confirmation', 'Escalated', 'Resolved'])],
  ['In Progress', new Set(['In Progress', 'Assigned', 'Awaiting Customer Confirmation', 'Escalated', 'Resolved'])],
  ['Awaiting Customer Confirmation', new Set(['Awaiting Customer Confirmation', 'In Progress', 'Assigned', 'Escalated', 'Resolved'])],
  ['Escalated', new Set(['Escalated', 'Assigned', 'In Progress', 'Awaiting Customer Confirmation', 'Resolved'])],
  ['Resolved', new Set(['Resolved', 'Closed', 'Escalated'])],
  ['Closed', new Set(['Closed'])],
]);

export async function getAdminOverview(_req, res, next) {
  try {
    const [summaryRows] = await pool.query(`
      SELECT
        COUNT(*) AS total_complaints,
        SUM(CASE WHEN status IN ('Open', 'Assigned') THEN 1 ELSE 0 END) AS open_count,
        SUM(CASE WHEN status IN ('In Progress', 'Awaiting Customer Confirmation') THEN 1 ELSE 0 END) AS in_progress_count,
        SUM(CASE WHEN status = 'Escalated' THEN 1 ELSE 0 END) AS escalated_count,
        SUM(CASE WHEN status IN ('Resolved', 'Closed') THEN 1 ELSE 0 END) AS resolved_count,
        SUM(CASE WHEN repeat_count >= 2 THEN 1 ELSE 0 END) AS repeat_complaint_count,
        SUM(CASE WHEN status NOT IN ('Resolved', 'Closed') AND overdue_after IS NOT NULL AND overdue_after < NOW() THEN 1 ELSE 0 END) AS overdue_count
      FROM complaints
    `);

    const [catRows] = await pool.query(`
      SELECT complaint_category AS category, COUNT(*) AS count
      FROM complaints
      GROUP BY complaint_category
      ORDER BY count DESC
      LIMIT 12
    `);

    const [prioRows] = await pool.query(`
      SELECT priority, COUNT(*) AS count
      FROM complaints
      GROUP BY priority
    `);

    const [appRows] = await pool.query(`
      SELECT appliance_type AS applianceType, COUNT(*) AS count
      FROM complaints
      GROUP BY appliance_type
      ORDER BY count DESC
    `);

    const summary = summaryRows[0] || {};
    return res.status(200).json({
      metrics: {
        totalComplaints: Number(summary.total_complaints || 0),
        openCount: Number(summary.open_count || 0),
        inProgressCount: Number(summary.in_progress_count || 0),
        escalatedCount: Number(summary.escalated_count || 0),
        resolvedCount: Number(summary.resolved_count || 0),
        repeatComplaintCount: Number(summary.repeat_complaint_count || 0),
        overdueCount: Number(summary.overdue_count || 0),
        byCategory: catRows.map((r) => ({
          category: r.category,
          count: Number(r.count),
        })),
        byPriority: prioRows.map((r) => ({
          priority: r.priority,
          count: Number(r.count),
        })),
        byAppliance: appRows.map((r) => ({
          applianceType: r.applianceType,
          count: Number(r.count),
        })),
      },
    });
  } catch (error) {
    return next(error);
  }
}

export async function listAdminComplaints(req, res, next) {
  try {
    const clauses = [];
    const params = [];

    const status = String(req.query.status || '').trim();
    const priority = String(req.query.priority || '').trim();
    const applianceType = String(req.query.applianceType || '').trim();
    const search = String(req.query.search || '').trim();
    const repeatedOnly = req.query.repeatedOnly === 'true';
    const overdueOnly = req.query.overdueOnly === 'true';

    if (status && VALID_TICKET_STATUSES.has(status)) {
      clauses.push('c.status = ?');
      params.push(status);
    }
    if (priority) {
      clauses.push('c.priority = ?');
      params.push(priority);
    }
    if (applianceType) {
      clauses.push('c.appliance_type = ?');
      params.push(applianceType);
    }
    if (repeatedOnly) {
      clauses.push('c.repeat_count >= 2');
    }
    if (overdueOnly) {
      clauses.push("c.status != 'Resolved' AND c.overdue_after IS NOT NULL AND c.overdue_after < NOW()");
    }
    if (search) {
      clauses.push(
        '(c.ticket_code LIKE ? OR c.issue_summary LIKE ? OR c.brand LIKE ? OR u.full_name LIKE ? OR u.email LIKE ?)'
      );
      const like = `%${search}%`;
      params.push(like, like, like, like, like);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const [rows] = await pool.query(
      `SELECT c.*, u.full_name AS customer_name, u.email AS customer_email
       FROM complaints c
       LEFT JOIN users u ON u.id = c.user_id
       ${whereSql}
       ORDER BY
         CASE WHEN c.status = 'Escalated' THEN 0 WHEN c.status = 'Open' THEN 1 WHEN c.status = 'In Progress' THEN 2 ELSE 3 END,
         c.updated_at DESC
       LIMIT 150`,
      params
    );

    const enrichedRows = await enrichComplaintRowsWithMeta(rows);
    return res.status(200).json({
      complaints: enrichedRows.map(formatComplaintRow),
    });
  } catch (error) {
    return next(error);
  }
}

export async function updateAdminComplaintStatus(req, res, next) {
  try {
    const complaintId = Number(req.params.id);
    if (!Number.isInteger(complaintId) || complaintId <= 0) {
      return res.status(400).json({ message: 'Invalid complaint ID.' });
    }

    const status = String(req.body.status || '').trim();
    const note = String(req.body.note || '').trim().slice(0, 1000);
    if (!VALID_TICKET_STATUSES.has(status)) {
      return res.status(400).json({
        message:
          'Status must be Open, Assigned, In Progress, Awaiting Customer Confirmation, Escalated, Resolved, or Closed.',
      });
    }

    const [existingRows] = await pool.query('SELECT * FROM complaints WHERE id = ? LIMIT 1', [
      complaintId,
    ]);
    if (existingRows.length === 0) {
      return res.status(404).json({ message: 'Complaint ticket not found.' });
    }

    const currentStatus = existingRows[0].status || 'Open';
    const allowedNext = ALLOWED_STATUS_TRANSITIONS.get(currentStatus);
    if (allowedNext && !allowedNext.has(status)) {
      return res.status(400).json({
        message: `Invalid status transition from "${currentStatus}" to "${status}".`,
      });
    }

    const nextEscalationStatus = status === 'Escalated' ? 'escalated' : 'none';
    const nextConfirmationStatus =
      status === 'Awaiting Customer Confirmation'
        ? 'pending'
        : status === 'Resolved' || status === 'Closed'
          ? 'confirmed'
          : 'not_requested';
    const nextNeedsConfirmation = status === 'Awaiting Customer Confirmation' ? 1 : 0;

    await pool.query(
      `UPDATE complaints
       SET status = ?,
           escalation_status = ?,
           customer_confirmation_status = ?,
           escalated_reason = CASE WHEN ? = 'Escalated' THEN COALESCE(NULLIF(?, ''), escalated_reason, 'Escalated by Admin Operations') ELSE escalated_reason END,
           escalated_at = CASE WHEN ? = 'Escalated' THEN COALESCE(escalated_at, NOW()) ELSE escalated_at END,
           resolved_at = CASE WHEN ? IN ('Resolved', 'Closed') THEN COALESCE(resolved_at, NOW()) ELSE NULL END,
           needs_customer_confirmation = ?
       WHERE id = ?`,
      [
        status,
        nextEscalationStatus,
        nextConfirmationStatus,
        status,
        note,
        status,
        status,
        nextNeedsConfirmation,
        complaintId,
      ]
    );

    await pool.query(
      `INSERT INTO complaint_messages (complaint_id, sender_type, agent_name, message_text)
       VALUES (?, 'admin', 'Admin Operations', ?)`,
      [
        complaintId,
        note
          ? `Admin updated status to ${status}: ${note}`
          : `Admin updated ticket status to ${status}.`,
      ]
    );

    const [updatedRows] = await pool.query(
      `SELECT c.*, u.full_name AS customer_name, u.email AS customer_email
       FROM complaints c
       LEFT JOIN users u ON u.id = c.user_id
       WHERE c.id = ? LIMIT 1`,
      [complaintId]
    );

    return res.status(200).json({
      message: `Ticket status updated to ${status}.`,
      complaint: formatComplaintRow(updatedRows[0]),
    });
  } catch (error) {
    return next(error);
  }
}

export async function triggerOverdueEscalationScan(_req, res, next) {
  try {
    const scanResult = await aiServiceClient.runEscalationScan();
    return res.status(200).json({
      message:
        scanResult.escalatedCount > 0
          ? `Escalated ${scanResult.escalatedCount} overdue complaint(s).`
          : 'No overdue unresolved complaints required escalation.',
      ...scanResult,
    });
  } catch (error) {
    if (error && error.isAppError) {
      return res.status(error.status || 503).json({ message: error.message });
    }
    return next(error);
  }
}

export async function listKnowledgeDocuments(_req, res, next) {
  try {
    const [rows] = await pool.query(
      'SELECT * FROM knowledge_documents ORDER BY appliance_type ASC, brand ASC, id DESC LIMIT 200'
    );
    return res.status(200).json({
      documents: rows.map((row) => ({
        id: Number(row.id),
        docSlug: row.doc_slug,
        title: row.title,
        applianceType: row.appliance_type,
        brand: row.brand,
        model: row.model,
        category: row.doc_category,
        sourceAttribution: row.source_attribution,
        chunkCount: Number(row.chunk_count || 0),
        createdAt: new Date(row.created_at).toISOString(),
      })),
    });
  } catch (error) {
    return next(error);
  }
}

export async function ingestKnowledgeDocument(req, res, next) {
  try {
    const title = String(req.body.title || '').trim();
    const applianceType = String(req.body.applianceType || 'other_appliance')
      .trim()
      .toLowerCase();
    const brand = String(req.body.brand || 'Generic').trim();
    const model = String(req.body.model || '').trim();
    const category = String(req.body.category || 'troubleshooting').trim().toLowerCase();
    const sourceAttribution = String(
      req.body.sourceAttribution || 'TechCare AI Authorized Support Upload'
    ).trim();
    const content = String(req.body.content || '').trim();

    if (title.length < 3 || content.length < 20) {
      return res.status(400).json({
        message: 'Title (min 3 chars) and document content (min 20 chars) are required.',
      });
    }

    const rawSlug =
      req.body.docSlug ||
      `${applianceType}-${brand}-${title}`
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 100);

    const result = await aiServiceClient.ingestDocuments([
      {
        doc_slug: rawSlug,
        title,
        appliance_type: applianceType,
        brand,
        model,
        category,
        source_attribution: sourceAttribution,
        content,
      },
    ]);

    return res.status(201).json({
      message: `Indexed "${title}" into ChromaDB knowledge base (${result.chunks_indexed} chunk(s)).`,
      result,
    });
  } catch (error) {
    if (error && error.isAppError) {
      return res.status(error.status || 503).json({ message: error.message });
    }
    return next(error);
  }
}
