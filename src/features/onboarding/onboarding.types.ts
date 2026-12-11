export interface CustomerOnboardingInput {
  fullName: string;
  email: string;
  phone: string;
  neighbourhood: string;
  city: string;
  state: string;
  address: string;
}

export interface OnboardingInitialValues {
  fullName?: string;
  email?: string;
  phone?: string;
  neighbourhood?: string;
  streetAddress?: string;
}

export interface OnboardingService {
  completeSetup(input: CustomerOnboardingInput): Promise<void>;
}
