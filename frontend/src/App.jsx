import React, { useEffect, useState } from "react";
import { Routes, Route, useLocation, Link, Navigate } from "react-router-dom";
import Navbar from "./components/Navbar";
import LandingPage from "./pages/LandingPage";
import Home from "./pages/Home";
import Tasks from "./pages/Tasks";
import Profile from "./pages/Profile";
import Settings from "./pages/Settings";
import Login from "./pages/Login";
import Register from "./pages/Register";
import Onboarding from "./pages/Onboarding";
import Insights from "./pages/Insights";
import ForgotPassword from "./pages/ForgotPassword";
import ResetPassword from "./pages/ResetPassword";
import Privacy from "./pages/Privacy";
import AdminFeedback from "./pages/AdminFeedback";
import ColdStartBanner from "./components/ColdStartBanner";
import useNudges from "./hooks/useNudges";
import { MessageSquareHeart, X, Send, Sparkles, Loader2, Compass, Plus, Trash2, History } from "lucide-react";
import { useDispatch, useSelector } from "react-redux";
import {
  sendAIChatMessage,
  resetAIState,
  fetchConversations,
  loadConversation,
  deleteConversation,
  startNewConversation,
} from "./redux/slices/aiSlice";
import { fetchCurrentUser, logout } from "./redux/slices/authSlice";
import { resetTasksState } from "./redux/slices/taskSlice";
import { resetMoodState } from "./redux/slices/moodSlice";

function ProtectedRoute({ children }) {
  const { isAuthenticated, initializing } = useSelector((state) => state.auth);
  const location = useLocation();

  if (initializing) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <div className="flex items-center gap-2.5 text-sm font-medium text-slate-500">
          <Loader2 className="h-5 w-5 animate-spin text-teal-600" />
          <span>Restoring your session...</span>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }

  return children;
}

function NotFound() {
  return (
    <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center px-4 text-center space-y-4">
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-teal-50 text-teal-600 border border-teal-100">
        <Compass className="h-7 w-7" />
      </div>
      <h1 className="text-2xl font-extrabold text-slate-800">Page not found</h1>
      <p className="text-xs sm:text-sm text-slate-500">
        The page you are looking for doesn't exist or may have moved.
      </p>
      <Link
        to="/"
        className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-5 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-teal-700 transition"
      >
        Back to Home
      </Link>
    </div>
  );
}

const AUTH_PATHS = new Set([
  "/login",
  "/register",
  "/forgot-password",
]);

export function App() {
  const dispatch = useDispatch();
  const location = useLocation();
  const { isAuthenticated, token } = useSelector((state) => state.auth);
  const { chatMessages, loadingChat, conversations, activeConversationId } = useSelector((state) => state.ai);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [chatInput, setChatInput] = useState("");

  // Verify existing session token on app startup
  useEffect(() => {
    if (token) {
      dispatch(fetchCurrentUser());
    }
  }, [dispatch, token]);

  // Clear Redux state automatically when API returns 401
  useEffect(() => {
    const handleAuthExpired = () => {
      dispatch(logout());
      dispatch(resetTasksState());
      dispatch(resetMoodState());
      dispatch(resetAIState());
    };
    window.addEventListener("app-auth-expired", handleAuthExpired);
    return () => window.removeEventListener("app-auth-expired", handleAuthExpired);
  }, [dispatch]);

  // Activate 75-minute in-app wellness nudge cycle only when authenticated
  useNudges();

  const handleSendChat = async (e) => {
    e.preventDefault();
    if (!chatInput.trim() || loadingChat) return;
    const text = chatInput.trim();
    setChatInput("");
    await dispatch(sendAIChatMessage(text));
    dispatch(fetchConversations());
  };

  const handleOpenChat = () => {
    setIsChatOpen(true);
    dispatch(fetchConversations());
  };

  const isLanding = location.pathname === "/";
  const isAuthPage =
    AUTH_PATHS.has(location.pathname) ||
    location.pathname.startsWith("/reset-password/");
  const showCompanion = isAuthenticated && !isLanding && !isAuthPage;

  return (
    <div className="flex min-h-screen w-full max-w-full overflow-x-hidden flex-col bg-slate-50 text-slate-800 antialiased selection:bg-teal-100 selection:text-teal-900">
      {/* Global Cold-Start Alert for >4s requests */}
      <ColdStartBanner />

      {/* Show in-app Navbar on non-landing pages */}
      {!isLanding && <Navbar />}

      <main className="flex-1 pb-24 lg:pb-20 w-full max-w-full">
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route
            path="/dashboard"
            element={
              <ProtectedRoute>
                <Home />
              </ProtectedRoute>
            }
          />
          <Route
            path="/tasks"
            element={
              <ProtectedRoute>
                <Tasks />
              </ProtectedRoute>
            }
          />
          <Route
            path="/insights"
            element={
              <ProtectedRoute>
                <Insights />
              </ProtectedRoute>
            }
          />
          <Route
            path="/profile"
            element={
              <ProtectedRoute>
                <Profile />
              </ProtectedRoute>
            }
          />
          <Route
            path="/settings"
            element={
              <ProtectedRoute>
                <Settings />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin"
            element={
              <ProtectedRoute>
                <AdminFeedback />
              </ProtectedRoute>
            }
          />
          <Route
            path="/onboarding"
            element={
              <ProtectedRoute>
                <Onboarding />
              </ProtectedRoute>
            }
          />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password/:token" element={<ResetPassword />} />
          <Route path="/privacy" element={<Privacy />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>

      {/* Floating AI Companion Drawer (authenticated app views only) */}
      {showCompanion && (
        <div className="fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-40">
          {!isChatOpen ? (
            <button
              onClick={handleOpenChat}
              className="flex items-center gap-2 rounded-full bg-gradient-to-r from-teal-600 to-cyan-600 px-4 py-3 text-xs font-bold text-white shadow-lg shadow-teal-600/25 transition-all duration-200 hover:scale-105 hover:shadow-xl cursor-pointer"
              aria-label="Open AI Companion"
            >
              <Sparkles className="h-4 w-4 animate-spin-slow" />
              <span>AI Companion</span>
            </button>
          ) : (
            <div className="relative flex h-[480px] max-h-[80vh] w-[calc(100vw-2rem)] max-w-[360px] sm:max-w-[380px] flex-col rounded-3xl border border-slate-200/90 bg-white/95 shadow-2xl backdrop-blur-md animate-in slide-in-from-bottom-4 duration-300">
              {/* Companion Header */}
              <div className="flex items-center justify-between border-b border-slate-100 p-4">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-teal-100 text-teal-700">
                    <MessageSquareHeart className="h-4 w-4" />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-slate-800">Mindful AI Companion</h4>
                    <span className="flex items-center gap-1 text-[10px] text-teal-600">
                      <span className="h-1.5 w-1.5 rounded-full bg-teal-500"></span>
                      Calm & Listening
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => {
                      dispatch(startNewConversation());
                      setShowHistory(false);
                    }}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-teal-50 hover:text-teal-700 transition cursor-pointer"
                    title="New conversation"
                    aria-label="New conversation"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                  <button
                    onClick={() => {
                      setShowHistory((v) => !v);
                      dispatch(fetchConversations());
                    }}
                    className={`rounded-lg p-1.5 transition cursor-pointer ${
                      showHistory
                        ? "bg-teal-50 text-teal-700"
                        : "text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                    }`}
                    title="Conversation history"
                    aria-label="Conversation history"
                  >
                    <History className="h-4 w-4" />
                  </button>
                  <button
                    onClick={() => setIsChatOpen(false)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition cursor-pointer"
                    title="Minimize chat"
                    aria-label="Minimize AI Companion"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Persistent Conversation History Panel */}
              {showHistory ? (
                <div className="flex-1 overflow-y-auto p-3 space-y-2">
                  <p className="px-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Your Past Conversations
                  </p>
                  {conversations.length === 0 ? (
                    <p className="px-2 py-6 text-center text-xs text-slate-400">
                      No saved conversations yet. Send a message to start one.
                    </p>
                  ) : (
                    conversations.map((c) => (
                      <div
                        key={c._id}
                        className={`flex items-center justify-between gap-2 rounded-xl border p-2.5 text-xs transition ${
                          activeConversationId === c._id
                            ? "border-teal-300 bg-teal-50/70"
                            : "border-slate-200/70 bg-white hover:bg-slate-50"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            dispatch(loadConversation(c._id));
                            setShowHistory(false);
                          }}
                          className="flex-1 min-w-0 text-left cursor-pointer"
                        >
                          <p className="font-semibold text-slate-800 truncate">{c.title}</p>
                          <p className="text-[10px] text-slate-400">
                            {c.messageCount || 0} messages
                          </p>
                        </button>
                        <button
                          type="button"
                          onClick={() => dispatch(deleteConversation(c._id))}
                          className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                          title="Delete conversation"
                          aria-label="Delete conversation"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              ) : (
              /* Messages Thread */
              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {chatMessages.map((msg, i) => (
                  <div
                    key={i}
                    className={`flex ${msg.sender === "user" ? "justify-end" : "justify-start"}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-2xl p-3 text-xs leading-relaxed ${
                        msg.sender === "user"
                          ? "bg-teal-600 text-white rounded-br-xs"
                          : msg.isError
                          ? "bg-rose-50 text-rose-700 rounded-bl-xs border border-rose-200"
                          : "bg-slate-100 text-slate-800 rounded-bl-xs border border-slate-200/60"
                      }`}
                    >
                      {msg.text}
                    </div>
                  </div>
                ))}
                {loadingChat && (
                  <div className="flex justify-start">
                    <div className="rounded-2xl bg-slate-100 p-3 text-xs text-slate-500 italic">
                      AI is thinking with care...
                    </div>
                  </div>
                )}
              </div>
              )}

              {/* Input Bar */}
              <form onSubmit={handleSendChat} className="border-t border-slate-100 p-3 flex gap-2">
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Ask about managing your energy..."
                  className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 focus:border-teal-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!chatInput.trim() || loadingChat}
                  className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-600 text-white hover:bg-teal-700 disabled:opacity-40 transition cursor-pointer"
                >
                  <Send className="h-3.5 w-3.5" />
                </button>
              </form>
            </div>
          )}
        </div>
      )}

      {/* In-app footer */}
      {!isLanding && (
        <footer className="border-t border-slate-200/80 bg-white py-6 text-center text-xs text-slate-400">
          <div className="flex flex-col sm:flex-row items-center justify-center gap-2 sm:gap-4 px-4">
            <p>AI Life Manager — Productivity attuned to your mental wellbeing.</p>
            <span className="hidden sm:inline text-slate-300">•</span>
            <Link
              to="/privacy"
              className="text-teal-600 hover:text-teal-800 font-medium underline underline-offset-2"
            >
              Privacy Policy
            </Link>
          </div>
        </footer>
      )}
    </div>
  );
}

export default App;
