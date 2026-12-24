import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import validator from "validator";

const userSchema = new mongoose.Schema(
  {
    username: {
      type: String,
      required: [true, "Username is required"],
      unique: true,
      trim: true,
      lowercase: true,
      minlength: [3, "Username must be at least 3 characters long"],
      maxlength: [30, "Username cannot exceed 30 characters"],
      match: [
        /^[a-zA-Z0-9_.-]+$/,
        "Username can only contain alphanumeric characters, dots, underscores, and dashes",
      ],
      index: true,
    },
    name: {
      type: String,
      required: [true, "Name is required"],
      trim: true,
      minlength: [2, "Name must be at least 2 characters long"],
      maxlength: [50, "Name cannot exceed 50 characters"],
    },
    email: {
      type: String,
      required: [true, "Email is required"],
      unique: true,
      lowercase: true,
      trim: true,
      validate: [validator.isEmail, "Please provide a valid email address"],
      index: true,
    },
    password: {
      type: String,
      required: [true, "Password is required"],
      minlength: [8, "Password must be at least 8 characters long"],
      select: false,
    },
    phoneNumber: {
      type: String,
      trim: true,
      match: [
        /^[+]?[(]?[0-9]{1,4}[)]?[-\s./0-9]*$/,
        "Please provide a valid phone number",
      ],
    },
    age: {
      type: Number,
      min: [1, "Age must be at least 1"],
      max: [120, "Age cannot exceed 120"],
    },
    gender: {
      type: String,
      enum: {
        values: ["male", "female", "other", "prefer_not_to_say"],
        message: "{VALUE} is not a valid gender option",
      },
      lowercase: true,
      default: "prefer_not_to_say",
    },
    timezone: {
      type: String,
      default: "UTC",
      trim: true,
    },
    role: {
      type: String,
      enum: ["user", "admin"],
      default: "user",
      select: true,
    },

    schedule: {
      wakeTime: {
        type: String,
        default: "07:00",
      },
      sleepTime: {
        type: String,
        default: "23:00",
      },
      workingHours: {
        start: {
          type: String,
          default: "09:00",
        },
        end: {
          type: String,
          default: "18:00",
        },
      },
    },

    medicalReport: {
      conditions: [{ type: String, trim: true }],
      allergies: [{ type: String, trim: true }],
      medications: [{ type: String, trim: true }],
      notes: { type: String, trim: true },
      documents: [
        {
          title: String,
          fileUrl: String,
          uploadedAt: { type: Date, default: Date.now },
        },
      ],
    },

    consent: {
      aiPersonalization: {
        type: Boolean,
        default: false,
      },
      consentedAt: {
        type: Date,
      },
      withdrawnAt: {
        type: Date,
        default: null,
      },
      privacyPolicyVersion: {
        type: String,
        default: "2026-12-24",
      },
    },

    // DPDP Act 2023 §9 safeguard for users under 18
    parentalConsent: {
      confirmed: {
        type: Boolean,
        default: false,
      },
      guardianName: {
        type: String,
        trim: true,
        maxlength: 100,
        default: "",
      },
      confirmedAt: {
        type: Date,
        default: null,
      },
    },

    onboardingCompleted: {
      type: Boolean,
      default: false,
    },

    passwordResetToken: {
      type: String,
      select: false,
    },
    passwordResetExpires: {
      type: Date,
      select: false,
    },
  },
  {
    timestamps: true,
  },
);

userSchema.pre("save", async function () {
  if (!this.isModified("password")) return;
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
});

userSchema.methods.comparePassword = async function (candidatePassword) {
  return await bcrypt.compare(candidatePassword, this.password);
};

const User = mongoose.model("User", userSchema);

export default User;
export { User, userSchema };
