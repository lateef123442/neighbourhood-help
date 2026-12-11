export interface NeighbourhoodOption {
  id: string;
  name: string;
  city: string;
  state: string;
  description: string;
}

export const NEIGHBOURHOODS: NeighbourhoodOption[] = [
  { id: "yaba", name: "Yaba", city: "Lagos", state: "Lagos", description: "Mainland neighbourhood" },
  { id: "surulere", name: "Surulere", city: "Lagos", state: "Lagos", description: "Mainland neighbourhood" },
  { id: "ikeja", name: "Ikeja", city: "Lagos", state: "Lagos", description: "Mainland neighbourhood" },
  { id: "lekki", name: "Lekki", city: "Lagos", state: "Lagos", description: "Island neighbourhood" },
  { id: "gbagada", name: "Gbagada", city: "Lagos", state: "Lagos", description: "Mainland neighbourhood" },
  { id: "maryland", name: "Maryland", city: "Lagos", state: "Lagos", description: "Mainland neighbourhood" },
  { id: "benin-city", name: "Benin City", city: "Benin City", state: "Edo", description: "Edo State" },
];

export function getNeighbourhoodDetails(name: string): NeighbourhoodOption {
  return NEIGHBOURHOODS.find((area) => area.name === name) ?? {
    id: "other",
    name,
    city: "Lagos",
    state: "Lagos",
    description: "Selected neighbourhood",
  };
}

export function createInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "NH";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function stripNeighbourhoodSuffix(address: string, neighbourhood: string): string {
  const suffix = ", " + neighbourhood.trim();
  const cleanAddress = address.trim();
  return cleanAddress.endsWith(suffix)
    ? cleanAddress.slice(0, -suffix.length).trim()
    : cleanAddress;
}

export function composeServiceAddress(streetAddress: string, landmark: string, neighbourhood: string): string {
  return [streetAddress.trim(), landmark.trim(), neighbourhood.trim()]
    .filter(Boolean)
    .join(", ");
}

export function isValidPhone(phone: string): boolean {
  const digits = phone.replace(/\D/g, "");
  return digits.length >= 10 && digits.length <= 15;
}
