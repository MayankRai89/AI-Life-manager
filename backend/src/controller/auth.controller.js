import crypto from "crypto";
import mongoose from "mongoose";
import {
  generateToken,
  createRefreshToken,
  rotateRefreshToken,
  revokeRefreshToken,
} from "../services/auth.service.js";
import User from "../model/user.model.js";
import Task from "../model/task.model.js";
import MoodCheckIn from "../model/moodCheckIns.model.js";
import DayPlan from "../model/dayPlan.model.js";
import UserPreferences from "../model/userPreferences.model.js";
import UserGoal from "../model/userGoal.model.js";
import AIConversation from "../model/aiConversation.model.js";
import AIMessage from "../model/aiMessage.model.js";
import UserActivity from "../model/userActivity.model.js";
import Notification from "../model/notification.model.js";
import AIRecommendationFeedback from "../model/aiRecommendationFeedback.model.js";
import RefreshToken from "../model/refreshToken.model.js";
import sendEmail from "../utils/sendEmail.js";

const isSecureCookie = () =>
  process.env.COOKIE_SECURE !== undefined
    ? process.env.COOKIE_SECURE === "true"
    : process.env.NODE_ENV === "production";

const getAccessCookieOptions = () => {
  const secure = isSecureCookie();
  return {
    httpOnly: true,
    secure,
    sameSite: secure ? "none" : "lax",
    maxAge: 24 * 60 * 60 * 1000, // Cookie lifespan aligned conservatively; JWT exp enforces actual expiry
  };
};

const getRefreshCookieOptions = () => {
  const secure = isSecureCookie();
  const days = Number.parseInt(process.env.REFRESH_TOKEN_DAYS || "7", 10) || 7;
  return {
    httpOnly: true,
    secure,
    sameSite: secure ? "none" : "lax",
    path: "/api/auth",
    maxAge: days * 24 * 60 * 60 * 1000,
  };
};

/**
 * Deletes all records belonging to a user across every collection.
 * Uses a MongoDB transaction when supported (Atlas / replica set),
 * falling back cleanly to sequential deletes on standalone/in-memory MongoDB.
 */
async function deleteAllUserData(userId) {
  const deleteOps = async (session = null) => {
    const opts = session ? { session } : {};
    await Promise.all([
      Task.deleteMany({ userId }, opts),
      MoodCheckIn.deleteMany({ userId }, opts),
      DayPlan.deleteMany({ userId }, opts),
      UserPreferences.deleteMany({ userId }, opts),
      UserGoal.deleteMany({ userId }, opts),
      AIMessage.deleteMany({ userId }, opts),
      AIConversation.deleteMany({ userId }, opts),
      UserActivity.deleteMany({ userId }, opts),
      Notification.deleteMany({ userId }, opts),
      AIRecommendationFeedback.deleteMany({ userId }, opts),
      RefreshToken.deleteMany({ userId }, opts),
    ]);
    await User.findByIdAndDelete(userId, opts);
  };

  let session = null;
  try {
    session = await mongoose.startSession();
    await session.withTransaction(async () => {
      await deleteOps(session);
    });
    return { transactional: true };
  } catch (err) {
    // Standalone MongoDB / MongoMemoryServer without replica set wraps code 20 in originalError
    const msg = String(err?.message || "");
    const origCode =
      err?.originalError?.code || err?.errorResponse?.originalError?.code;
    if (
      err?.code === 20 ||
      origCode === 20 ||
      /transaction numbers|does not support transactions|does not support retryable writes/i.test(
        msg,
      )
    ) {
      await deleteOps(null);
      return { transactional: false };
    }
    throw err;
  } finally {
    if (session) {
      await session.endSession();
    }
  }
}

/**
 * @desc    Register a new user
 * @route   POST /api/auth/register
 * @access  Public
 */
export const register = async (req, res) => {
  try {
    const {
      username,
      name,
      email,
      password,
      phoneNumber,
      age,
      gender,
      timezone,
      schedule,
      medicalReport,
      parentalConsent,
    } = req.body;

    if (!username || !name || !email || !password) {
      return res.status(400).json({
        status: "error",
        message:
          "Please provide all required fields: username, name, email, and password.",
      });
    }

    // DPDP Act 2023 §9 safeguard: users under 18 require explicit verifiable parental consent confirmation
    const numericAge =
      age !== undefined && age !== null && age !== "" ? Number(age) : null;
    if (numericAge !== null && numericAge < 18) {
      if (
        !parentalConsent?.confirmed ||
        !String(parentalConsent?.guardianName || "").trim()
      ) {
        return res.status(400).json({
          status: "fail",
          message:
            "Users under 18 require parental or legal guardian consent confirmation and guardian name.",
        });
      }
    }

    const existingUser = await User.findOne({
      $or: [
        { email: email.toLowerCase() },
        { username: username.toLowerCase() },
      ],
    });

    if (existingUser) {
      if (existingUser.email.toLowerCase() === email.toLowerCase()) {
        return res.status(409).json({
          status: "error",
          message: "A user with this email already exists.",
        });
      }
      if (existingUser.username.toLowerCase() === username.toLowerCase()) {
        return res.status(409).json({
          status: "error",
          message: "A user with this username already exists.",
        });
      }
    }

    const userPayload = {
      username: username.trim().toLowerCase(),
      name: name.trim(),
      email: email.trim().toLowerCase(),
      password,
      timezone: timezone || "UTC",
      schedule: schedule || {},
      medicalReport: medicalReport || {},
      onboardingCompleted: false,
      consent: {
        aiPersonalization: false,
        privacyPolicyVersion:
          process.env.PRIVACY_POLICY_VERSION || "2026-12-24",
      },
    };

    if (phoneNumber && phoneNumber.trim()) {
      userPayload.phoneNumber = phoneNumber.trim();
    }
    if (numericAge !== null) {
      userPayload.age = numericAge;
    }
    if (gender) {
      userPayload.gender = gender;
    }
    if (numericAge !== null && numericAge < 18 && parentalConsent?.confirmed) {
      userPayload.parentalConsent = {
        confirmed: true,
        guardianName: String(parentalConsent.guardianName).trim().slice(0, 100),
        confirmedAt: new Date(),
      };
    }

    const newUser = await User.create(userPayload);
    // Ensure default UserPreferences document exists for this user
    await UserPreferences.create({ userId: newUser._id }).catch(() => {});

    const token = generateToken(newUser._id);
    const refresh = await createRefreshToken({
      userId: newUser._id,
      userAgent: req.headers["user-agent"] || "",
    });

    res.cookie("token", token, getAccessCookieOptions());
    res.cookie("refreshToken", refresh.rawToken, getRefreshCookieOptions());

    const userResponse = newUser.toObject();
    delete userResponse.password;

    return res.status(201).json({
      status: "success",
      message: "User registered successfully",
      token,
      data: {
        user: userResponse,
      },
    });
  } catch (error) {
    if (error.name === "ValidationError") {
      const messages = Object.values(error.errors).map((err) => err.message);
      return res.status(400).json({
        status: "error",
        message: messages.join(", "),
      });
    }

    if (error.code === 11000) {
      const duplicateField = Object.keys(error.keyPattern || {})[0] || "field";
      return res.status(409).json({
        status: "error",
        message: `An account with this ${duplicateField} already exists.`,
      });
    }

    console.error("Register Error:", error);
    return res.status(500).json({
      status: "error",
      message: "An error occurred during registration. Please try again later.",
    });
  }
};

/**
 * @desc    Login user with username/email and password
 * @route   POST /api/auth/login
 * @access  Public
 */
export const login = async (req, res) => {
  try {
    const { identifier, username, email, password } = req.body;
    const loginIdentifier = identifier || username || email;

    if (!loginIdentifier || !password) {
      return res.status(400).json({
        status: "error",
        message: "Please provide your username/email and password.",
      });
    }

    const trimmedIdentifier = loginIdentifier.trim().toLowerCase();

    const user = await User.findOne({
      $or: [{ email: trimmedIdentifier }, { username: trimmedIdentifier }],
    }).select("+password");

    if (!user) {
      return res.status(401).json({
        status: "error",
        message: "Invalid credentials.",
      });
    }

    const isPasswordMatch = await user.comparePassword(password);
    if (!isPasswordMatch) {
      return res.status(401).json({
        status: "error",
        message: "Invalid credentials.",
      });
    }

    if (
      user.onboardingCompleted === undefined ||
      user.onboardingCompleted === null
    ) {
      user.onboardingCompleted = true;
      await User.updateOne(
        { _id: user._id },
        { $set: { onboardingCompleted: true } },
      );
    }

    const token = generateToken(user._id);
    const refresh = await createRefreshToken({
      userId: user._id,
      userAgent: req.headers["user-agent"] || "",
    });

    res.cookie("token", token, getAccessCookieOptions());
    res.cookie("refreshToken", refresh.rawToken, getRefreshCookieOptions());

    const userResponse = user.toObject();
    delete userResponse.password;

    return res.status(200).json({
      status: "success",
      message: "Logged in successfully",
      token,
      data: {
        user: userResponse,
      },
    });
  } catch (error) {
    console.error("Login Error:", error);
    return res.status(500).json({
      status: "error",
      message: "An error occurred during login. Please try again later.",
    });
  }
};

/**
 * @desc    Rotate refresh token and issue a fresh access token
 * @route   POST /api/auth/refresh
 * @access  Public (requires valid refreshToken cookie or body)
 */
export const refresh = async (req, res) => {
  try {
    const rawRefreshToken = req.cookies?.refreshToken || req.body?.refreshToken;
    if (!rawRefreshToken) {
      return res.status(401).json({
        status: "fail",
        message: "No refresh token provided.",
      });
    }

    const rotated = await rotateRefreshToken({
      rawToken: rawRefreshToken,
      userAgent: req.headers["user-agent"] || "",
    });

    const user = await User.findById(rotated.userId);
    if (!user) {
      return res.status(401).json({
        status: "fail",
        message: "User belonging to this token no longer exists.",
      });
    }

    res.cookie("token", rotated.accessToken, getAccessCookieOptions());
    res.cookie("refreshToken", rotated.refreshToken, getRefreshCookieOptions());

    return res.status(200).json({
      status: "success",
      token: rotated.accessToken,
      data: { user },
    });
  } catch (error) {
    res.clearCookie("token", getAccessCookieOptions());
    res.clearCookie("refreshToken", getRefreshCookieOptions());
    return res.status(error.statusCode || 401).json({
      status: "fail",
      message: error.message || "Could not refresh session.",
    });
  }
};

/**
 * @desc    Logout user, revoke refresh token, and clear cookies
 * @route   POST /api/auth/logout
 * @access  Public
 */
export const logout = async (req, res) => {
  try {
    const rawRefreshToken = req.cookies?.refreshToken || req.body?.refreshToken;
    if (rawRefreshToken) {
      await revokeRefreshToken(rawRefreshToken).catch(() => {});
    }
    res.clearCookie("token", getAccessCookieOptions());
    res.clearCookie("refreshToken", getRefreshCookieOptions());

    return res.status(200).json({
      status: "success",
      message: "Logged out successfully",
    });
  } catch (error) {
    console.error("Logout Error:", error);
    return res.status(500).json({
      status: "error",
      message: "Error during logout",
    });
  }
};

/**
 * @desc    Get current logged in user profile
 * @route   GET /api/auth/me
 * @access  Private
 */
export const getMe = async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    const userResponse = user ? user.toObject() : null;
    if (userResponse && userResponse.onboardingCompleted === undefined) {
      userResponse.onboardingCompleted = true;
    }
    return res.status(200).json({
      status: "success",
      data: {
        user: userResponse,
      },
    });
  } catch (error) {
    console.error("GetMe Error:", error);
    return res.status(500).json({
      status: "error",
      message: "Error fetching user profile",
    });
  }
};

/**
 * @desc    Update user profile and preferences
 * @route   PUT /api/auth/profile
 * @access  Private
 */
export const updateProfile = async (req, res) => {
  try {
    const allowedUpdates = [
      "name",
      "phoneNumber",
      "age",
      "gender",
      "timezone",
      "schedule",
      "medicalReport",
      "consent",
      "onboardingCompleted",
    ];

    const updates = {};
    for (const key of allowedUpdates) {
      if (req.body[key] !== undefined) {
        if (key === "age") {
          updates[key] =
            req.body[key] === "" || req.body[key] === null
              ? undefined
              : Number(req.body[key]);
        } else if (key === "phoneNumber") {
          updates[key] = req.body[key]?.trim() || undefined;
        } else if (key === "consent") {
          const aiPersonalization = Boolean(
            req.body.consent?.aiPersonalization,
          );
          updates.consent = {
            aiPersonalization,
            consentedAt: aiPersonalization ? new Date() : null,
            withdrawnAt: aiPersonalization ? null : new Date(),
            privacyPolicyVersion:
              process.env.PRIVACY_POLICY_VERSION || "2026-12-24",
          };
          // Keep granular preference in sync
          await UserPreferences.findOneAndUpdate(
            { userId: req.user._id },
            {
              $set: {
                "aiConsent.healthFlagsToAI": aiPersonalization,
                "aiConsent.updatedAt": new Date(),
                ...(aiPersonalization
                  ? { "aiConsent.withdrawnAt": null }
                  : { "aiConsent.withdrawnAt": new Date() }),
              },
            },
            { upsert: true },
          ).catch(() => {});
        } else if (key === "onboardingCompleted") {
          updates.onboardingCompleted = Boolean(req.body.onboardingCompleted);
        } else {
          updates[key] = req.body[key];
        }
      }
    }

    const updatedUser = await User.findByIdAndUpdate(
      req.user._id,
      { $set: updates },
      {
        returnDocument: "after",
        runValidators: true,
      },
    ).select("-password");

    return res.status(200).json({
      status: "success",
      message: "Profile updated successfully",
      data: {
        user: updatedUser,
      },
    });
  } catch (error) {
    if (error.name === "ValidationError") {
      const messages = Object.values(error.errors).map((err) => err.message);
      return res.status(400).json({
        status: "error",
        message: messages.join(", "),
      });
    }

    console.error("Update Profile Error:", error);
    return res.status(500).json({
      status: "error",
      message: "Error updating profile. Please try again.",
    });
  }
};

/**
 * @desc    Request password reset link
 * @route   POST /api/auth/forgot-password
 * @access  Public (Rate limited)
 */
export const forgotPassword = async (req, res) => {
  try {
    const { email } = req.body;
    const genericResponse = {
      status: "success",
      message:
        "If an account with that email exists, a password reset link has been sent.",
    };

    if (!email) {
      return res.status(200).json(genericResponse);
    }

    const user = await User.findOne({ email: email.trim().toLowerCase() });
    if (!user) {
      return res.status(200).json(genericResponse);
    }

    const resetToken = crypto.randomBytes(32).toString("hex");
    user.passwordResetToken = crypto
      .createHash("sha256")
      .update(resetToken)
      .digest("hex");
    user.passwordResetExpires = new Date(Date.now() + 30 * 60 * 1000);
    await user.save({ validateBeforeSave: false });

    const clientUrl = (process.env.CLIENT_URL || "http://localhost:5173")
      .split(",")[0]
      .trim();
    const resetUrl = `${clientUrl}/reset-password/${resetToken}`;

    try {
      await sendEmail({
        to: user.email,
        subject: "AI Life Manager - Password Reset Request",
        text: `Hello ${user.name || "there"},\n\nYou requested a password reset. Please click or open this link in your browser to set a new password:\n\n${resetUrl}\n\nThis link is valid for 30 minutes. If you did not request this, please safely ignore this email.\n\nWarm regards,\nAI Life Manager Team`,
      });
    } catch (mailError) {
      console.error("Failed to send password reset email:", mailError);
      user.passwordResetToken = undefined;
      user.passwordResetExpires = undefined;
      await user.save({ validateBeforeSave: false });
    }

    return res.status(200).json(genericResponse);
  } catch (error) {
    console.error("Forgot Password Error:", error);
    return res.status(200).json({
      status: "success",
      message:
        "If an account with that email exists, a password reset link has been sent.",
    });
  }
};

/**
 * @desc    Reset password using valid token (revokes all refresh tokens)
 * @route   POST /api/auth/reset-password/:token
 * @access  Public (Rate limited)
 */
export const resetPassword = async (req, res) => {
  try {
    const { token } = req.params;
    const { password } = req.body;

    if (!token || !password) {
      return res.status(400).json({
        status: "error",
        message: "Reset token and new password are required.",
      });
    }

    if (password.length < 8) {
      return res.status(400).json({
        status: "error",
        message: "Password must be at least 8 characters long.",
      });
    }

    const hashedToken = crypto.createHash("sha256").update(token).digest("hex");

    const user = await User.findOne({
      passwordResetToken: hashedToken,
      passwordResetExpires: { $gt: Date.now() },
    });

    if (!user) {
      return res.status(400).json({
        status: "error",
        message: "Password reset link is invalid or has expired.",
      });
    }

    user.password = password;
    user.passwordResetToken = undefined;
    user.passwordResetExpires = undefined;
    await user.save();

    // Revoke all active refresh tokens after password reset
    await RefreshToken.updateMany(
      { userId: user._id, revokedAt: null },
      { $set: { revokedAt: new Date() } },
    );

    return res.status(200).json({
      status: "success",
      message:
        "Password reset successfully. You can now log in with your new password.",
    });
  } catch (error) {
    console.error("Reset Password Error:", error);
    return res.status(500).json({
      status: "error",
      message: "Error resetting password. Please try again.",
    });
  }
};

/**
 * @desc    Delete user account and cascade delete ALL personal data
 * @route   DELETE /api/auth/me
 * @access  Private
 */
export const deleteMe = async (req, res) => {
  try {
    const { password } = req.body;

    if (!password) {
      return res.status(400).json({
        status: "error",
        message: "Please enter your password to confirm account deletion.",
      });
    }

    const user = await User.findById(req.user._id).select("+password");
    if (!user) {
      return res.status(404).json({
        status: "error",
        message: "User not found.",
      });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({
        status: "error",
        message: "Incorrect password. Account deletion aborted.",
      });
    }

    const userId = req.user._id;
    await deleteAllUserData(userId);

    res.clearCookie("token", getAccessCookieOptions());
    res.clearCookie("refreshToken", getRefreshCookieOptions());

    return res.status(200).json({
      status: "success",
      message:
        "Your account and all associated data have been permanently deleted.",
    });
  } catch (error) {
    console.error("Delete Account Error:", error);
    return res.status(500).json({
      status: "error",
      message:
        "An error occurred while deleting your account. Please try again.",
    });
  }
};
