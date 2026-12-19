import React, { useState } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { loginUser, clearAuthError } from "../redux/slices/authSlice";
import { Button } from "../components/ui/Button";
import { Input } from "../components/ui/Input";
import { Card } from "../components/ui/Card";
import { Sparkles, AlertCircle } from "lucide-react";

export function Login() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const { loading, error } = useSelector((state) => state.auth);

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!identifier.trim() || !password) return;

    const result = await dispatch(
      loginUser({ identifier: identifier.trim(), password })
    );
    if (!result.error) {
      const user = result.payload?.user;
      if (user?.onboardingCompleted === false) {
        navigate("/onboarding", { replace: true });
      } else {
        const redirectTo = location.state?.from || "/dashboard";
        navigate(redirectTo, { replace: true });
      }
    }
  };

  return (
    <div className="flex min-h-[calc(100vh-4rem)] items-center justify-center px-4 py-12">
      <div className="w-full max-w-md space-y-6">
        {/* Brand Header */}
        <div className="text-center space-y-2">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-tr from-teal-600 to-cyan-500 text-white shadow-md shadow-teal-500/20">
            <Sparkles className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-extrabold text-slate-800">
            Welcome Back
          </h1>
          <p className="text-xs text-slate-500">
            Log in to access your mood-calibrated day plans and tasks
          </p>
        </div>

        {/* Card Form */}
        <Card className="p-6 sm:p-8 space-y-5 border-slate-200 shadow-md">
          {error && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-600 flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <Input
              label="Email or Username"
              type="text"
              placeholder="you@example.com or username"
              autoComplete="username"
              value={identifier}
              onChange={(e) => {
                dispatch(clearAuthError());
                setIdentifier(e.target.value);
              }}
              required
            />

            <Input
              label="Password"
              type="password"
              placeholder="••••••••"
              autoComplete="current-password"
              value={password}
              onChange={(e) => {
                dispatch(clearAuthError());
                setPassword(e.target.value);
              }}
              required
            />

            <div className="flex justify-end">
              <Link
                to="/forgot-password"
                className="text-xs font-medium text-teal-600 hover:text-teal-700 hover:underline"
              >
                Forgot password?
              </Link>
            </div>

            <Button
              type="submit"
              isLoading={loading}
              className="w-full rounded-xl py-2.5 bg-teal-600 hover:bg-teal-700 text-white font-semibold"
            >
              Sign In
            </Button>
          </form>
        </Card>

        {/* Register Prompt */}
        <p className="text-center text-xs text-slate-500">
          Don't have an account yet?{" "}
          <Link
            to="/register"
            className="font-bold text-teal-600 hover:text-teal-700 transition"
          >
            Create an account
          </Link>
        </p>
      </div>
    </div>
  );
}

export default Login;
