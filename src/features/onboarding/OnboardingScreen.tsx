import { useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Home,
  MapPin,
  Phone,
  ShieldCheck,
  UserRound,
  Mail,
} from "lucide-react";
import type { CustomerOnboardingInput, OnboardingInitialValues } from "./onboarding.types";
import { composeServiceAddress, getNeighbourhoodDetails, isValidPhone, NEIGHBOURHOODS } from "./onboarding.utils";
import "./onboarding.css";

interface OnboardingScreenProps {
  initialValues?: OnboardingInitialValues;
  onComplete: (input: CustomerOnboardingInput) => void;
  onBack: () => void;
}

type OnboardingStep = 1 | 2 | 3;

export function OnboardingScreen({ initialValues, onComplete, onBack }: OnboardingScreenProps) {
  const [step, setStep] = useState<OnboardingStep>(1);
  const [neighbourhood, setNeighbourhood] = useState(initialValues?.neighbourhood ?? "Yaba");
  const [streetAddress, setStreetAddress] = useState(initialValues?.streetAddress ?? "14 Borno Way, Alagomeji");
  const [landmark, setLandmark] = useState("");
  const [fullName, setFullName] = useState(initialValues?.fullName ?? "Sarah Adeyemi");
  const [email, setEmail] = useState(initialValues?.email ?? "sarah.adeyemi@example.com");
  const [phone, setPhone] = useState(initialValues?.phone ?? "+234 803 555 0192");
  const [error, setError] = useState("");

  const selectedArea = getNeighbourhoodDetails(neighbourhood);
  const updateText = (setter: (value: string) => void) => (event: ChangeEvent<HTMLInputElement>) => {
    setter(event.target.value);
    if (error) setError("");
  };

  const goNext = () => {
    setError("");
    if (step === 1) {
      if (!neighbourhood) {
        setError("Choose the neighbourhood where you need help.");
        return;
      }
      setStep(2);
      return;
    }

    if (step === 2) {
      if (streetAddress.trim().length < 6) {
        setError("Enter a street address with a house number or a clear description.");
        return;
      }
      setStep(3);
    }
  };

  const finishSetup = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");

    if (fullName.trim().length < 2) {
      setError("Enter the name we should use on your demo profile.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError("Enter a valid email address.");
      return;
    }
    if (!isValidPhone(phone)) {
      setError("Enter a phone number with 10 to 15 digits.");
      return;
    }

    onComplete({
      fullName: fullName.trim(),
      email: email.trim(),
      phone: phone.trim(),
      neighbourhood: selectedArea.name,
      city: selectedArea.city,
      state: selectedArea.state,
      address: composeServiceAddress(streetAddress, landmark, selectedArea.name),
    });
  };

  const stepContent = [
    { number: 1, label: "Neighbourhood" },
    { number: 2, label: "Service address" },
    { number: 3, label: "Your details" },
  ];

  return (
    <main className="onboarding-world">
      <div className="onboarding-wrap">
        <header className="onboarding-topbar">
          <div className="onboarding-brand">
            <span className="onboarding-brand-mark"><Home size={20} /></span>
            <span>neighbourhood<span>.</span></span>
          </div>
          <span className="onboarding-preview-label">LOCAL PREVIEW SETUP</span>
        </header>

        <section className="onboarding-card" aria-labelledby="onboarding-title">
          <div className="onboarding-card-top">
            <button className="onboarding-back-link" type="button" onClick={step === 1 ? onBack : () => { setError(""); setStep((current) => (current - 1) as OnboardingStep); }}>
              <ArrowLeft size={16} /> {step === 1 ? "Back to welcome" : "Back"}
            </button>
            <span className="onboarding-step-count">STEP {step} OF 3</span>
          </div>

          <div className="onboarding-progress" aria-label={"Step " + step + " of 3"}>
            {stepContent.map((item) => (
              <div className={step >= item.number ? "onboarding-progress-step complete" : "onboarding-progress-step"} key={item.number}>
                <span>{step > item.number ? <Check size={12} /> : item.number}</span>
                <small>{item.label}</small>
              </div>
            ))}
          </div>

          <div className="onboarding-heading">
            <p className="onboarding-eyebrow">LET'S GET YOUR PREVIEW READY</p>
            <h1 id="onboarding-title">
              {step === 1 && <>Where do you <em>need help?</em></>}
              {step === 2 && <>Where should we <em>send help?</em></>}
              {step === 3 && <>How can we <em>reach you?</em></>}
            </h1>
            <p>
              {step === 1 && "Choose the neighbourhood where you plan to request everyday services."}
              {step === 2 && "Add the address you would normally use for a service request."}
              {step === 3 && "These sample details appear on your local demo profile and request previews."}
            </p>
          </div>

          {step === 1 && (
            <div className="onboarding-area-grid" role="group" aria-label="Choose your neighbourhood">
              {NEIGHBOURHOODS.map((area) => (
                <button
                  className={neighbourhood === area.name ? "onboarding-area-option selected" : "onboarding-area-option"}
                  type="button"
                  key={area.id}
                  aria-pressed={neighbourhood === area.name}
                  onClick={() => { setNeighbourhood(area.name); setError(""); }}
                >
                  <span className="onboarding-area-icon"><MapPin size={17} /></span>
                  <span className="onboarding-area-copy"><strong>{area.name}</strong><small>{area.city}, {area.state}</small></span>
                  <span className="onboarding-area-check">{neighbourhood === area.name && <CheckCircle2 size={18} />}</span>
                </button>
              ))}
            </div>
          )}

          {step === 2 && (
            <div className="onboarding-form">
              <div className="onboarding-selected-area">
                <span><MapPin size={16} /></span>
                <div><small>SELECTED NEIGHBOURHOOD</small><strong>{selectedArea.name}, {selectedArea.state}</strong></div>
                <button type="button" onClick={() => { setError(""); setStep(1); }}>Change</button>
              </div>
              <div className="onboarding-field">
                <label htmlFor="onboarding-street">House number and street</label>
                <div className="onboarding-input-wrap">
                  <Home size={17} />
                  <input id="onboarding-street" value={streetAddress} onChange={updateText(setStreetAddress)} placeholder="e.g. 14 Borno Way, Alagomeji" autoComplete="street-address" required />
                </div>
              </div>
              <div className="onboarding-field">
                <label htmlFor="onboarding-landmark">Nearby landmark <span>OPTIONAL</span></label>
                <div className="onboarding-input-wrap">
                  <MapPin size={17} />
                  <input id="onboarding-landmark" value={landmark} onChange={updateText(setLandmark)} placeholder="e.g. Close to the bus stop" />
                </div>
              </div>
              <div className="onboarding-address-preview">
                <small>ADDRESS PREVIEW</small>
                <p>{composeServiceAddress(streetAddress || "Your street address", landmark, selectedArea.name)}</p>
              </div>
            </div>
          )}

          {step === 3 && (
            <form className="onboarding-form" onSubmit={finishSetup}>
              <div className="onboarding-field">
                <label htmlFor="onboarding-name">Full name</label>
                <div className="onboarding-input-wrap">
                  <UserRound size={17} />
                  <input id="onboarding-name" value={fullName} onChange={updateText(setFullName)} placeholder="Your name" autoComplete="name" minLength={2} required />
                </div>
              </div>
              <div className="onboarding-field">
                <label htmlFor="onboarding-email">Email address</label>
                <div className="onboarding-input-wrap">
                  <Mail size={17} />
                  <input id="onboarding-email" type="email" value={email} onChange={updateText(setEmail)} placeholder="you@example.com" autoComplete="email" required />
                </div>
              </div>
              <div className="onboarding-field">
                <label htmlFor="onboarding-phone">Phone number</label>
                <div className="onboarding-input-wrap">
                  <Phone size={17} />
                  <input id="onboarding-phone" type="tel" value={phone} onChange={updateText(setPhone)} placeholder="+234 800 000 0000" autoComplete="tel" required />
                </div>
              </div>
              <div className="onboarding-summary">
                <span><CheckCircle2 size={17} /></span>
                <div><strong>You're almost ready</strong><small>{selectedArea.name} · {composeServiceAddress(streetAddress, landmark, selectedArea.name)}</small></div>
              </div>
              <button className="onboarding-primary" type="submit">Finish setup <ArrowRight size={17} /></button>
            </form>
          )}

          {error && <p className="onboarding-error" role="alert">{error}</p>}

          {step < 3 && (
            <div className="onboarding-actions">
              <button className="onboarding-primary" type="button" onClick={goNext}>Continue <ArrowRight size={17} /></button>
            </div>
          )}

          <div className="onboarding-privacy-note">
            <ShieldCheck size={15} />
            <p>Use sample details while exploring. This setup stays in this browser; no account is created and no information is sent to a server.</p>
          </div>
        </section>

        <footer className="onboarding-footer">
          <span>NEIGHBOURHOOD HELP</span>
          <span>MADE FOR EVERYDAY LIFE</span>
        </footer>
      </div>
    </main>
  );
}
