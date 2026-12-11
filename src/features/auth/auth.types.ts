export type AuthScreenView = "welcome" | "sign-in" | "sign-up" | "forgot-password";

export type AccountRole = "customer" | "helper" | "admin";

export interface AuthUser {
  id: string;
  displayName: string;
  email: string;
  phone?: string;
  role: AccountRole;
}

export interface AuthSession {
  accessToken: string;
  refreshToken: string;
  expiresAt: string;
  user: AuthUser;
}

export interface SignInInput {
  email: string;
  password: string;
}

export interface SignUpInput {
  fullName: string;
  email: string;
  phone?: string;
  password: string;
}

export interface AuthService {
  signIn(input: SignInInput): Promise<AuthSession>;
  signUp(input: SignUpInput): Promise<AuthSession>;
  requestPasswordReset(email: string): Promise<void>;
  signOut(): Promise<void>;
}
