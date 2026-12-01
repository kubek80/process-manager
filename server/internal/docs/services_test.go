package docs_test

import (
	"errors"
	"strings"
	"testing"

	"github.com/kubek80/process-manager/server/internal/docs"
)

// A service is performed by a team of the lists, requested through a web link, and described in
// rich text of the allow-list; the sentences are the app's (serviceIssues, issueText).
func TestServicesInTheLists(t *testing.T) {
	check := func(services string) error {
		return docs.Check(docs.Catalog, []byte(`{"tiers":[],"environments":[],"languages":[],"tools":[],"teams":[{"id":"dns","name":"DNS team"}],"services":`+services+`}`), docs.Lists{})
	}
	if err := check(`[{"id":"dns-change","name":"DNS record change","team":"dns","form":"https://forms.example.com/dns","description":"<p>A <strong>record</strong>, see <a href=\"mailto:dns@example.com\">us</a>.</p>"}]`); err != nil {
		t.Fatal(err)
	}
	// lists without the key have no services
	if err := docs.Check(docs.Catalog, []byte(`{"tiers":[],"environments":[],"languages":[],"tools":[],"teams":[]}`), docs.Lists{}); err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct{ services, want string }{
		{`[{"id":"x","name":"X","team":"gone","form":"https://f.example"}]`, "services[0].team: The service “X” is performed by the team “gone”, which is not in the list of teams: choose another team."},
		{`[{"id":"x","name":"X","form":"https://f.example"}]`, "services[0].team: Choose the team that performs the service “X”."},
		{`[{"id":"x","name":"X","team":"dns"}]`, "services[0].form: Give the request form of the service “X”: the link where people request it."},
		{`[{"id":"x","name":"X","team":"dns","form":"javascript:alert(1)"}]`, "services[0].form: The request form of the service “X” is not a whole link: write it with https:// at the start."},
		{`[{"id":"x","name":"X","team":"dns","form":"https://f.example","description":"<p onclick=\"x()\">hi</p>"}]`, "services[0].description: The description of the service “X” contains the attribute “onclick”, which cannot be shown: remove it, or paste the text again."},
		{`[{"id":"x","name":"","team":"dns","form":"https://f.example","description":"<script>x</script>"}]`, "services[0].description: The description of the service with the id “x” contains a script"},
		{`[{"id":"x","name":"X","team":"dns","form":"https://f.example"},{"id":"x","name":"Y","team":"dns","form":"https://f.example"}]`, "services[1].id: Two services have the id “x” (“X” and “Y”): remove one of them."},
	} {
		err := check(c.services)
		if !errors.Is(err, docs.ErrInvalid) || !strings.Contains(err.Error(), c.want) {
			t.Errorf("%s:\n got %v\nwant %s", c.services, err, c.want)
		}
	}
}

// A step requests a service only as a service step, and only one of the list.
func TestServiceStepsOfAProcess(t *testing.T) {
	lists := docs.Lists{Services: []docs.Named{{ID: "dns-change", Name: "DNS record change", Team: "dns"}}}
	process := func(step string) []byte {
		return []byte(`{"id":"p","actors":[{"id":"me","name":"You"}],"steps":[` + step + `]}`)
	}
	if err := docs.Check(docs.Process, process(`{"id":"a","actor":"me","type":"service","service":"dns-change","next":[]}`), lists); err != nil {
		t.Fatal(err)
	}
	for step, want := range map[string]string{
		`{"id":"a","actor":"me","type":"service","next":[]}`:                     "steps[0].service: A service request needs the service it asks for: choose it under “Service”.",
		`{"id":"a","actor":"me","type":"task","service":"dns-change","next":[]}`: "steps[0].service: Only a step of the kind Service requests a service: make it a Service step, or remove the service.",
		`{"id":"a","actor":"me","type":"service","service":"gone","next":[]}`:    "steps[0].service: The service “gone” is not in the list of services: choose one of the list.",
	} {
		if err := docs.Check(docs.Process, process(step), lists); err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("%s:\n got %v\nwant %s", step, err, want)
		}
	}
	// what a step requests counts as a use of the service: it cannot be removed while used
	u := docs.UsesOf(docs.Process, process(`{"id":"a","actor":"me","type":"service","service":"dns-change","next":[]}`))
	if !u.Lists["services"]["dns-change"] {
		t.Fatalf("uses: %+v", u.Lists)
	}
	if got := docs.Removed(lists, docs.Lists{}); strings.Join(got, ",") != "services/dns-change" {
		t.Fatalf("removed: %v", got)
	}
}

// With no services in the lists, a service step says so: there is nothing to choose under "Service".
func TestServiceStepWithNoServices(t *testing.T) {
	err := docs.Check(docs.Process, []byte(`{"id":"p","actors":[{"id":"me","name":"You"}],"steps":[{"id":"a","actor":"me","type":"service","next":[]}]}`), docs.Lists{})
	want := "steps[0].service: A service request needs the service it asks for, and there are no services yet: make it another kind of step."
	if err == nil || !strings.Contains(err.Error(), want) {
		t.Fatalf("got %v, want %s", err, want)
	}
}

// Two services, or two architectures, are not named the same (without case and outer spaces; accents
// stay different); inside one entry an other name is not its own name and not given twice. Teams
// may share a name: a real organisation has such pairs.
func TestNamesThatTellThingsApart(t *testing.T) {
	sv := func(id, name string, also ...string) docs.Named {
		return docs.Named{ID: id, Name: name, AlsoCalled: also, Team: "t", Form: "https://forms.example.com/x"}
	}
	problems := docs.ListProblemsForTest(docs.Lists{
		Teams:    []docs.Named{{ID: "t", Name: "Team"}, {ID: "t2", Name: "team"}},
		Services: []docs.Named{sv("a", "DNS record change"), sv("b", " dns record change "), sv("c", "Café", "Cafe", "cafe ", "Firewall ", "Firewall", "café")},
		Patterns: []docs.Named{{ID: "x", Name: "Microservices"}, {ID: "y", Name: "microservices"}, {ID: "z", Name: "Évent-driven"}, {ID: "w", Name: "Event-driven"}},
	})
	for _, want := range []string{
		"services[1].name: Two services are named “dns record change”: give one of them another name.",
		"services[2].alsoCalled: The service “Café” is also called “café”, which is its own name: take it off.",
		"services[2].alsoCalled: The service “Café” is also called “Firewall” twice: keep it once.",
		"patterns[1].name: Two architectures are named “microservices”: give one of them another name.",
	} {
		found := false
		for _, p := range problems {
			found = found || p == want
		}
		if !found {
			t.Errorf("missing %q in %v", want, problems)
		}
	}
	for _, p := range problems {
		if strings.HasPrefix(p, "teams[") || strings.Contains(p, "Évent") || strings.Contains(p, "“Cafe”") {
			t.Errorf("not a clash: %s", p)
		}
	}
}
