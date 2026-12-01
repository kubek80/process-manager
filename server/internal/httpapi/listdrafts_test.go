package httpapi

import (
	"fmt"
	"strings"
	"testing"

	"github.com/kubek80/process-manager/server/internal/docs"
	"github.com/kubek80/process-manager/server/internal/rbac"
)

// An entry of the lists that a working draft names is still in use: removing it would quietly
// break somebody's unpublished changes. Whoever may see the draft is told which; anybody else
// only that a draft they cannot see uses it.
func TestAListEntryAWorkingDraftUsesCannotBeRemoved(t *testing.T) {
	e := setup(t, nil)
	const akamai = "onboard-site-to-akamai"
	// alex starts unpublished changes in which a step requests another service
	a := e.as(alex)
	a.startDraft(docs.Process, akamai, e.body(docs.Process, akamai, `"service": "dns-record-change"`, `"service": "firewall-rule-change"`))

	// the lists say so to whoever may see the draft, by the names people know
	status, out := a.do("PUT", "/api/catalog", e.catalogWith(dropEntry("services", "firewall-rule-change")))
	wantError(t, status, out, 400, "cannot remove what is still in use: “Firewall rule change” is still used by the unpublished changes to “Onboard a site to Akamai”. Change those first.")

	// Admin › Services says it before a save is refused: GET /api/catalog/drafts
	status, out = a.do("GET", "/api/catalog/drafts", nil)
	wantStatus(t, status, 200, out)
	use := out["uses"].(map[string]any)["services/firewall-rule-change"].(map[string]any)
	if fmt.Sprint(use["by"]) != "[the unpublished changes to “Onboard a site to Akamai”]" || num(use["hidden"]) != 0 {
		t.Fatalf("uses for alex: %v", use)
	}
	// with what it takes to open it on the editing screen
	if fmt.Sprint(use["open"]) != "[map[id:onboard-site-to-akamai kind:process title:Onboard a site to Akamai]]" {
		t.Fatalf("the draft alex may open: %v", use["open"])
	}
	// the service the published version requests and the draft no longer does: named, for "publish the change first"
	dns := out["uses"].(map[string]any)["services/dns-record-change"].(map[string]any)
	if fmt.Sprint(dns["dropped"]) != "[map[id:onboard-site-to-akamai kind:process title:Onboard a site to Akamai]]" {
		t.Fatalf("dropped for alex: %v", dns)
	}
	if status, _ := e.as(sam).do("GET", "/api/catalog/drafts", nil); status != 403 {
		t.Fatalf("a reader read the drafts' uses: %d", status)
	}

	// a lists manager who may not see the draft is told only that a draft uses it
	must(t, e.deps.Roles.Grant(bg, rbac.Assignment{Email: sam, Role: rbac.CatalogManager, GrantedBy: "test"}))
	status, out = e.as(sam).do("GET", "/api/catalog/drafts", nil)
	wantStatus(t, status, 200, out)
	if use := out["uses"].(map[string]any)["services/firewall-rule-change"].(map[string]any); fmt.Sprint(use["by"]) != "[]" || fmt.Sprint(use["open"]) != "[]" || num(use["hidden"]) != 1 {
		t.Fatalf("uses for a lists manager who may not see the draft: %v", use)
	}
	if dns, ok := out["uses"].(map[string]any)["services/dns-record-change"].(map[string]any); ok && fmt.Sprint(dns["dropped"]) != "[]" {
		t.Fatalf("a draft the lists manager may not see is named as dropping an entry: %v", dns)
	}
	status, out = e.as(sam).do("PUT", "/api/catalog", e.catalogWith(dropEntry("services", "firewall-rule-change")))
	// and that it is not theirs to change: what they can do is ask
	wantError(t, status, out, 400, "cannot remove what is still in use: “Firewall rule change” is still used by a draft you cannot see. Whoever works on that draft has to take it out first; an editor of patterns and standards can tell you who.")
	if strings.Contains(out["error"].(string), "Akamai") {
		t.Fatalf("the draft is named to somebody who may not see it: %v", out)
	}

	// once the draft is discarded the entry is free again
	d, err := e.deps.Docs.GetDraft(bg, docs.Process, akamai)
	must(t, err)
	status, _ = a.do("DELETE", draftPath(docs.Process, akamai, "draft", d.Revision), nil)
	wantStatus(t, status, 204, nil)
	status, out = a.do("PUT", "/api/catalog", e.catalogWith(dropEntry("services", "firewall-rule-change")))
	wantStatus(t, status, 200, out)
}
