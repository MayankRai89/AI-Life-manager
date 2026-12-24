import AIConversation from "../model/aiConversation.model.js";
import AIMessage from "../model/aiMessage.model.js";
import { AppError } from "../middleware/errorHandler.middleware.js";

/**
 * Ensures a conversation belongs strictly to the authenticated user.
 */
export async function getConversationForUser(userId, conversationId) {
  const conv = await AIConversation.findOne({ _id: conversationId, userId });
  if (!conv) {
    throw new AppError("Conversation not found", 404);
  }
  return conv;
}

export async function listConversations(userId, { page = 1, limit = 20 } = {}) {
  const p = Math.max(parseInt(page, 10) || 1, 1);
  const l = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 50);
  const skip = (p - 1) * l;

  const [items, total] = await Promise.all([
    AIConversation.find({ userId, isArchived: false })
      .sort({ lastMessageAt: -1 })
      .skip(skip)
      .limit(l)
      .lean(),
    AIConversation.countDocuments({ userId, isArchived: false }),
  ]);

  return {
    conversations: items,
    pagination: {
      page: p,
      limit: l,
      total,
      totalPages: Math.ceil(total / l) || 1,
    },
  };
}

export async function createConversation(userId, title = "New Conversation") {
  return await AIConversation.create({
    userId,
    title: String(title || "New Conversation").trim().slice(0, 120),
    lastMessageAt: new Date(),
  });
}

export async function getConversationMessages(userId, conversationId, { limit = 40 } = {}) {
  const conv = await getConversationForUser(userId, conversationId);
  const l = Math.min(Math.max(parseInt(limit, 10) || 40, 1), 100);
  const messages = await AIMessage.find({ conversationId: conv._id, userId })
    .sort({ createdAt: -1 })
    .limit(l)
    .lean();
  return { conversation: conv, messages: messages.reverse() };
}

export async function deleteConversation(userId, conversationId) {
  const conv = await getConversationForUser(userId, conversationId);
  await Promise.all([
    AIMessage.deleteMany({ conversationId: conv._id, userId }),
    AIConversation.deleteOne({ _id: conv._id, userId }),
  ]);
  return true;
}

/**
 * Retrieves ONLY relevant conversation context instead of the full history:
 * - Last 4 messages (immediate continuity)
 * - Up to 2 older keyword-overlapping messages for topical recall
 */
export async function retrieveRelevantContextMessages(userId, conversationId, currentQuery) {
  const recent = await AIMessage.find({ conversationId, userId })
    .sort({ createdAt: -1 })
    .limit(6)
    .lean();

  const recentIds = new Set(recent.map((m) => String(m._id)));
  const keywords = String(currentQuery || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .split(/\s+/)
    .filter((w) => w.length >= 4)
    .slice(0, 6);

  let matchedOlder = [];
  if (keywords.length > 0) {
    const olderPool = await AIMessage.find({
      conversationId,
      userId,
      _id: { $nin: Array.from(recentIds) },
    })
      .sort({ createdAt: -1 })
      .limit(30)
      .lean();

    matchedOlder = olderPool
      .map((m) => {
        const lower = String(m.content || "").toLowerCase();
        const hits = keywords.filter((k) => lower.includes(k)).length;
        return { msg: m, hits };
      })
      .filter((x) => x.hits > 0)
      .sort((a, b) => b.hits - a.hits)
      .slice(0, 2)
      .map((x) => x.msg);
  }

  return [...matchedOlder.reverse(), ...recent.reverse()];
}

export async function appendChatTurn({
  userId,
  conversationId,
  userMessage,
  assistantReply,
  providerUsed,
  latencyMs,
  tokenUsage,
  estimatedCostUsd,
  flaggedInjection = false,
}) {
  const conv = await getConversationForUser(userId, conversationId);

  const [userMsgDoc, assistantMsgDoc] = await AIMessage.insertMany([
    {
      conversationId: conv._id,
      userId,
      role: "user",
      content: String(userMessage).slice(0, 8000),
      flaggedInjection,
    },
    {
      conversationId: conv._id,
      userId,
      role: "assistant",
      content: String(assistantReply).slice(0, 8000),
      providerUsed: providerUsed || null,
      latencyMs: latencyMs || null,
      tokenUsage: tokenUsage || { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      estimatedCostUsd: estimatedCostUsd || 0,
    },
  ]);

  const titleUpdate =
    conv.messageCount === 0 && conv.title === "New Conversation"
      ? String(userMessage).trim().slice(0, 60)
      : conv.title;

  conv.title = titleUpdate;
  conv.messageCount += 2;
  conv.lastMessageAt = new Date();
  await conv.save();

  return { conversation: conv, userMessage: userMsgDoc, assistantMessage: assistantMsgDoc };
}

export default {
  getConversationForUser,
  listConversations,
  createConversation,
  getConversationMessages,
  deleteConversation,
  retrieveRelevantContextMessages,
  appendChatTurn,
};
