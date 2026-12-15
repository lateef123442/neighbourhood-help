import React from "react";
import { Image } from "react-native";
import { CaptureType, JobType, UseSmileIDBuilder } from "@smileid/usesmileid";
import { faceAnalyzer } from "./providers";

export interface HelperNinVerificationSession {
  attemptId: string;
  token: string;
  partnerId: string;
  callbackUrl: string;
  useSandbox: boolean;
}

interface Props {
  session: HelperNinVerificationSession;
  applicationId: string;
  ninNumber: string;
  fullName: string;
  email: string;
  onSubmitted: (jobId: string, smileUserId: string) => void;
  onFailure: (message: string) => void;
  onCancelled: () => void;
  onCaptured: () => void;
}

export function SmileNinVerification({ session, applicationId, ninNumber, fullName, email, onSubmitted, onFailure, onCancelled, onCaptured }: Props) {
  return <UseSmileIDBuilder key={session.attemptId} builder={(builder) => {
    const nameParts = fullName.trim().split(/\s+/).filter(Boolean);
    const givenNames = nameParts.length > 1 ? nameParts.slice(0, -1).join(" ") : (nameParts[0] ?? fullName.trim());
    const lastName = nameParts.length > 1 ? nameParts[nameParts.length - 1] : (nameParts[0] ?? fullName.trim());
    builder.biometricKYCParams = { country: "NG", idType: "NIN_V2", idNumber: ninNumber, useEnrolledImage: false };
    builder.userDetails = { givenNames, lastName, email: email.trim().toLowerCase() };
    builder.network((network) => network.config((config) => {
      config.jobType = JobType.biometricKyc;
      config.token = session.token;
      config.partnerConfig((partner) => {
        partner.partnerId = session.partnerId;
        partner.callbackUrl = session.callbackUrl;
        partner.useSandbox = session.useSandbox;
        partner.partnerParams = { helper_application_id: applicationId, verification_attempt_id: session.attemptId };
      });
    }));
    builder.ml((ml) => ml.analyzers((analyzers) => analyzers.forCaptureType(CaptureType.selfie, (face) => face.add(faceAnalyzer))));
    builder.config((config) => {
      config.allowOfflineMode = false;
      config.skipApiSubmission = false;
      config.allowScreenCapture = false;
    });
    builder.theme((theme) => {
      theme.primaryColor = theme.color("#0B5B45", "#0B5B45");
      theme.primaryForeground = theme.color("#FFFFFF", "#FFFFFF");
      theme.buttonShape = 16;
      theme.cardShape = 18;
    });
    builder.screens((screens) => {
      screens.consent((consent) => {
        consent.partnerName = "Neighbourhood Help";
        consent.partnerIcon = <Image source={require("../../assets/icon.png")} style={{ width: 32, height: 32, borderRadius: 9 }} />;
        consent.partnerPrivacyPolicyUrl = "https://raw.githubusercontent.com/lateef123442/neighbourhood-help/redesign/match-pdf/PRIVACY.md";
      });
      screens.instructions();
      screens.capture((capture) => {
        capture.captureType = CaptureType.selfie;
        capture.selfie((selfie) => { selfie.enableEnhancedLiveness = true; });
      });
      screens.preview((preview) => { preview.allowRetake = true; });
      screens.processing();
    });
    builder.onResult = (result) => {
      if (result.status === "success") onSubmitted(result.value.jobId, result.value.userId);
      else if (result.status === "failure") onFailure(result.error instanceof Error ? result.error.message : "The identity check could not be submitted. Please try again.");
      else if (result.status === "cancelled") onCancelled();
      else if (result.status === "captured") onCaptured();
    };
  }} />;
}
