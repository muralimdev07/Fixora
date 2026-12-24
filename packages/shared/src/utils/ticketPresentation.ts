import type { AgentTraceStep, ComplaintMessageItem } from '../types';

export interface ParsedSolutionSummary {
  explanation: string;
  steps: string[];
}

export interface CompactAgentStep {
  stepNumber: number;
  title: string;
  responsibility: string;
  operation: string;
  evidence: string;
  decision: string;
  explanation: string;
  outputToNextAgent: string;
  result: string;
  statusLabel: string;
  tone: 'success' | 'repeat' | 'escalated';
}

export interface FormattedConversationMessage extends ComplaintMessageItem {
  displayText: string;
  isSolutionReference: boolean;
}

const CUSTOMER_CATEGORY_LABELS: Record<string, string> = {
  noise_or_vibration: 'Unusual Noise or Vibration',
  power_failure: 'Appliance Not Turning On',
  power_or_control_error: 'Appliance Not Turning On',
  water_leakage: 'Water Leakage',
  cooling_or_frost_issue: 'Cooling Problem',
  safety_electrical_hazard: 'Electrical or Safety Concern',
  drainage_issue: 'Drainage Issue',
  water_supply_or_flow: 'Water Supply or Flow Issue',
  heating_issue: 'Heating Problem',
  spin_or_motor_issue: 'Spin or Motor Issue',
  incomplete_information: 'More Details Needed',
  general_troubleshooting: 'General Appliance Check',
};

export function formatCustomerCategoryLabel(category?: string | null): string {
  const key = String(category || 'general_troubleshooting').trim().toLowerCase();
  if (CUSTOMER_CATEGORY_LABELS[key]) {
    return CUSTOMER_CATEGORY_LABELS[key];
  }
  return (
    key
      .replace(/_/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase())
      .trim() || 'General Appliance Check'
  );
}

export function sanitizeCustomerFacingText(text?: string | null): string {
  let out = String(text || '');
  if (!out.trim()) return '';
  out = out.replace(/ChromaDB\s+retrieved/gi, 'AI checked available product documentation');
  out = out.replace(/\bChromaDB\b/gi, 'product knowledge base');
  for (const [rawKey, friendly] of Object.entries(CUSTOMER_CATEGORY_LABELS)) {
    out = out.replace(new RegExp(`\\b${rawKey}\\b`, 'gi'), friendly);
  }
  out = out.replace(/unassigned_\((\d+)_available\)/gi, '$1 specialist(s) available');
  return out.trim();
}

const CANONICAL_AGENT_TITLES: Record<number, string> = {
  1: 'Agent 1 – Customer Understanding',
  2: 'Agent 2 – Previous Complaint Recognition',
  3: 'Agent 3 – Knowledge Retrieval & Solution Generation',
  4: 'Agent 4 – Resolution & Ticket Manager',
  5: 'Agent 5 – Follow-up & Escalation',
};

function normalizeWhitespace(value: string): string {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function firstSentence(value: string, maxLength = 140): string {
  const cleaned = normalizeWhitespace(value);
  if (!cleaned) return '';
  const match = cleaned.match(/^.+?[.!?](?:\s|$)/);
  const sentence = (match ? match[0] : cleaned).trim();
  if (sentence.length <= maxLength) return sentence;
  return `${sentence.slice(0, maxLength - 1).trimEnd()}…`;
}

/**
 * Splits stored aiSolutionSummary text into a short explanation and numbered steps.
 */
export function parseSolutionSummary(summary?: string | null): ParsedSolutionSummary {
  const raw = String(summary || '').replace(/\r\n?/g, '\n').trim();
  if (!raw) {
    return { explanation: '', steps: [] };
  }

  const markerMatch = raw.match(/\n\s*Recommended Steps:\s*\n/i);
  const explanationPart = markerMatch ? raw.slice(0, markerMatch.index).trim() : raw;
  const stepsPart = markerMatch ? raw.slice((markerMatch.index || 0) + markerMatch[0].length).trim() : '';

  const steps: string[] = [];
  if (stepsPart) {
    for (const line of stepsPart.split('\n')) {
      const cleaned = line.replace(/^\s*(?:\d+[.)]|[-•])\s*/, '').trim();
      if (cleaned) {
        steps.push(cleaned);
      }
    }
    return {
      explanation: sanitizeCustomerFacingText(explanationPart),
      steps: steps.map((s) => sanitizeCustomerFacingText(s)),
    };
  }

  // Fallback: detect inline numbered steps if "Recommended Steps:" header is absent.
  const lines = raw.split('\n');
  const proseLines: string[] = [];
  for (const line of lines) {
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const cleaned = line.replace(/^\s*\d+[.)]\s+/, '').trim();
      if (cleaned) steps.push(cleaned);
    } else if (line.trim()) {
      proseLines.push(line.trim());
    }
  }

  return {
    explanation: sanitizeCustomerFacingText(proseLines.join('\n').trim() || explanationPart),
    steps: steps.map((s) => sanitizeCustomerFacingText(s)),
  };
}

/**
 * Normalizes LangGraph 5-agent trace steps into concise, uniform pipeline cards.
 */
export function formatCompactAgentTrace(trace?: AgentTraceStep[] | null): CompactAgentStep[] {
  if (!Array.isArray(trace) || trace.length === 0) {
    return [];
  }

  return trace.map((step, index) => {
    const stepNumber = index + 1;
    const rawTitle = normalizeWhitespace(step.agent || '');
    const numberMatch = rawTitle.match(/agent\s*(\d+)/i);
    const detectedNum = numberMatch ? Number(numberMatch[1]) : stepNumber;
    const title =
      CANONICAL_AGENT_TITLES[detectedNum] ||
      (rawTitle.includes('–') ? rawTitle : rawTitle.replace(/:\s*/, ' – ')) ||
      `Agent ${stepNumber}`;

    const statusRaw = String(step.status || 'completed').toLowerCase();
    const isRepeat = statusRaw.includes('repeat') || statusRaw.includes('after_resolution');
    const isEscalated =
      statusRaw.includes('escalated') ||
      statusRaw.includes('safety') ||
      statusRaw.includes('insufficient');

    const tone: CompactAgentStep['tone'] = isRepeat
      ? 'repeat'
      : isEscalated
        ? 'escalated'
        : 'success';

    const statusLabel = isRepeat
      ? 'COMPLETED • REPEAT'
      : isEscalated
        ? 'COMPLETED • ESCALATED'
        : statusRaw.includes('fallback')
          ? 'COMPLETED • FALLBACK'
          : 'COMPLETED';

    const responsibility = normalizeWhitespace(
      step.responsibility || 'Execute assigned LangGraph workflow stage.'
    );
    const operation = normalizeWhitespace(step.operation || step.summary || '');
    const evidence = normalizeWhitespace(step.evidence || 'Evaluated complaint inputs and state.');
    const decision = normalizeWhitespace(step.decision || step.result || 'Processed');
    const explanation =
      sanitizeCustomerFacingText(firstSentence(step.explanation || step.summary || '')) ||
      'Processed complaint workflow step.';
    const outputToNextAgent = normalizeWhitespace(
      step.output_to_next_agent || `Passed validated output (${decision}) downstream.`
    );
    const result = sanitizeCustomerFacingText(normalizeWhitespace(step.result || step.decision || 'Done'));

    return {
      stepNumber: detectedNum,
      title,
      responsibility,
      operation,
      evidence,
      decision,
      explanation,
      outputToNextAgent,
      result,
      statusLabel,
      tone,
    };
  });
}

/**
 * Avoids repeating the full AI recommended solution inside conversation history when it is
 * already displayed in the main AI Recommended Solution card.
 */
export function formatTicketConversationMessages(
  messages?: ComplaintMessageItem[] | null,
  aiSolutionSummary?: string | null
): FormattedConversationMessage[] {
  if (!Array.isArray(messages) || messages.length === 0) {
    return [];
  }

  const normalizedSolution = normalizeWhitespace(aiSolutionSummary || '');
  let usedSolutionReference = false;

  return messages.map((msg) => {
    const normalizedText = normalizeWhitespace(msg.messageText || '');
    const isAgent34SolutionMsg =
      msg.senderType === 'ai_agent' &&
      /agent\s*3\s*&\s*4|solution\s*&\s*ticket/i.test(msg.agentName || '') &&
      normalizedSolution.length > 0 &&
      (normalizedText === normalizedSolution ||
        normalizedText.startsWith(normalizedSolution.slice(0, 80)));

    if (isAgent34SolutionMsg && !usedSolutionReference) {
      usedSolutionReference = true;
      return {
        ...msg,
        displayText: 'Initial troubleshooting guidance generated (shown in AI Recommended Solution above).',
        isSolutionReference: true,
      };
    }

    return {
      ...msg,
      displayText: msg.messageText,
      isSolutionReference: false,
    };
  });
}
