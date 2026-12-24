import React, { useState, useEffect } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { logoutUser } from "../redux/slices/authSlice";
import { resetTasksState } from "../redux/slices/taskSlice";
import { resetMoodState } from "../redux/slices/moodSlice";
import { resetAIState } from "../redux/slices/aiSlice";
import notificationsApi from "../api/notificationsApi";
import {
  Compass,
  CheckSquare,
  User,
  LogOut,
  Sparkles,
  Shield,
  TrendingUp,
  Sliders,
  Bell,
  X,
} from "lucide-react";

export function Navbar() {
  const location = useLocation();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const { user, isAuthenticated } = useSelector((state) => state.auth);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    if (!isAuthenticated) return;
    let active = true;
    notificationsApi
      .list({ limit: 8 })
      .then((res) => {
        if (!active) return;
        setNotifications(res?.data?.notifications || []);
        setUnreadCount(res?.data?.unreadCount || 0);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isAuthenticated]);

  const handleToggleNotifs = async () => {
    const next = !notifOpen;
    setNotifOpen(next);
    if (next && isAuthenticated) {
      try {
        const res = await notificationsApi.evaluate();
        setNotifications(res?.data?.notifications || []);
        setUnreadCount(res?.data?.unreadCount || 0);
      } catch {
        // ignore
      }
    }
  };

  const handleDismissNotif = async (id) => {
    try {
      await notificationsApi.dismiss(id);
      setNotifications((prev) => prev.filter((n) => n._id !== id));
      setUnreadCount((c) => Math.max(0, c - 1));
    } catch {
      // ignore
    }
  };

  const handleLogout = async () => {
    await dispatch(logoutUser());
    dispatch(resetTasksState());
    dispatch(resetMoodState());
    dispatch(resetAIState());
    navigate("/login");
  };

  const navLinks = isAuthenticated
    ? [
        { to: "/dashboard", label: "Dashboard", icon: Compass },
        { to: "/tasks", label: "Tasks", icon: CheckSquare },
        { to: "/insights", label: "Insights", icon: TrendingUp },
        { to: "/settings", label: "Settings", icon: Sliders },
        { to: "/profile", label: "Profile", icon: User },
        ...(user?.role === "admin"
          ? [{ to: "/admin", label: "Admin", icon: Shield }]
          : []),
      ]
    : [];

  return (
    <header className="sticky top-0 z-40 w-full border-b border-slate-200/80 bg-white/80 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        {/* Brand / Logo */}
        <Link to="/" className="flex items-center gap-2.5 group">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-tr from-teal-600 to-cyan-500 text-white shadow-sm transition-transform duration-200 group-hover:scale-105">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <span className="font-extrabold text-base tracking-tight text-slate-800">
              AI Life Manager
            </span>
            <span className="hidden sm:block text-[10px] text-teal-600 font-medium tracking-wide">
              Mood-Aware Productivity
            </span>
          </div>
        </Link>

        {/* Navigation links */}
        <nav className="flex items-center gap-1 sm:gap-2">
          {navLinks.map((link) => {
            const Icon = link.icon;
            const isActive = location.pathname === link.to;
            return (
              <Link
                key={link.to}
                to={link.to}
                className={`flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-all duration-150 ${
                  isActive
                    ? "bg-teal-50 text-teal-800 border border-teal-200/70"
                    : "text-slate-600 hover:bg-slate-100/80 hover:text-slate-900"
                }`}
              >
                <Icon className={`h-4 w-4 ${isActive ? "text-teal-600" : "text-slate-400"}`} />
                <span className="hidden sm:inline">{link.label}</span>
              </Link>
            );
          })}
        </nav>

        {/* User state / Auth actions */}
        <div className="flex items-center gap-2 sm:gap-3">
          {isAuthenticated && user ? (
            <div className="relative flex items-center gap-2">
              <button
                type="button"
                onClick={handleToggleNotifs}
                className="relative rounded-xl p-2 text-slate-500 hover:bg-slate-100 hover:text-teal-700 transition cursor-pointer"
                aria-label="Notifications"
                title="Smart reminders"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-teal-600 px-1 text-[9px] font-bold text-white">
                    {unreadCount > 9 ? "9+" : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 top-12 z-50 w-72 sm:w-80 rounded-2xl border border-slate-200 bg-white shadow-xl p-3 space-y-2">
                  <div className="flex items-center justify-between px-1 pb-1 border-b border-slate-100">
                    <span className="text-xs font-bold text-slate-800">Reminders</span>
                    <button
                      type="button"
                      onClick={() => setNotifOpen(false)}
                      className="text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  {notifications.length === 0 ? (
                    <p className="py-5 text-center text-xs text-slate-400">
                      All caught up — no active reminders.
                    </p>
                  ) : (
                    <div className="max-h-64 overflow-y-auto space-y-1.5">
                      {notifications.map((n) => (
                        <div
                          key={n._id}
                          className="flex items-start justify-between gap-2 rounded-xl bg-slate-50 p-2.5 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="font-semibold text-slate-800">{n.title}</p>
                            <p className="text-[11px] text-slate-500 mt-0.5">{n.message}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDismissNotif(n._id)}
                            className="text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                            title="Dismiss"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <Link
                to="/profile"
                className="flex items-center gap-2 rounded-xl bg-slate-50 border border-slate-200/60 py-1 px-2.5 hover:bg-slate-100 transition"
              >
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-teal-100 text-teal-800 font-bold text-xs uppercase">
                  {user.name ? user.name.charAt(0) : "U"}
                </div>
                <span className="hidden md:inline text-xs font-semibold text-slate-700">
                  {user.name || "Account"}
                </span>
              </Link>

              <button
                onClick={handleLogout}
                className="rounded-xl p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition cursor-pointer"
                title="Log out"
                aria-label="Log out"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Link
                to="/login"
                className="rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 transition"
              >
                Log In
              </Link>
              <Link
                to="/register"
                className="rounded-xl bg-teal-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-teal-700 transition"
              >
                Sign Up
              </Link>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

export default Navbar;
