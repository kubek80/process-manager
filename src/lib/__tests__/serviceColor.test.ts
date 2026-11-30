import { describe, expect, it } from "vitest";
import {
  derive, distance, fullTokens, hexToRgb, PALETTES, SERVICE_CANDIDATES, SERVICE_FLOOR, SERVICE_KEEPS_FROM, SERVICE_TINT_FLOOR, SERVICE_TINT_KEEPS_FROM,
  serviceNearText, warningCount,
} from "../theme";

// Services have a colour of their own (--kind-service), worked out from the look: it stays apart from
// everything a service could be taken for (the brand, both kinds, every state, the alerts' icons, the
// marks, the plain steps) and its tint from the alerts' grounds, the tints of warnings and problems and
// the quiet surface. The measure is the CIE76 distance in CIELAB (`distance`). When no candidate
// stays apart, the one whose nearest neighbour is furthest is taken, and Theming warns under the floor.

const hue = (hex: string) => {
  const [r, g, b] = hexToRgb(hex).map((v) => v / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (!d) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
};
const nearest = (look: Parameters<typeof derive>[0], mode: "light" | "dark") => {
  const t = fullTokens(look, mode);
  return {
    text: Math.min(...SERVICE_KEEPS_FROM.map((k) => distance(t["kind-service"], t[k]))),
    tint: Math.min(...SERVICE_TINT_KEEPS_FROM.map((k) => distance(t["kind-service-bg"], t[k]))),
  };
};

describe("the colour of services", () => {
  it("never lies between red and yellow-green: a service must not read as a warning, an alert or a quiet note", () => {
    for (const c of SERVICE_CANDIDATES) expect(hue(c) < 15 || hue(c) > 100, `${c}: ${hue(c).toFixed(0)}°`).toBe(true);
    expect(SERVICE_CANDIDATES[0]).toBe("#493df5"); // indigo first
  });

  const looks: [string, Parameters<typeof derive>[0]][] = [["the default look", {}], ...PALETTES.slice(1).map((p) => [p.name, p.colors] as [string, Parameters<typeof derive>[0]])];
  for (const [name, look] of looks) {
    it(`stays clearly apart, as text and as a tint, in ${name}, with no warning`, () => {
      for (const mode of ["light", "dark"] as const) {
        const n = nearest(look, mode);
        expect(n.text, `${mode}: the nearest colour`).toBeGreaterThanOrEqual(SERVICE_FLOOR);
        expect(n.tint, `${mode}: the nearest tint`).toBeGreaterThanOrEqual(SERVICE_TINT_FLOOR);
        // the three kinds differ from each other too
        const t = fullTokens(look, mode);
        expect(distance(t["kind-process"], t["kind-standard"])).toBeGreaterThanOrEqual(25);
      }
      expect(derive(look).workedOut.filter((w) => w.startsWith("Services"))).toEqual([]);
    });
  }

  // the brands that broke the earlier gold: it took the brand's colour exactly; a yellow brand pushed it to slate beside the plain steps
  const hard: [string, string][] = [
    ["gold", "#ca8a04"], ["amber", "#d97706"], ["orange", "#ea580c"], ["brown", "#7c4a1e"], ["yellow", "#f6e05e"], ["yellow-green", "#c6f25a"],
    ["navy", "#0a1433"], ["near-black", "#111111"], ["an indigo like the first candidate", "#4f46e5"], ["the first candidate itself", "#493df5"],
  ];
  for (const [name, brand] of hard) {
    it(`with ${name} as the brand, stays apart from the brand and every state, or Theming says so`, () => {
      const d = derive({ brand });
      const warned = d.workedOut.some((w) => w.startsWith("Services get a colour of their own"));
      for (const mode of ["light", "dark"] as const) {
        const t = fullTokens({ brand }, mode);
        const near = Math.min(...["accent", "good", "warn", "bad", "info", "alert-warn-icon", "alert-bad-icon", "text-2"].map((k) => distance(t["kind-service"], t[k])));
        if (!warned) expect(near, `${mode}: the nearest of the brand and the states`).toBeGreaterThanOrEqual(SERVICE_FLOOR);
        // never the brand's own colour
        expect(distance(t["kind-service"], t.accent), mode).toBeGreaterThan(10);
      }
      if (warned) expect(warningCount(d)).toBeGreaterThan(0);
    });
  }

  it("says in an admin's words what services would look like when nothing stays apart", () => {
    expect(serviceNearText("warning alerts")).toBe("Services get a colour of their own, worked out from these colours, and none stays clearly apart: services will look like warning alerts. Choose a brand or colours for the kinds further from the colours of the states.");
  });

  it("is worked out, never a setting of its own: a look that chose nothing it depends on keeps the default (styles.css)", () => {
    expect(derive({ brand: "#0f766e" }).tokens.dark["kind-service-bg"]).toMatch(/^#[0-9a-f]{6}$/);
    expect(derive({}).tokens.light["kind-service"]).toBeUndefined();
    expect(fullTokens({}, "light")["kind-service-fill"]).toBe("#493df5");
  });
});
