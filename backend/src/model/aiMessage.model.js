import mongoose from "mongoose";

const aiMessageSchema = new mongoose.Schema(
  {
    conversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AIConversation",
      required: true,
      index: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    role: {
      type: String,
      enum: ["user", "assistant", "system"],
      required: true,
    },
    content: {
      type: String,
      required: true,
      maxlength: 8000,
    },
    providerUsed: {
      type: String,
      default: null,
    },
    latencyMs: {
      type: Number,
      default: null,
    },
    tokenUsage: {
      inputTokens: { type: Number, default: 0 },
      outputTokens: { type: Number, default: 0 },
      totalTokens: { type: Number, default: 0 },
    },
    estimatedCostUsd: {
      type: Number,
      default: 0,
    },
    flaggedInjection: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

aiMessageSchema.index({ conversationId: 1, createdAt: 1 });
aiMessageSchema.index({ userId: 1, createdAt: -1 });

const AIMessage = mongoose.model("AIMessage", aiMessageSchema);
export default AIMessage;
export { AIMessage, aiMessageSchema };
