import { aiServiceClient } from '../services/aiServiceClient.js';
import { safeRunOptionalSecondaryVision } from './complaintController.js';

function parseConversationHistory(raw) {
  if (!raw) return [];
  let parsed = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter(
      (item) =>
        item &&
        typeof item === 'object' &&
        typeof item.content === 'string' &&
        item.content.trim().length > 0
    )
    .slice(-10)
    .map((item) => ({
      role: String(item.role || 'user').toLowerCase() === 'assistant' ? 'assistant' : 'user',
      content: String(item.content).trim().slice(0, 2000),
    }));
}

export async function askAssistant(req, res, next) {
  try {
    const question = String(req.body.question || req.body.message || '').trim();
    if (question.length < 2 || question.length > 4000) {
      return res.status(400).json({
        message: 'Please enter a question between 2 and 4000 characters.',
      });
    }

    const applianceType = String(req.body.applianceType || '')
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, '_');
    const brand = String(req.body.brand || '').trim().slice(0, 80);
    const conversationHistory = parseConversationHistory(req.body.conversationHistory);

    const visionContext = await safeRunOptionalSecondaryVision({
      imageFile: req.file || null,
      applianceType: applianceType || 'other_appliance',
      brand,
      model: '',
      description: question,
    });

    const aiReply = await aiServiceClient.askAssistant({
      user_id: Number(req.auth.userId),
      question,
      conversation_history: conversationHistory,
      appliance_type: applianceType,
      brand,
      vision_context: visionContext,
    });

    return res.status(200).json({
      ...aiReply,
      visionContext,
    });
  } catch (error) {
    if (error && error.isAppError) {
      return res.status(error.status || 502).json({ message: error.message });
    }
    return next(error);
  }
}
