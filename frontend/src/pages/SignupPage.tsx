import React, { useState } from 'react';
import { AlertCircle, ArrowLeft, Info, Loader2, Mail, UserPlus } from 'lucide-react';
import { PasswordInput } from '../components/PasswordInput';
import { api } from '../services/api';
import type { AuthUser } from '../services/types';
import { validateGmailClient } from '../services/utils';

interface SignupPageProps {
  onSuccess: (user: AuthUser) => void;
  onSwitchToLogin: () => void;
  onBackToLanding: () => void;
}

export const SignupPage: React.FC<SignupPageProps> = ({
  onSuccess,
  onSwitchToLogin,
  onBackToLanding,
}) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailError(null);
    setPasswordError(null);
    setConfirmError(null);
    setServerError(null);

    let hasError = false;
    const emailCheck = validateGmailClient(email);
    if (!emailCheck.valid) {
      setEmailError(emailCheck.error || 'Only valid @gmail.com addresses are allowed.');
      hasError = true;
    }

    if (password.length < 8) {
      setPasswordError('Password must be at least 8 characters long.');
      hasError = true;
    }

    if (confirmPassword !== password) {
      setConfirmError('Passwords do not match.');
      hasError = true;
    }

    if (hasError) return;

    setIsSubmitting(true);
    try {
      const user = await api.signup(emailCheck.normalized, password);
      onSuccess(user);
    } catch (err: any) {
      const msg =
        err?.response?.data?.detail?.message ||
        err?.response?.data?.message ||
        'Unable to create account. Please try again.';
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
          NEW USER REGISTRATION
        </div>
        <h2 className="text-2xl sm:text-3xl font-black uppercase text-theme-text mb-2">
          CREATE ACCOUNT
        </h2>
        <p className="text-xs text-theme-secondary mb-4">
          Register a local account to analyze playlists and download videos.
        </p>

        <div className="mb-5 bg-theme-surface border-2 border-black p-3 text-xs font-bold text-theme-text flex items-center gap-2">
          <Info className="w-4 h-4 text-[#00FF66] flex-shrink-0" />
          <span>Only @gmail.com addresses are allowed. Password must be at least 8 characters.</span>
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div>
            <label
              htmlFor="signup-email"
              className="block font-mono text-xs font-bold text-theme-text uppercase tracking-wider mb-1.5"
            >
              GMAIL ADDRESS
            </label>
            <div className="relative">
              <input
                id="signup-email"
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
                aria-describedby={emailError ? 'signup-email-error' : 'signup-email-hint'}
                className="w-full neo-input text-sm font-mono py-3 pl-4 pr-10"
                autoFocus
              />
              <Mail className="w-4 h-4 text-theme-muted absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
            <p id="signup-email-hint" className="mt-1 text-[11px] text-theme-muted">
              Only @gmail.com addresses are allowed.
            </p>
            {emailError && (
              <p id="signup-email-error" className="mt-1 text-xs font-bold text-[#FF3366]">
                {emailError}
              </p>
            )}
          </div>

          <div>
            <PasswordInput
              id="signup-password"
              name="password"
              label="PASSWORD"
              value={password}
              onChange={(val) => {
                setPassword(val);
                setPasswordError(null);
                setServerError(null);
              }}
              placeholder="Minimum 8 characters"
              autoComplete="new-password"
              disabled={isSubmitting}
              error={passwordError}
              describedById={passwordError ? 'signup-password-error' : undefined}
            />
            {passwordError && (
              <p id="signup-password-error" className="mt-1.5 text-xs font-bold text-[#FF3366]">
                {passwordError}
              </p>
            )}
          </div>

          <div>
            <PasswordInput
              id="signup-confirm-password"
              name="confirm_password"
              label="CONFIRM PASSWORD"
              value={confirmPassword}
              onChange={(val) => {
                setConfirmPassword(val);
                setConfirmError(null);
                setServerError(null);
              }}
              placeholder="Re-enter your password"
              autoComplete="new-password"
              disabled={isSubmitting}
              error={confirmError}
              describedById={confirmError ? 'signup-confirm-error' : undefined}
            />
            {confirmError && (
              <p id="signup-confirm-error" className="mt-1.5 text-xs font-bold text-[#FF3366]">
                {confirmError}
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
                <span>CREATING ACCOUNT...</span>
              </>
            ) : (
              <>
                <UserPlus className="w-4 h-4" />
                <span>CREATE ACCOUNT</span>
              </>
            )}
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-theme-subtle flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-theme-secondary font-bold">ALREADY REGISTERED?</span>
          <button
            type="button"
            onClick={onSwitchToLogin}
            className="font-black uppercase text-theme-text underline decoration-2 decoration-[#00FF66] underline-offset-4 hover:text-[#00FF66] cursor-pointer"
          >
            LOGIN INSTEAD →
          </button>
        </div>
      </div>
    </div>
  );
};
