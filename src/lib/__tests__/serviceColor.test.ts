import { describe, expect, it } from "vitest";
import { derive, DEFAULT_LOOK, distance, PALETTES, SERVICE_APART, fullTokens } from "../theme";

// Services have a colour of their own (--kind-service), worked out from the look: it stays apart
// from the brand, both kinds and every state. The measure is the CIE76 distance in CIELAB
// (`distance`); below about 25 two colours look alike, and services keep SERVICE_APART (30).
describe("the colour of services", () => {
  const looks = [["the default look", DEFAULT_LOOK], ...PALETTES.map((p) => [p.name, { ...DEFAULT_LOOK, ...p.colors }])] as const;
  for (const [name, look] of looks) {
    it(`differs visibly from patterns, standards, the brand and the states in ${name}`, () => {
      for (const mode of ["light", "dark"] as const) {
        const t = fullTokens(look as never, mode);
        for (const other of ["kind-process", "kind-standard", "accent", "good", "warn", "bad", "info"]) {
          expect(distance(t["kind-service"], t[other]), `${mode}: kind-service against ${other}`).toBeGreaterThanOrEqual(SERVICE_APART);
        }
        // the three kinds differ from each other too
        expect(distance(t["kind-process"], t["kind-standard"])).toBeGreaterThanOrEqual(25);
      }
    });
  }
  it("is worked out, never a setting of its own: a look that chose nothing it depends on keeps the default (styles.css)", () => {
    expect(derive(DEFAULT_LOOK).tokens.light["kind-service"]).toMatch(/^#[0-9a-f]{6}$/);
    expect(derive({ brand: "#0f766e" }).tokens.dark["kind-service-bg"]).toMatch(/^#[0-9a-f]{6}$/);
    expect(derive({}).tokens.light["kind-service"]).toBeUndefined();
  });
});
