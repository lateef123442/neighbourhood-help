import { describe, expect, it } from "vitest";
import { composeServiceAddress, createInitials, getNeighbourhoodDetails, isValidPhone, stripNeighbourhoodSuffix } from "./onboarding.utils";

describe("onboarding helpers", () => {
  it("composes an address with an optional landmark", () => {
    expect(composeServiceAddress("14 Borno Way", "Near the bus stop", "Yaba"))
      .toBe("14 Borno Way, Near the bus stop, Yaba");
    expect(composeServiceAddress(" 14 Borno Way ", "", " Yaba "))
      .toBe("14 Borno Way, Yaba");
  });

  it("removes only the selected neighbourhood suffix from a saved address", () => {
    expect(stripNeighbourhoodSuffix("14 Borno Way, Alagomeji, Yaba", "Yaba"))
      .toBe("14 Borno Way, Alagomeji");
    expect(stripNeighbourhoodSuffix("A different saved address", "Yaba"))
      .toBe("A different saved address");
  });

  it("creates initials from a full name", () => {
    expect(createInitials("Sarah Adeyemi")).toBe("SA");
    expect(createInitials("  Ahmed  Abdullateef ")).toBe("AA");
    expect(createInitials("Ada")).toBe("AD");
    expect(createInitials("")).toBe("NH");
  });

  it("uses Edo as the state for Benin City", () => {
    expect(getNeighbourhoodDetails("Benin City")).toMatchObject({
      city: "Benin City",
      state: "Edo",
    });
  });

  it("checks phone numbers by digit count", () => {
    expect(isValidPhone("+234 803 555 0192")).toBe(true);
    expect(isValidPhone("0803")).toBe(false);
    expect(isValidPhone("123456789012345678")).toBe(false);
  });
});
