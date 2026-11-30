import { describe, expect, it } from "vitest";
import { linkOf } from "../../components/RichEditor";

// The link box of the description's editor: a typed address becomes the link it means.
describe("a typed link", () => {
  it("keeps a whole web or mail address as it is", () => {
    expect(linkOf("https://example.com/x")).toBe("https://example.com/x");
    expect(linkOf("mailto:team@example.com")).toBe("mailto:team@example.com");
  });
  it("adds what a bare address leaves out: https:// for a site, mailto: for an email", () => {
    expect(linkOf("www.example.org")).toBe("https://www.example.org");
    expect(linkOf("example.com/x")).toBe("https://example.com/x");
    expect(linkOf(" team@example.com ")).toBe("mailto:team@example.com");
  });
  it("is none for what is no address, or one another way of linking would make unsafe", () => {
    for (const bad of ["", "   ", "just words", "javascript:alert(1)", "data:text/html,x", "ftp://example.com", "example"]) expect(linkOf(bad)).toBeNull();
  });
});
