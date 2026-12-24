import { body, param, validationResult } from "express-validator";

const VALID_MOODS = [
  "happy",
  "excited",
  "grateful",
  "calm",
  "neutral",
  "tired",
  "anxious",
  "stressed",
  "sad",
  "angry",
  "overwhelmed",
  "motivated",
  "content",
];

const VALID_CAPACITY_LEVELS = ["high", "normal", "light"];
const VALID_TASK_STATUSES = [
  "pending",
  "in_progress",
  "completed",
  "archived",
  "cancelled",
];

export const handleValidationErrors = (req, res, next) => {
  const errors = validationResult(req);

  if (!errors.isEmpty()) {
    const formattedErrors = errors.array().map((err) => ({
      field: err.path || err.param,
      message: err.msg,
      value: err.value,
    }));

    return res.status(400).json({
      status: "fail",
      message: "Validation failed",
      errors: formattedErrors,
    });
  }

  next();
};

export const validate = (validations) => {
  return async (req, res, next) => {
    for (const validation of validations) {
      await validation.run(req);
    }
    return handleValidationErrors(req, res, next);
  };
};

export const registerValidationRules = [
  body("username")
    .trim()
    .notEmpty()
    .withMessage("Username is required")
    .isLength({ min: 3, max: 30 })
    .withMessage("Username must be between 3 and 30 characters")
    .matches(/^[a-zA-Z0-9_.-]+$/)
    .withMessage(
      "Username can only contain alphanumeric characters, dots, underscores, and dashes"
    ),

  body("name")
    .trim()
    .notEmpty()
    .withMessage("Name is required")
    .isLength({ min: 2, max: 50 })
    .withMessage("Name must be between 2 and 50 characters"),

  body("email")
    .trim()
    .notEmpty()
    .withMessage("Email is required")
    .isEmail()
    .withMessage("Please provide a valid email address")
    .normalizeEmail({ gmail_remove_dots: false }),

  body("password")
    .notEmpty()
    .withMessage("Password is required")
    .isLength({ min: 8 })
    .withMessage("Password must be at least 8 characters long"),

  body("phoneNumber")
    .optional({ values: "falsy" })
    .trim()
    .matches(/^[+]?[(]?[0-9]{1,4}[)]?[-\s./0-9]*$/)
    .withMessage("Please provide a valid phone number"),

  body("age")
    .optional({ values: "falsy" })
    .isInt({ min: 1, max: 120 })
    .withMessage("Age must be a number between 1 and 120"),

  body("gender")
    .optional({ values: "falsy" })
    .isIn(["male", "female", "other", "prefer_not_to_say"])
    .withMessage("Gender must be 'male', 'female', 'other', or 'prefer_not_to_say'"),

  body("timezone")
    .optional({ values: "falsy" })
    .isString()
    .trim()
    .withMessage("Timezone must be a valid string"),

  body("schedule.wakeTime")
    .optional()
    .isString()
    .withMessage("Wake time must be a valid time string (e.g. 07:00)"),

  body("schedule.sleepTime")
    .optional()
    .isString()
    .withMessage("Sleep time must be a valid time string (e.g. 23:00)"),

  body("schedule.workingHours.start")
    .optional()
    .isString()
    .withMessage("Working hours start must be a valid time string"),

  body("schedule.workingHours.end")
    .optional()
    .isString()
    .withMessage("Working hours end must be a valid time string"),

  body("medicalReport")
    .optional()
    .isObject()
    .withMessage("Medical report must be an object"),
];

export const loginValidationRules = [
  body("identifier")
    .optional()
    .trim()
    .notEmpty()
    .withMessage("Identifier cannot be empty"),

  body("email")
    .optional()
    .trim()
    .isEmail()
    .withMessage("Please provide a valid email address"),

  body("username")
    .optional()
    .trim()
    .notEmpty()
    .withMessage("Username cannot be empty"),

  body().custom((value, { req }) => {
    if (!req.body.identifier && !req.body.email && !req.body.username) {
      throw new Error("Please provide your username or email");
    }
    return true;
  }),

  body("password")
    .notEmpty()
    .withMessage("Password is required"),
];

export const createTaskValidationRules = [
  body("title")
    .trim()
    .notEmpty()
    .withMessage("Task title is required")
    .isLength({ max: 200 })
    .withMessage("Task title cannot exceed 200 characters"),

  body("category")
    .optional()
    .isIn(["work", "personal", "health", "fitness", "study", "errand", "finance", "other"])
    .withMessage("Invalid task category"),

  body("priority")
    .optional()
    .isIn(["low", "medium", "high", "urgent"])
    .withMessage("Invalid priority level"),

  body("status")
    .optional()
    .isIn(["pending", "in_progress", "completed", "archived", "cancelled"])
    .withMessage("Invalid task status"),

  body("dueDate")
    .optional({ values: "falsy" })
    .isISO8601()
    .withMessage("Due date must be a valid ISO8601 date"),

  body("estimatedDuration")
    .optional()
    .isInt({ min: 1 })
    .withMessage("Estimated duration must be at least 1 minute"),

  body("importance")
    .optional()
    .isInt({ min: 1, max: 5 })
    .withMessage("Importance must be between 1 and 5"),

  body("energyRequired")
    .optional()
    .isIn(["low", "medium", "high"])
    .withMessage("Energy required must be 'low', 'medium', or 'high'"),

  body("dependencies")
    .optional()
    .isArray()
    .withMessage("Dependencies must be an array of task IDs"),
];

export const updateTaskValidationRules = [
  body("title")
    .optional()
    .trim()
    .notEmpty()
    .withMessage("Task title cannot be empty")
    .isLength({ max: 200 })
    .withMessage("Task title cannot exceed 200 characters"),

  body("category")
    .optional()
    .isIn(["work", "personal", "health", "fitness", "study", "errand", "finance", "other"])
    .withMessage("Invalid task category"),

  body("priority")
    .optional()
    .isIn(["low", "medium", "high", "urgent"])
    .withMessage("Invalid priority level"),

  body("status")
    .optional()
    .isIn(["pending", "in_progress", "completed", "archived", "cancelled"])
    .withMessage("Invalid task status"),

  body("dueDate")
    .optional({ values: "falsy" })
    .isISO8601()
    .withMessage("Due date must be a valid ISO8601 date"),

  body("estimatedDuration")
    .optional()
    .isInt({ min: 1 })
    .withMessage("Estimated duration must be at least 1 minute"),

  body("importance")
    .optional()
    .isInt({ min: 1, max: 5 })
    .withMessage("Importance must be between 1 and 5"),

  body("energyRequired")
    .optional()
    .isIn(["low", "medium", "high"])
    .withMessage("Energy required must be 'low', 'medium', or 'high'"),

  body("dependencies")
    .optional()
    .isArray()
    .withMessage("Dependencies must be an array of task IDs"),
];

export const mongoIdParamRule = [
  param("id").isMongoId().withMessage("Invalid resource ID"),
];

export const updateTaskStatusValidationRules = [
  param("id").isMongoId().withMessage("Invalid task ID"),
  body("status")
    .trim()
    .notEmpty()
    .withMessage("Status is required")
    .isIn(VALID_TASK_STATUSES)
    .withMessage("Invalid task status"),
];

export const createMoodValidationRules = [
  body("mood")
    .trim()
    .notEmpty()
    .withMessage("Mood is required")
    .toLowerCase()
    .isIn(VALID_MOODS)
    .withMessage("Invalid mood value"),
  body("moodScore")
    .notEmpty()
    .withMessage("Mood score is required")
    .isInt({ min: 1, max: 10 })
    .withMessage("Mood score must be between 1 and 10"),
  body("energyLevel")
    .optional()
    .isInt({ min: 1, max: 10 })
    .withMessage("Energy level must be between 1 and 10"),
  body("stressLevel")
    .optional()
    .isInt({ min: 1, max: 10 })
    .withMessage("Stress level must be between 1 and 10"),
  body("capacityLevel")
    .optional()
    .isIn(VALID_CAPACITY_LEVELS)
    .withMessage("Capacity level must be 'high', 'normal', or 'light'"),
  body("note")
    .optional()
    .isString()
    .isLength({ max: 1000 })
    .withMessage("Note cannot exceed 1000 characters"),
];

export const updateMoodValidationRules = [
  param("id").isMongoId().withMessage("Invalid mood check-in ID"),
  body("mood")
    .optional()
    .trim()
    .toLowerCase()
    .isIn(VALID_MOODS)
    .withMessage("Invalid mood value"),
  body("moodScore")
    .optional()
    .isInt({ min: 1, max: 10 })
    .withMessage("Mood score must be between 1 and 10"),
  body("energyLevel")
    .optional()
    .isInt({ min: 1, max: 10 })
    .withMessage("Energy level must be between 1 and 10"),
  body("stressLevel")
    .optional()
    .isInt({ min: 1, max: 10 })
    .withMessage("Stress level must be between 1 and 10"),
  body("capacityLevel")
    .optional()
    .isIn(VALID_CAPACITY_LEVELS)
    .withMessage("Capacity level must be 'high', 'normal', or 'light'"),
  body("note")
    .optional()
    .isString()
    .isLength({ max: 1000 })
    .withMessage("Note cannot exceed 1000 characters"),
];

export const forgotPasswordValidationRules = [
  body("email")
    .trim()
    .notEmpty()
    .withMessage("Email is required")
    .isEmail()
    .withMessage("Please provide a valid email address")
    .normalizeEmail({ gmail_remove_dots: false }),
];

export const resetPasswordValidationRules = [
  body("password")
    .notEmpty()
    .withMessage("Password is required")
    .isLength({ min: 8 })
    .withMessage("Password must be at least 8 characters long"),
];

export const deleteAccountValidationRules = [
  body("password")
    .notEmpty()
    .withMessage("Password is required to confirm account deletion"),
];

export default {
  handleValidationErrors,
  validate,
  mongoIdParamRule,
  registerValidationRules,
  loginValidationRules,
  createTaskValidationRules,
  updateTaskValidationRules,
  updateTaskStatusValidationRules,
  createMoodValidationRules,
  updateMoodValidationRules,
  forgotPasswordValidationRules,
  resetPasswordValidationRules,
  deleteAccountValidationRules,
};
