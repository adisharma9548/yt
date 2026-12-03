import React, { useState } from 'react';
import { AlertCircle, ArrowLeft, Loader2, LogIn, Mail } from 'lucide-react';
import { PasswordInput } from '../components/PasswordInput';
import { api } from '../services/api';
import type { AuthUser } from '../services/types';
import { validateGmailClient } from '../services/utils';

interface LoginPageProps {
  onSuccess: (user: AuthUser) => void;
  onSwitchToSignup: () => void;
  onBackToLanding: () => void;
  notice?: string | null;
}

export const LoginPage: React.FC<LoginPageProps> = ({
  onSuccess,
  onSwitchToSignup,
  onBackToLanding,
  notice,
}) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailError(null);
    setPasswordError(null);
    setServerError(null);

    const emailCheck = validateGmailClient(email);
    let hasError = false;
    if (!emailCheck.valid) {
      setEmailError(emailCheck.error || 'Only valid @gmail.com addresses are allowed.');
      hasError = true;
    }

    if (!password) {
      setPasswordError('Please enter your password.');
      hasError = true;
    }

    if (hasError) return;

    setIsSubmitting(true);
    try {
      const user = await api.login(emailCheck.normalized, password);
      onSuccess(user);
    } catch (err: any) {
      const msg =
        err?.response?.data?.detail?.message ||
        err?.response?.data?.message ||
        'Unable to log in. Please try again.';
      setServerError(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="max-w-lg mx-auto py-12 px-4 font-mono">
      <button
        type="button"
        onClick={onBackToLanding}
        className="neo-btn neo-btn-dark text-xs px-3 py-1.5 mb-6"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        <span>BACK TO HOME</span>
      </button>

      <div className="bg-theme-card border-4 border-black shadow-brutal-lg p-6 sm:p-8 transition-colors duration-200">
        <div className="inline-block bg-[#00FF66] text-black font-black text-xs px-2.5 py-1 border-2 border-black shadow-brutal-sm mb-4 uppercase">
          ACCOUNT ACCESS
        </div>
        <h2 className="text-2xl sm:text-3xl font-black uppercase text-theme-text mb-2">
          LOGIN TO RIPPER
        </h2>
        <p className="text-xs text-theme-secondary mb-6">
          Sign in with your @gmail.com account to access the YouTube downloader wizard.
        </p>

        {notice && (
          <div
            role="status"
            className="mb-5 bg-[#FFE600] text-black border-2 border-black p-3 text-xs font-bold flex items-center gap-2"
          >
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div>
            <label
              htmlFor="login-email"
              className="block font-mono text-xs font-bold text-theme-text uppercase tracking-wider mb-1.5"
            >
              GMAIL ADDRESS
            </label>
            <div className="relative">
              <input
                id="login-email"
                name="email"
                type="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setEmailError(null);
                  setServerError(null);
                }}
                placeholder="you@gmail.com"
                autoComplete="email"
                disabled={isSubmitting}
                aria-invalid={Boolean(emailError)}
                aria-describedby={emailError ? 'login-email-error' : undefined}
                className="w-full neo-input text-sm font-mono py-3 pl-4 pr-10"
                autoFocus
              />
              <Mail className="w-4 h-4 text-theme-muted absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
            {emailError && (
              <p id="login-email-error" className="mt-1.5 text-xs font-bold text-[#FF3366]">
                {emailError}
              </p>
            )}
          </div>

          <div>
            <PasswordInput
              id="login-password"
              name="password"
              label="PASSWORD"
              value={password}
              onChange={(val) => {
                setPassword(val);
                setPasswordError(null);
                setServerError(null);
              }}
              placeholder="Enter your password"
              autoComplete="current-password"
              disabled={isSubmitting}
              error={passwordError}
              describedById={passwordError ? 'login-password-error' : undefined}
            />
            {passwordError && (
              <p id="login-password-error" className="mt-1.5 text-xs font-bold text-[#FF3366]">
                {passwordError}
              </p>
            )}
          </div>

          {serverError && (
            <div
              role="alert"
              className="bg-[#FF3366] text-white border-2 border-black p-3 text-xs font-bold flex items-center gap-2"
            >
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <span>{serverError}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full neo-btn neo-btn-green text-sm py-3.5 disabled:opacity-60"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>LOGGING IN...</span>
              </>
            ) : (
              <>
                <LogIn className="w-4 h-4" />
                <span>LOGIN</span>
              </>
            )}
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-theme-subtle flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-theme-secondary font-bold">NEW HERE?</span>
          <button
            type="button"
            onClick={onSwitchToSignup}
            className="font-black uppercase text-theme-text underline decoration-2 decoration-[#00FF66] underline-offset-4 hover:text-[#00FF66] cursor-pointer"
          >
            CREATE AN ACCOUNT →
          </button>
        </div>
      </div>
    </div>
  );
};
