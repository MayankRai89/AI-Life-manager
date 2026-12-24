import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Sliders,
  Target,
  Bell,
  ShieldCheck,
  Download,
  Plus,
  Trash2,
  Check,
  AlertCircle,
  Loader2,
} from "lucide-react";
import preferencesApi from "../api/preferencesApi";
import goalsApi from "../api/goalsApi";
import privacyApi from "../api/privacyApi";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";

export function Settings() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const [prefs, setPrefs] = useState({
    workingOrStudyingStatus: "prefer_not_to_say",
    availableDailyMinutes: 360,
    preferredBreakMinutes: 15,
    productivityStyle: "flexible",
    learningStyle: "unspecified",
    communicationStyle: "warm_supportive",
    reminderSettings: {
      enabled: true,
      breakIntervalMinutes: 75,
      hydrationEnabled: true,
      movementEnabled: true,
      restEnabled: true,
      taskStartEnabled: true,
      deadlineEnabled: true,
      sleepRoutineEnabled: true,
      quietHoursStart: "22:30",
      quietHoursEnd: "07:00",
    },
    aiConsent: {
      moodContextToAI: true,
      taskContextToAI: true,
      journalNotesToAI: false,
      healthFlagsToAI: false,
      feedbackForImprovement: true,
    },
  });

  const [goals, setGoals] = useState([]);
  const [newGoalTitle, setNewGoalTitle] = useState("");
  const [newGoalHorizon, setNewGoalHorizon] = useState("short_term");
  const [newGoalCategory, setNewGoalCategory] = useState("work");
  const [grievance, setGrievance] = useState(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [pRes, gRes, privRes] = await Promise.all([
          preferencesApi.get(),
          goalsApi.list(),
          privacyApi.getGrievanceInfo().catch(() => null),
        ]);
        if (!active) return;
        if (pRes?.data?.preferences) {
          setPrefs((prev) => ({
            ...prev,
            ...pRes.data.preferences,
            reminderSettings: {
              ...prev.reminderSettings,
              ...(pRes.data.preferences.reminderSettings || {}),
            },
            aiConsent: {
              ...prev.aiConsent,
              ...(pRes.data.preferences.aiConsent || {}),
            },
          }));
        }
        setGoals(gRes?.data?.goals || []);
        setGrievance(privRes?.data || null);
      } catch (err) {
        if (active) {
          setError(err.response?.data?.message || "Failed to load personalization settings.");
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  const flashSuccess = (text) => {
    setMessage(text);
    setError("");
    setTimeout(() => setMessage(""), 3500);
  };

  const handleSavePrefs = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const res = await preferencesApi.update({
        workingOrStudyingStatus: prefs.workingOrStudyingStatus,
        availableDailyMinutes: Number(prefs.availableDailyMinutes) || 360,
        preferredBreakMinutes: Number(prefs.preferredBreakMinutes) || 15,
        productivityStyle: prefs.productivityStyle,
        learningStyle: prefs.learningStyle,
        communicationStyle: prefs.communicationStyle,
        reminderSettings: {
          ...prefs.reminderSettings,
          breakIntervalMinutes: Number(prefs.reminderSettings.breakIntervalMinutes) || 75,
        },
        aiConsent: prefs.aiConsent,
      });
      if (res?.data?.preferences) {
        setPrefs((prev) => ({ ...prev, ...res.data.preferences }));
      }
      localStorage.setItem(
        "ai_life_nudges_enabled",
        String(prefs.reminderSettings.enabled)
      );
      flashSuccess("Personalization, reminders, and consent settings saved.");
    } catch (err) {
      setError(err.response?.data?.message || "Could not save settings.");
    } finally {
      setSaving(false);
    }
  };

  const handleAddGoal = async (e) => {
    e.preventDefault();
    if (!newGoalTitle.trim()) return;
    try {
      const res = await goalsApi.create({
        title: newGoalTitle.trim(),
        horizon: newGoalHorizon,
        category: newGoalCategory,
      });
      if (res?.data?.goal) {
        setGoals((prev) => [res.data.goal, ...prev]);
        setNewGoalTitle("");
        flashSuccess("Goal added to your AI planning context.");
      }
    } catch (err) {
      setError(err.response?.data?.message || "Could not create goal.");
    }
  };

  const handleGoalProgress = async (goalId, progress) => {
    try {
      const res = await goalsApi.updateProgress(goalId, progress);
      if (res?.data?.goal) {
        setGoals((prev) => prev.map((g) => (g._id === goalId ? res.data.goal : g)));
      }
    } catch (err) {
      setError(err.response?.data?.message || "Could not update goal progress.");
    }
  };

  const handleDeleteGoal = async (goalId) => {
    try {
      await goalsApi.remove(goalId);
      setGoals((prev) => prev.filter((g) => g._id !== goalId));
    } catch (err) {
      setError(err.response?.data?.message || "Could not delete goal.");
    }
  };

  const handleExportData = async () => {
    setExporting(true);
    setError("");
    try {
      const blob = await privacyApi.exportMyData();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `ai-life-manager-data-export-${new Date().toISOString().split("T")[0]}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      flashSuccess("Your personal data archive download has started.");
    } catch (err) {
      setError(err.response?.data?.message || "Could not export data.");
    } finally {
      setExporting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center gap-2 text-sm text-slate-500">
        <Loader2 className="h-5 w-5 animate-spin text-teal-600" />
        <span>Loading personalization settings...</span>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8 space-y-6">
      <div className="border-b border-slate-200/80 pb-5">
        <div className="inline-flex items-center gap-2 rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-700 border border-teal-200/50 mb-1.5">
          <Sliders className="h-3.5 w-3.5" />
          <span>Personalization &amp; Privacy</span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-800">
          AI Preferences, Goals &amp; Consent
        </h1>
        <p className="text-xs sm:text-sm text-slate-500 mt-1">
          Control how your daily plans are paced, what goals guide prioritization, reminder schedules, and exact AI data-sharing consents.
        </p>
      </div>

      {message && (
        <div className="rounded-xl bg-teal-600 text-white px-4 py-3 text-xs font-semibold flex items-center gap-2 shadow-sm">
          <Check className="h-4 w-4 shrink-0" />
          <span>{message}</span>
        </div>
      )}

      {error && (
        <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs text-rose-700 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Goals Manager */}
      <Card className="p-6 space-y-4">
        <h2 className="text-base font-bold text-slate-800 flex items-center gap-2">
          <Target className="h-4 w-4 text-teal-600" />
          Personal Goals (Guides AI Prioritization)
        </h2>

        <form onSubmit={handleAddGoal} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          <input
            type="text"
            value={newGoalTitle}
            onChange={(e) => setNewGoalTitle(e.target.value)}
            placeholder="e.g. Finish backend certification before exams"
            className="sm:col-span-6 h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-800 focus:border-teal-500 focus:outline-none"
          />
          <select
            value={newGoalHorizon}
            onChange={(e) => setNewGoalHorizon(e.target.value)}
            className="sm:col-span-2 h-10 rounded-xl border border-slate-200 bg-white px-2.5 text-xs text-slate-700"
          >
            <option value="short_term">Short-term</option>
            <option value="long_term">Long-term</option>
            <option value="habit">Habit</option>
          </select>
          <select
            value={newGoalCategory}
            onChange={(e) => setNewGoalCategory(e.target.value)}
            className="sm:col-span-2 h-10 rounded-xl border border-slate-200 bg-white px-2.5 text-xs text-slate-700"
          >
            <option value="work">Work</option>
            <option value="study">Study</option>
            <option value="health">Health</option>
            <option value="fitness">Fitness</option>
            <option value="wellness">Wellness</option>
            <option value="personal">Personal</option>
            <option value="finance">Finance</option>
          </select>
          <Button type="submit" size="sm" className="sm:col-span-2 h-10 gap-1">
            <Plus className="h-3.5 w-3.5" />
            Add Goal
          </Button>
        </form>

        {goals.length === 0 ? (
          <p className="text-xs text-slate-400 italic pt-1">
            No goals added yet. Adding 1–3 active goals helps the planner prioritize aligned tasks.
          </p>
        ) : (
          <div className="space-y-2.5 pt-1">
            {goals.map((g) => (
              <div
                key={g._id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/50 p-3"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-slate-800">{g.title}</span>
                    <span className="rounded-md bg-teal-50 border border-teal-200/60 px-1.5 py-0.5 text-[10px] font-semibold text-teal-700 capitalize">
                      {g.horizon.replace("_", " ")}
                    </span>
                    <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 capitalize">
                      {g.category}
                    </span>
                    {g.status === "completed" && (
                      <span className="rounded-md bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                        Completed
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="range"
                      min="0"
                      max="100"
                      step="5"
                      value={g.progress || 0}
                      onChange={(e) => handleGoalProgress(g._id, Number(e.target.value))}
                      className="w-40 accent-teal-600 h-1.5"
                    />
                    <span className="text-[11px] font-semibold text-slate-500">
                      {g.progress || 0}%
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteGoal(g._id)}
                  className="self-end sm:self-center p-1.5 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition cursor-pointer"
                  aria-label="Delete goal"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Preferences Form */}
      <form onSubmit={handleSavePrefs} className="space-y-6">
        <Card className="p-6 space-y-4">
          <h2 className="text-base font-bold text-slate-800 flex items-center gap-2">
            <Sliders className="h-4 w-4 text-teal-600" />
            Capacity &amp; Working Style
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <label className="space-y-1 text-xs font-semibold text-slate-600">
              <span>Status</span>
              <select
                value={prefs.workingOrStudyingStatus}
                onChange={(e) =>
                  setPrefs((p) => ({ ...p, workingOrStudyingStatus: e.target.value }))
                }
                className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-800"
              >
                <option value="prefer_not_to_say">Prefer not to say</option>
                <option value="studying">Studying</option>
                <option value="working">Working</option>
                <option value="both">Working &amp; Studying</option>
                <option value="freelance">Freelance</option>
                <option value="other">Other</option>
              </select>
            </label>

            <label className="space-y-1 text-xs font-semibold text-slate-600">
              <span>Available Daily Focus (mins)</span>
              <input
                type="number"
                min={30}
                max={960}
                value={prefs.availableDailyMinutes}
                onChange={(e) =>
                  setPrefs((p) => ({ ...p, availableDailyMinutes: e.target.value }))
                }
                className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-800"
              />
            </label>

            <label className="space-y-1 text-xs font-semibold text-slate-600">
              <span>Preferred Break (mins)</span>
              <input
                type="number"
                min={5}
                max={90}
                value={prefs.preferredBreakMinutes}
                onChange={(e) =>
                  setPrefs((p) => ({ ...p, preferredBreakMinutes: e.target.value }))
                }
                className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-800"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <label className="space-y-1 text-xs font-semibold text-slate-600">
              <span>Productivity Style</span>
              <select
                value={prefs.productivityStyle}
                onChange={(e) =>
                  setPrefs((p) => ({ ...p, productivityStyle: e.target.value }))
                }
                className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-800"
              >
                <option value="flexible">Flexible</option>
                <option value="deep_blocks">Deep Focus Blocks</option>
                <option value="pomodoro">Pomodoro</option>
                <option value="short_sprints">Short Sprints</option>
                <option value="time_blocking">Time Blocking</option>
              </select>
            </label>

            <label className="space-y-1 text-xs font-semibold text-slate-600">
              <span>Learning Preference</span>
              <select
                value={prefs.learningStyle}
                onChange={(e) =>
                  setPrefs((p) => ({ ...p, learningStyle: e.target.value }))
                }
                className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-800"
              >
                <option value="unspecified">Unspecified</option>
                <option value="visual">Visual</option>
                <option value="reading">Reading / Notes</option>
                <option value="hands_on">Hands-on</option>
                <option value="audio">Audio</option>
                <option value="mixed">Mixed</option>
              </select>
            </label>

            <label className="space-y-1 text-xs font-semibold text-slate-600">
              <span>AI Communication Tone</span>
              <select
                value={prefs.communicationStyle}
                onChange={(e) =>
                  setPrefs((p) => ({ ...p, communicationStyle: e.target.value }))
                }
                className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-800"
              >
                <option value="warm_supportive">Warm &amp; Supportive</option>
                <option value="concise">Concise</option>
                <option value="direct_analytical">Direct &amp; Analytical</option>
                <option value="motivational">Motivational</option>
              </select>
            </label>
          </div>
        </Card>

        {/* Reminders */}
        <Card className="p-6 space-y-4">
          <h2 className="text-base font-bold text-slate-800 flex items-center gap-2">
            <Bell className="h-4 w-4 text-amber-500" />
            Smart Reminders &amp; Quiet Hours
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            {[
              ["enabled", "Enable all reminders"],
              ["hydrationEnabled", "Hydration reminders"],
              ["movementEnabled", "Movement reminders"],
              ["restEnabled", "Rest & stress resets"],
              ["deadlineEnabled", "Deadline reminders"],
              ["sleepRoutineEnabled", "Sleep wind-down reminders"],
            ].map(([key, label]) => (
              <label
                key={key}
                className="flex items-center gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/50 p-3 cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={Boolean(prefs.reminderSettings[key])}
                  onChange={(e) =>
                    setPrefs((p) => ({
                      ...p,
                      reminderSettings: {
                        ...p.reminderSettings,
                        [key]: e.target.checked,
                      },
                    }))
                  }
                  className="h-4 w-4 rounded accent-teal-600"
                />
                <span className="font-medium text-slate-700">{label}</span>
              </label>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
            <label className="space-y-1 text-xs font-semibold text-slate-600">
              <span>Quiet Hours Start</span>
              <input
                type="time"
                value={prefs.reminderSettings.quietHoursStart || "22:30"}
                onChange={(e) =>
                  setPrefs((p) => ({
                    ...p,
                    reminderSettings: {
                      ...p.reminderSettings,
                      quietHoursStart: e.target.value,
                    },
                  }))
                }
                className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs"
              />
            </label>
            <label className="space-y-1 text-xs font-semibold text-slate-600">
              <span>Quiet Hours End</span>
              <input
                type="time"
                value={prefs.reminderSettings.quietHoursEnd || "07:00"}
                onChange={(e) =>
                  setPrefs((p) => ({
                    ...p,
                    reminderSettings: {
                      ...p.reminderSettings,
                      quietHoursEnd: e.target.value,
                    },
                  }))
                }
                className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs"
              />
            </label>
            <label className="space-y-1 text-xs font-semibold text-slate-600">
              <span>Break Interval (mins)</span>
              <input
                type="number"
                min={25}
                max={180}
                value={prefs.reminderSettings.breakIntervalMinutes || 75}
                onChange={(e) =>
                  setPrefs((p) => ({
                    ...p,
                    reminderSettings: {
                      ...p.reminderSettings,
                      breakIntervalMinutes: e.target.value,
                    },
                  }))
                }
                className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs"
              />
            </label>
          </div>
        </Card>

        {/* Granular DPDP AI Consent Controls */}
        <Card className="p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-slate-800 flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-teal-600" />
              Granular AI Data-Sharing Consent
            </h2>
            <Link
              to="/privacy"
              className="text-xs font-semibold text-teal-700 hover:underline"
            >
              Read Privacy Policy
            </Link>
          </div>

          <p className="text-xs text-slate-500">
            Choose exactly what context may be sent to external AI providers (Google Gemini, Mistral AI, Cohere). You can withdraw any consent at any time.
          </p>

          <div className="space-y-2.5 text-xs">
            {[
              ["moodContextToAI", "Share mood, energy, and stress scores with AI planner"],
              ["taskContextToAI", "Share task titles, durations, and priorities with AI planner"],
              ["journalNotesToAI", "Share free-text mood journal notes with AI (off by default)"],
              ["healthFlagsToAI", "Share derived non-identifying wellness flags only (never raw medical records; off by default)"],
              ["feedbackForImprovement", "Allow anonymized thumbs up/down plan feedback for quality telemetry"],
            ].map(([key, label]) => (
              <label
                key={key}
                className="flex items-start gap-2.5 rounded-xl border border-slate-200/80 bg-white p-3 cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={Boolean(prefs.aiConsent[key])}
                  onChange={(e) =>
                    setPrefs((p) => ({
                      ...p,
                      aiConsent: { ...p.aiConsent, [key]: e.target.checked },
                    }))
                  }
                  className="mt-0.5 h-4 w-4 rounded accent-teal-600"
                />
                <span className="font-medium text-slate-700">{label}</span>
              </label>
            ))}
          </div>
        </Card>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={handleExportData}
            isLoading={exporting}
            className="gap-2 text-xs"
          >
            <Download className="h-4 w-4" />
            Export My Data (JSON)
          </Button>
          <Button type="submit" isLoading={saving} className="px-6 text-xs">
            Save All Preferences
          </Button>
        </div>
      </form>

      {/* Grievance Officer Info */}
      {grievance?.grievanceOfficer && (
        <Card className="p-5 bg-slate-50/70 border-slate-200/80 text-xs text-slate-600 space-y-1">
          <p className="font-bold text-slate-800">Grievance Redressal Contact</p>
          <p>
            {grievance.grievanceOfficer.name} —{" "}
            <a
              href={`mailto:${grievance.grievanceOfficer.email}`}
              className="text-teal-700 font-semibold underline"
            >
              {grievance.grievanceOfficer.email}
            </a>{" "}
            (Target SLA: {grievance.grievanceOfficer.responseSlaDays} days)
          </p>
          <p className="text-[11px] text-slate-400">
            Policy version: {grievance.privacyPolicyVersion} · {grievance.legalReviewNotice}
          </p>
        </Card>
      )}
    </div>
  );
}

export default Settings;
