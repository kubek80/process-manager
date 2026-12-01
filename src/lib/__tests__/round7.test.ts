import { describe, expect, it } from "vitest";
import { otherNameClashes } from "../paths";
import { compareNames } from "../order";
import { sentences } from "../announce";
import { aWord } from "../kinds";
import { thousands } from "../richText";
import { placesOf, TIP_PLACES_SHOWN } from "../skillTips";
import { correctedAddress, href } from "../store";
import { searchedWords } from "../../components/Lists";
import { serviceStepIssue } from "../validate";

describe("names that tell things apart", () => {
  const sv = (name: string, alsoCalled: string[] = []) => ({ id: name.toLowerCase().replace(/\W+/g, "-"), name, alsoCalled });
  it("two services or architectures are not named the same, without case and outer spaces; accents stay different", () => {
    const words = otherNameClashes([sv("DNS record change"), sv(" dns record change "), sv("Café"), sv("Cafe")], { one: "service", many: "services" }, true);
    expect(words).toEqual([{ index: 1, field: "name", message: "Two services are named “dns record change”: give one of them another name." }]);
  });
  it("teams and tools may share a name: only the lists asked for check it", () => {
    expect(otherNameClashes([sv("Team"), sv("team")], { one: "team", many: "teams" })).toEqual([]);
  });
  it("inside one entry, an other name is not its own name and not given twice in another case", () => {
    expect(otherNameClashes([sv("Café", ["Cafe", "cafe ", "Firewall ", "Firewall", "café"])], { one: "service", many: "services" }, true).map((c) => c.message)).toEqual([
      "The service “Café” is also called “cafe” twice: keep it once.",
      "The service “Café” is also called “Firewall” twice: keep it once.",
      "The service “Café” is also called “café”, which is its own name: take it off.",
    ]);
  });
});

describe("one order of names", () => {
  it("counts numbers inside names by their value, whatever the browser's language", () => {
    expect(["rules 279", "rules 29", "Rules 3", "copy 64", "copy 8"].sort(compareNames)).toEqual(["copy 8", "copy 64", "Rules 3", "rules 29", "rules 279"]);
  });
});

describe("the words of messages", () => {
  it("are joined by one place: each part a sentence, never “. .”", () => {
    expect(sentences("The lists could not be saved.", "Could not reach the portal.")).toBe("The lists could not be saved. Could not reach the portal.");
    expect(sentences("The changes could not be published", "The database did not answer.", undefined, "")).toBe("The changes could not be published. The database did not answer.");
    expect(sentences("Saved..", "Undo is in the message")).toBe("Saved. Undo is in the message.");
  });
  it("say a or an as a sentence needs it", () => {
    expect([aWord("architecture"), aWord("environment"), aWord("tool"), aWord("team")]).toEqual(["an architecture", "an environment", "a tool", "a team"]);
  });
  it("write numbers as the server does", () => {
    expect([thousands(20004), thousands(20000), thousands(999), thousands(1234567)]).toEqual(["20,004", "20,000", "999", "1,234,567"]);
  });
});

describe("very many and nothing", () => {
  it("a group of tips shows a few places and says how many more", () => {
    const many = Array.from({ length: 61 }, (_, i) => i);
    expect(placesOf(many, false)).toEqual({ shown: many.slice(0, TIP_PLACES_SHOWN), more: 61 - TIP_PLACES_SHOWN });
    expect(placesOf(many, true).more).toBe(0);
    expect(placesOf(many.slice(0, TIP_PLACES_SHOWN + 1), false).more).toBe(0); // never "and 1 more"
  });
  it("the list of services carries its page in the address", () => {
    expect(href({ page: "services", q: "dns", team: "dns-team", at: 3 })).toBe("#/services?q=dns&team=dns-team&page=3");
    expect(href({ page: "services", at: 1 })).toBe("#/services");
  });
  it("without architectures, an address of their list is Tools for a reader", () => {
    expect(correctedAddress("#/tools/architectures/api-first", { noArchitectures: true })).toBe("#/tools");
    expect(correctedAddress("#/tools/architectures", { noArchitectures: true })).toBe("#/tools");
    expect(correctedAddress("#/tools/architectures/api-first")).toBeNull();
  });
  it("the search promises services only when there are any", () => {
    expect([searchedWords(true), searchedWords(false)]).toEqual(["standards, services and patterns", "standards and patterns"]);
  });
  it("a service step says there are no services yet, as the server does", () => {
    expect(serviceStepIssue({ type: "service" }, { services: [] })).toBe("A service request needs the service it asks for, and there are no services yet: make it another kind of step.");
  });
});
