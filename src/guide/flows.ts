import type { Process, Step, StepType } from "../types";

/** The guide's flow charts are ordinary processes, drawn by the same map as everything else. */
const s = (id: string, title: string, actor: string, type: StepType, next: (string | [string, string])[], duration?: string): Step => ({
  id, title, actor, type, ...(duration ? { duration } : {}),
  next: next.map((n) => (typeof n === "string" ? { to: n } : { to: n[0], label: n[1] })),
});
const flow = (id: string, title: string, summary: string, others: [string, string][], steps: Step[], me = "You"): Process => ({
  schemaVersion: "1.0", id, title, summary, prerequisites: [],
  actors: [{ id: "me", name: me }, ...others.map(([aid, name]) => ({ id: aid, name }))],
  steps,
});

export const followFlow = flow("guide-follow", "Follow a pattern", "How a reader gets something done with Pattern Catalog.",
  [["app", "Pattern Catalog"], ["others", "Other teams"]],
  [
    s("find", "Find the pattern", "me", "task", ["show"], "search or filter"),
    s("show", "Show map and checklist", "app", "automation", ["ready"]),
    s("ready", "Prerequisites in place?", "me", "decision", [["do-step", "Yes"], ["get-prerequisite", "No"]]),
    s("get-prerequisite", "Run the linked pattern first", "me", "task", ["ready"]),
    s("do-step", "Do your step and tick it", "me", "task", ["their-part"], "exact actions listed"),
    s("their-part", "Do their part", "others", "wait", ["worked"], "approve, review"),
    s("worked", "Worked as described?", "me", "decision", [["finished", "Yes"], ["flag", "No"]]),
    s("flag", "Flag the step that failed", "me", "communication", [], "one sentence"),
    s("finished", "Result delivered", "me", "verify", []),
  ]);

export const aiFlow = flow("guide-ai", "Describe a pattern with AI", "How an editor turns free text into a checked pattern with any chat assistant.",
  [["llm", "Chat assistant"], ["app", "Pattern Catalog"]],
  [
    s("describe", "Paste the description", "me", "document", ["build-prompt"], "email, wiki, notes"),
    s("build-prompt", "Build the prompt", "app", "automation", ["ask"], "rules and schema"),
    s("ask", "Send the prompt to your chat", "me", "communication", ["write-json"], "copy and paste"),
    s("write-json", "Write the pattern as JSON", "llm", "automation", ["check"]),
    s("check", "Check the pasted answer", "app", "verify", ["valid"], "schema, references"),
    s("valid", "Valid?", "app", "decision", [["save", "Yes"], ["fix", "No"]]),
    s("fix", "Send the fix request", "me", "communication", ["write-json"], "same chat"),
    s("save", "Create a draft and open it", "app", "automation", [], "on the editing screen"),
  ]);

export const feedbackFlow = flow("guide-feedback", "Feedback loop", "How a problem reported by a reader reaches the owner and gets fixed.",
  [["app", "Pattern Catalog"], ["owner", "Pattern owner"]],
  [
    s("flag", "Flag a step that failed", "me", "form", ["show-flag"], "one sentence"),
    s("show-flag", "Show a red flag on the step", "app", "automation", ["read"], "map and checklist"),
    s("read", "Read the open feedback", "owner", "review", ["needs-change"]),
    s("needs-change", "Description wrong?", "owner", "decision", [["correct", "Yes"], ["mark-fixed", "No"]]),
    s("correct", "Correct the step and publish", "owner", "document", ["mark-fixed"], "on the editing screen"),
    s("mark-fixed", "Mark as fixed", "owner", "task", ["cleared"]),
    s("cleared", "Remove the flag", "app", "automation", []),
  ]);

export const reviewFlow = flow("guide-review", "Periodic review", "How the owner keeps a pattern correct over time.",
  [["app", "Pattern Catalog"]],
  [
    s("due", "Flag the review as due", "app", "automation", ["read"], "every 3-24 months"),
    s("read", "Read the pattern end to end", "me", "review", ["correct"], "and its open feedback"),
    s("correct", "Still correct?", "me", "decision", [["confirm", "Yes"], ["update", "No"]]),
    s("update", "Correct what changed", "me", "document", ["confirm"], "edit and publish"),
    s("confirm", "Mark as reviewed", "me", "task", ["restart"], "one click"),
    s("restart", "Restart the interval", "app", "automation", []),
  ], "Pattern owner");

export const automationFlow = flow("guide-automation", "Planned: an agent follows the pattern", "Where this is heading: the same description drives an AI agent.",
  [["agent", "AI agent"], ["app", "Pattern Catalog"], ["others", "Other teams"]],
  [
    s("ask", "Ask for what you need", "me", "communication", ["lookup"], "“I need a GCP project”"),
    s("lookup", "Look up the pattern", "agent", "task", ["serve"], "over MCP"),
    s("serve", "Return steps, tools and skills", "app", "automation", ["act"]),
    s("act", "Do your steps with the skills", "agent", "code", ["approve"], "form, pull request"),
    s("approve", "Approve what was prepared", "me", "approval", ["their-part"]),
    s("their-part", "Do their part", "others", "wait", ["report"], "approve, review"),
    s("report", "Track and report back", "agent", "verify", []),
  ]);

export const meaningFlow = flow("guide-meaning", "From a save to a search by meaning", "How a published pattern or standard becomes findable by meaning.",
  [["app", "Portal server"], ["provider", "Embeddings provider"], ["reader", "Reader"]],
  [
    s("save", "Publish a change", "me", "document", ["parts"], "drafts are left out"),
    s("parts", "Cut it into parts", "app", "automation", ["vectors"], "summary, steps, requirements"),
    s("vectors", "Turn each part into numbers", "provider", "automation", ["keep"], "built-in or Vertex AI"),
    s("keep", "Keep them in the search index", "app", "automation", ["ask"], "only changed parts"),
    s("ask", "Search by Meaning", "reader", "form", ["closest"], "Enter or Search"),
    s("closest", "Find the closest parts", "app", "automation", ["open"], "grouped by document"),
    s("open", "Open the matching step", "reader", "task", [], "or requirement"),
  ], "Editor");

export const signInFlow = flow("guide-sign-in", "Signing in", "How you get into the app and how your rights are decided.",
  [["app", "Pattern Catalog"], ["idp", "Entra ID or Google"]],
  [
    s("open", "Open Pattern Catalog", "me", "task", ["redirect"]),
    s("redirect", "Send you to the company sign-in", "app", "automation", ["sign-in"]),
    s("sign-in", "Sign in as usual", "me", "form", ["confirm"], "password, MFA"),
    s("confirm", "Confirm who you are", "idp", "verify", ["rights"], "name and email"),
    s("rights", "Look up your rights", "app", "automation", ["use"], "roles, teams, platforms"),
    s("use", "Use the app", "me", "task", [], "signed in for 12 hours"),
  ]);

export const standardFlow = flow("guide-standard", "From a standard to a reviewed pull request", "How a rule written once reaches the code.",
  [["app", "Pattern Catalog"], ["dev", "Developer and AI assistant"]],
  [
    // the time slot of a block holds a duration or nothing, as on every real map
    s("write", "Write or change the standard", "me", "document", ["generate"]),
    s("generate", "Generate skill and review agent", "app", "automation", ["install"]),
    s("install", "Put both files in the repository", "dev", "code", ["code"]),
    s("code", "Write code with the skill", "dev", "task", ["check"]),
    s("check", "Review agent checks the change", "dev", "review", ["found"]),
    s("found", "Violations?", "dev", "decision", [["fix", "Yes"], ["merge", "No"]]),
    s("fix", "Fix, or ask for an exception", "dev", "code", ["check"]),
    s("merge", "Merge", "dev", "verify", []),
  ], "Owner of the standard");

/** The way from a pattern to its skill in a repository, beside the standard's. */
export const patternSkillFlow = flow("guide-pattern-skill", "From a pattern to its skill in a repository", "How a pattern written once guides an AI coding assistant.",
  [["app", "Pattern Catalog"], ["dev", "Engineer and AI assistant"]],
  [
    s("write", "Write or change the pattern", "me", "document", ["publish"]),
    s("publish", "Publish it", "me", "task", ["generate"]),
    s("generate", "Generate the skill", "app", "automation", ["save"]),
    s("save", "Download it into the repository", "dev", "code", ["ask"]),
    s("ask", "Ask the assistant for the work", "dev", "task", ["follow"]),
    s("follow", "Assistant does your steps", "dev", "automation", []),
  ], "Owner of the pattern");

export const versionFlow = flow("guide-versions", "Two people edit the same draft", "What happens when somebody else saved the draft while you were editing it.",
  [["colleague", "A colleague"], ["app", "Pattern Catalog"]],
  [
    s("edit", "Change it on the editing screen", "me", "task", ["colleague-saves"], "with Undo"),
    s("colleague-saves", "Saves the draft first", "colleague", "task", ["save"]),
    s("save", "Press Save draft", "me", "task", ["newest"]),
    s("newest", "Started from the latest save?", "app", "decision", [["stored", "Yes"], ["compare", "No"]]),
    s("compare", "Show what they changed", "app", "automation", ["choose"]),
    s("choose", "Whose changes?", "me", "decision", [["continue", "Theirs"], ["stored", "Mine"]]),
    s("continue", "Use their draft", "me", "task", ["save"], "yours: one Undo away"),
    s("stored", "Keep it as the draft", "app", "automation", [], "readers see nothing yet"),
  ]);

export const changeFlow = flow("guide-change", "The life of a change", "From pressing Edit to readers seeing the new version, for whoever may publish it.",
  [["app", "Pattern Catalog"], ["readers", "Readers"]],
  [
    s("edit", "Press Edit and change it", "me", "task", ["save"], "on the editing screen"),
    s("save", "Save draft", "me", "task", ["ready"], "readers do not see it"),
    s("ready", "Ready for readers?", "me", "decision", [["publish", "Yes"], ["edit", "Not yet"], ["discard", "Drop it"]]),
    s("discard", "Discard draft", "me", "task", [], "readers keep theirs"),
    s("publish", "Publish, with a note", "me", "form", ["newer"], "once nothing is left to fix"),
    s("newer", "Somebody published meanwhile?", "app", "decision", [["live", "No"], ["choose", "Yes"]]),
    s("choose", "Whose version?", "me", "decision", [["live", "Mine"], ["edit", "Theirs"]]),
    s("live", "See the new version", "readers", "task", [], "skills and search follow"),
  ], "Editor");

export const themeFlow = flow("guide-theme", "Change the look of the portal", "How an admin gives the portal its name, logo, colours and font.",
  [["app", "Pattern Catalog"], ["everyone", "Everyone"]],
  [
    s("choose", "Choose name, logo, colours, font", "me", "form", ["adjust"], "Admin › Theming"),
    s("adjust", "Keep the colours readable", "app", "automation", ["look"], "and warn in plain words"),
    s("look", "Look at the preview", "me", "review", ["save"], "light and dark side by side"),
    s("save", "Save for everyone", "me", "task", ["store"]),
    s("store", "Check it and store it", "app", "verify", ["see"], "not over another admin's save"),
    s("see", "See the new look", "everyone", "task", [], "at their next page"),
  ], "Admin");

export const rightsFlow = flow("guide-rights", "Who may change a pattern or standard", "How the app decides what you may do with one pattern or standard.",
  [["app", "Pattern Catalog"]],
  [
    s("open", "Open a pattern or standard", "me", "task", ["editor"]),
    s("editor", "Admin, pattern or standards editor?", "app", "decision", [["change", "Yes"], ["owns", "No"]]),
    s("owns", "Owner of its platform or practice?", "app", "decision", [["change", "Yes"], ["member", "No"]]),
    s("member", "Member of its platform or practice?", "app", "decision", [["draft", "Yes"], ["team", "No"]]),
    s("team", "Owner of its owning team?", "app", "decision", [["manage", "Yes"], ["read", "No"]]),
    s("change", "Edit, publish or delete it", "me", "document", [], "also create, review, feedback"),
    s("draft", "Write drafts for an owner", "me", "document", [], "also create new ones there"),
    s("manage", "Confirm reviews, answer feedback", "me", "review", [], "and open its drafts"),
    s("read", "Read it and give feedback", "me", "task", []),
  ]);

/** A member of a platform or practice writes, an owner publishes. */
export const memberFlow = flow("guide-member", "A member writes, an owner publishes", "How a draft by a member of a platform or practice reaches readers.",
  [["app", "Pattern Catalog"], ["owner", "Owner of the platform"], ["readers", "Readers"]],
  [
    s("write", "Write it and press Save draft", "me", "document", ["wait"], "Publish… is not for you"),
    s("wait", "List it for the owners", "app", "automation", ["read"], "Waiting for you to publish"),
    s("read", "Review and publish", "owner", "review", ["ready"], "on the editing screen"),
    s("ready", "Ready for readers?", "owner", "decision", [["publish", "Yes"], ["change", "Not yet"]]),
    s("change", "Change what is needed", "owner", "document", ["publish"], "or ask the member"),
    s("publish", "Publish, with a note", "owner", "form", ["live"], "names whose changes"),
    s("live", "See the new version", "readers", "task", []),
  ], "Member");

export const requestFlow = flow("guide-request", "Ask for a missing pattern or standard", "How a request for something missing becomes a pattern or standard, or is declined with a reason.",
  [["others", "Colleagues"], ["maker", "Whoever could create it"]],
  [
    s("ask", "Ask for what is missing", "me", "form", ["vote"], "name, what and why"),
    s("vote", "Vote for it", "others", "task", ["decide"], "one vote each"),
    s("decide", "Will it be made?", "maker", "decision", [["plan", "Yes"], ["decline", "No"]]),
    s("plan", "Mark as planned", "maker", "task", ["make"], "with a note"),
    s("decline", "Decline request, with the reason", "maker", "communication", []),
    s("make", "Publish it, then mark as done", "maker", "document", ["open"], "linked to the request"),
    s("open", "Open what answers it", "me", "task", []),
  ]);
