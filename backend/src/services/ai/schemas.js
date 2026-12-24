import { z } from "zod";

export const focusTaskSchema = z.object({
  taskId: z.string().optional(),
  title: z.string().min(1).max(200),
  action: z.string().optional().default(""),
  reason: z.string().optional().default(""),
  timeSlot: z.string().optional().default(""),
  estimatedMinutes: z.number().int().min(1).max(480).optional(),
  energyRequired: z.enum(["low", "medium", "high"]).optional(),
});

export const wellnessActivitySchema = z.object({
  title: z.string().min(1).max(120),
  description: z.string().optional().default(""),
  type: z.enum(["rest", "move", "hydrate", "eat", "other"]).optional().default("rest"),
});

export const dayPlanOutputSchema = z.object({
  summary: z.string().min(5).max(1000),
  orderedTaskIds: z.array(z.string()).optional().default([]),
  focusTasks: z.array(z.union([focusTaskSchema, z.string().min(1)])).default([]),
  wellnessActivities: z.array(z.union([wellnessActivitySchema, z.string().min(1)])).default([]),
  notes: z.string().optional().default(""),
});

export const prioritizedTaskItemSchema = z.object({
  taskId: z.string().optional(),
  id: z.string().optional(),
  title: z.string().min(1).max(200),
  priorityScore: z.number().min(0).max(1).optional(),
  score: z.number().min(0).max(100).optional(),
  ranking: z.number().int().min(1).optional(),
  reason: z.string().optional().default(""),
  suggestedTime: z.string().optional(),
  timeSlot: z.string().optional(),
  estimatedDuration: z.number().int().min(1).max(480).optional(),
  energyRequired: z.enum(["low", "medium", "high"]).optional(),
  postpone: z.boolean().optional().default(false),
});

export const taskPrioritizationOutputSchema = z.object({
  summary: z.string().optional().default(""),
  tasks: z.array(prioritizedTaskItemSchema).min(1),
});

export const nudgeOutputSchema = z.object({
  nudge: z.string().min(5).max(400),
  category: z.enum(["eat", "move", "rest", "hydrate", "encouragement"]),
});

export const contextExtractionOutputSchema = z.object({
  derivedContext: z.string().max(200),
});

export function validateWithSchema(schema, data) {
  const result = schema.safeParse(data);
  return {
    success: result.success,
    data: result.success ? result.data : null,
    issues: result.success
      ? []
      : result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
  };
}

export default {
  dayPlanOutputSchema,
  taskPrioritizationOutputSchema,
  nudgeOutputSchema,
  contextExtractionOutputSchema,
  validateWithSchema,
};
