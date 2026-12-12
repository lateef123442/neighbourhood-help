import { useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  HeartHandshake,
  LockKeyhole,
  Mail,
  MapPin,
  Phone,
  ShieldCheck,
  Sparkles,
  UserRound,
} from "lucide-react";
import type { AuthScreenView } from "./auth.types";
import "./auth.css";

interface AuthScreenProps {
  onContinueDemo: () => void;
  onOpenHelper: () => void;
}

export function AuthScreen({ onContinueDemo, onOpenHelper }: AuthScreenProps) {
  const [view, setView] = useState<AuthScreenView>("welcome");
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [notice, setNotice] = useState("");
  const [fields, setFields] = useState({
    fullName: "",
    email: "",
    phone: "",
    password: "",
    confirmPassword: "",
  });

  const updateField = (field: keyof typeof fields) => (event: ChangeEvent<HTMLInputElement>) => {
    setFields((current) => ({ ...current, [field]: event.target.value }));
  };

  const navigate = (nextView: AuthScreenView) => {
    setNotice("");
    setPasswordVisible(false);
    setView(nextView);
  };

  const submitSignIn = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setNotice("Sign-in is ready for the authentication backend. Your details were not sent or stored in this preview.");
  };

  const submitSignUp = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (fields.password !== fields.confirmPassword) {
      setNotice("Those passwords do not match. Check them and try again.");
      return;
    }
    setNotice("The account creation screen is ready. No account has been created because the authentication backend is not connected yet.");
  };

  const submitPasswordReset = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setNotice("Password recovery is ready for the authentication backend. No reset email has been sent in this preview.");
  };

  const goBack = () => {
    navigate(view === "forgot-password" ? "sign-in" : "welcome");
  };

  return (
    <div className="auth-world">
      <aside className="auth-story" aria-label="About Neighbourhood Help">
        <div className="auth-story-inner">
          <div className="auth-brand">
            <span className="auth-brand-mark"><HeartHandshake size={22} strokeWidth={1.8} /></span>
            <span>neighbourhood<span>.</span></span>
          </div>

          <div className="auth-story-copy">
            <div className="auth-kicker"><span /> EVERYDAY HELP, CLOSER TO HOME</div>
            <h1>Good days start with <em>a little help.</em></h1>
            <p>From everyday errands to home care and small fixes, make the things around home feel lighter.</p>

            <div className="auth-scene" aria-hidden="true">
              <div className="auth-scene-orbit auth-scene-orbit-one" />
              <div className="auth-scene-orbit auth-scene-orbit-two" />
              <div className="auth-scene-sun" />
              <div className="auth-scene-card">
                <span className="auth-scene-icon"><HeartHandshake size={25} /></span>
                <span className="auth-scene-card-copy">
                  <strong>Help, thoughtfully matched</strong>
                  <small>One request. The right available help.</small>
                </span>
                <span className="auth-scene-check"><CheckCircle2 size={18} /></span>
              </div>
              <div className="auth-scene-note">
                <span><MapPin size={13} /></span>
                <span><strong>Close to home</strong><small>Built around your neighbourhood</small></span>
              </div>
              <Sparkles className="auth-scene-spark" size={19} />
            </div>
          </div>

          <div className="auth-story-bottom">
            <span><ShieldCheck size={15} /> Designed around trust and clarity</span>
            <span>NEIGHBOURHOOD HELP</span>
          </div>
        </div>
      </aside>

      <main className="auth-main">
        <div className="auth-main-top">
          <div className="auth-brand auth-mobile-brand">
            <span className="auth-brand-mark"><HeartHandshake size={19} strokeWidth={1.8} /></span>
            <span>neighbourhood<span>.</span></span>
          </div>
          <span className="auth-preview-pill">LOCAL PREVIEW</span>
        </div>

        <div className="auth-content" key={view}>
          {view !== "welcome" && (
            <button className="auth-back" type="button" onClick={goBack}>
              <ArrowLeft size={16} /> {view === "forgot-password" ? "Back to sign in" : "Back"}
            </button>
          )}

          {view === "welcome" && (
            <section className="auth-welcome" aria-labelledby="auth-welcome-title">
              <p className="auth-eyebrow">A MORE HELPFUL EVERYDAY</p>
              <h2 id="auth-welcome-title">Your neighbourhood, <span>looked after.</span></h2>
              <p className="auth-description">One simple place to request reliable help with the everyday things that need doing.</p>

              <div className="auth-benefits">
                <div><span><CheckCircle2 size={16} /></span><p><strong>One simple request</strong><small>Tell us what you need, without searching through providers.</small></p></div>
                <div><span><CheckCircle2 size={16} /></span><p><strong>Thoughtful matching</strong><small>We'll look for an approved helper who serves your area.</small></p></div>
                <div><span><CheckCircle2 size={16} /></span><p><strong>Clear updates</strong><small>Follow your request from assignment through completion.</small></p></div>
              </div>

              <div className="auth-welcome-actions">
                <button className="auth-primary" type="button" onClick={() => navigate("sign-up")}>
                  Create an account <ArrowRight size={17} />
                </button>
                <button className="auth-secondary" type="button" onClick={() => navigate("sign-in")}>
                  I already have an account
                </button>
              </div>
            </section>
          )}

          {view === "sign-in" && (
            <section aria-labelledby="auth-signin-title">
              <p className="auth-eyebrow">WELCOME BACK</p>
              <h2 className="auth-title" id="auth-signin-title">Good to see you again.</h2>
              <p className="auth-description">Sign in to pick up where you left off.</p>

              <form className="auth-form" onSubmit={submitSignIn}>
                <div className="auth-field">
                  <label htmlFor="auth-signin-email">Email address</label>
                  <div className="auth-input-wrap">
                    <Mail size={17} />
                    <input id="auth-signin-email" type="email" value={fields.email} onChange={updateField("email")} placeholder="you@example.com" autoComplete="email" required />
                  </div>
                </div>
                <div className="auth-field">
                  <div className="auth-label-row"><label htmlFor="auth-signin-password">Password</label><button type="button" className="auth-inline-link" onClick={() => navigate("forgot-password")}>Forgot password?</button></div>
                  <div className="auth-input-wrap">
                    <LockKeyhole size={17} />
                    <input id="auth-signin-password" type={passwordVisible ? "text" : "password"} value={fields.password} onChange={updateField("password")} placeholder="Enter your password" autoComplete="current-password" required />
                    <button className="auth-password-toggle" type="button" onClick={() => setPasswordVisible((visible) => !visible)} aria-label={passwordVisible ? "Hide password" : "Show password"}>{passwordVisible ? <EyeOff size={17} /> : <Eye size={17} />}</button>
                  </div>
                </div>
                <label className="auth-checkbox"><input type="checkbox" /> <span>Keep me signed in on this device</span></label>
                <button className="auth-primary" type="submit">Sign in <ArrowRight size={17} /></button>
              </form>

              {notice && <p className="auth-notice" role="status">{notice}</p>}
              <p className="auth-switch-copy">New to Neighbourhood Help? <button type="button" className="auth-inline-link" onClick={() => navigate("sign-up")}>Create an account</button></p>
            </section>
          )}

          {view === "sign-up" && (
            <section aria-labelledby="auth-signup-title">
              <p className="auth-eyebrow">GET STARTED</p>
              <h2 className="auth-title" id="auth-signup-title">Create your account.</h2>
              <p className="auth-description">A few details to get your neighbourhood journey started.</p>

              <form className="auth-form" onSubmit={submitSignUp}>
                <div className="auth-field">
                  <label htmlFor="auth-full-name">Full name</label>
                  <div className="auth-input-wrap">
                    <UserRound size={17} />
                    <input id="auth-full-name" type="text" value={fields.fullName} onChange={updateField("fullName")} placeholder="Your full name" autoComplete="name" minLength={2} required />
                  </div>
                </div>
                <div className="auth-field">
                  <label htmlFor="auth-signup-email">Email address</label>
                  <div className="auth-input-wrap">
                    <Mail size={17} />
                    <input id="auth-signup-email" type="email" value={fields.email} onChange={updateField("email")} placeholder="you@example.com" autoComplete="email" required />
                  </div>
                </div>
                <div className="auth-field">
                  <label htmlFor="auth-phone">Phone number <span className="auth-optional">Optional</span></label>
                  <div className="auth-input-wrap">
                    <Phone size={17} />
                    <input id="auth-phone" type="tel" value={fields.phone} onChange={updateField("phone")} placeholder="+234 800 000 0000" autoComplete="tel" />
                  </div>
                </div>
                <div className="auth-field">
                  <label htmlFor="auth-signup-password">Create password</label>
                  <div className="auth-input-wrap">
                    <LockKeyhole size={17} />
                    <input id="auth-signup-password" type={passwordVisible ? "text" : "password"} value={fields.password} onChange={updateField("password")} placeholder="At least 8 characters" autoComplete="new-password" minLength={8} required />
                    <button className="auth-password-toggle" type="button" onClick={() => setPasswordVisible((visible) => !visible)} aria-label={passwordVisible ? "Hide password" : "Show password"}>{passwordVisible ? <EyeOff size={17} /> : <Eye size={17} />}</button>
                  </div>
                  <small className="auth-field-hint">Use at least 8 characters.</small>
                </div>
                <div className="auth-field">
                  <label htmlFor="auth-confirm-password">Confirm password</label>
                  <div className="auth-input-wrap">
                    <LockKeyhole size={17} />
                    <input id="auth-confirm-password" type={passwordVisible ? "text" : "password"} value={fields.confirmPassword} onChange={updateField("confirmPassword")} placeholder="Enter the password again" autoComplete="new-password" minLength={8} required />
                  </div>
                </div>
                <button className="auth-primary" type="submit">Create account <ArrowRight size={17} /></button>
              </form>

              {notice && <p className="auth-notice" role="status">{notice}</p>}
              <p className="auth-switch-copy">Already have an account? <button type="button" className="auth-inline-link" onClick={() => navigate("sign-in")}>Sign in</button></p>
            </section>
          )}

          {view === "forgot-password" && (
            <section aria-labelledby="auth-reset-title">
              <span className="auth-reset-icon"><Mail size={21} /></span>
              <p className="auth-eyebrow">ACCOUNT RECOVERY</p>
              <h2 className="auth-title" id="auth-reset-title">Forgot your password?</h2>
              <p className="auth-description">Enter the email address connected to your account. When the backend is connected, we'll send a secure reset link.</p>

              <form className="auth-form" onSubmit={submitPasswordReset}>
                <div className="auth-field">
                  <label htmlFor="auth-reset-email">Email address</label>
                  <div className="auth-input-wrap">
                    <Mail size={17} />
                    <input id="auth-reset-email" type="email" value={fields.email} onChange={updateField("email")} placeholder="you@example.com" autoComplete="email" required />
                  </div>
                </div>
                <button className="auth-primary" type="submit">Send reset link <ArrowRight size={17} /></button>
              </form>

              {notice && <p className="auth-notice" role="status">{notice}</p>}
            </section>
          )}
        </div>

        <footer className="auth-demo-footer">
          <div>
            <span>JUST LOOKING AROUND?</span>
            <p>Explore the app with sample neighbourhood data. No account needed.</p>
          </div>
          <button type="button" onClick={onContinueDemo}>Continue with demo <ArrowRight size={16} /></button>
          <button className="auth-helper-entry" type="button" onClick={onOpenHelper}>I provide local services <ArrowRight size={15} /></button>
          <small>Local preview only. Account access, verification and password recovery are not connected yet.</small>
        </footer>
      </main>
    </div>
  );
}
