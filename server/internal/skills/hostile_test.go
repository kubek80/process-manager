package skills_test

import (
	"encoding/json"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"testing"

	"github.com/kubek80/process-manager/server/internal/docs"
	"github.com/kubek80/process-manager/server/internal/skills"
)

// Whatever a person types into a plain field, the skill, the walk-through and the review agent
// keep the structure the template gives them: the same headings, list items, fences, tables,
// rules and front matter as with plain words in every field. The values are shared with the app's
// test (testdata/hostile.json), which renders the files written here through the Markdown
// component and counts what it draws.

func hostileValues(t *testing.T) []string {
	t.Helper()
	var f struct {
		Values []string `json:"values"`
	}
	data, err := os.ReadFile(filepath.Join("testdata", "hostile.json"))
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(data, &f); err != nil {
		t.Fatal(err)
	}
	return f.Values
}

func hostileContext(v string) skills.Context {
	n := func(id string) []docs.Named {
		return []docs.Named{{ID: id, Name: v, Description: v, AlsoCalled: []string{v}}}
	}
	return skills.Context{
		Lists: docs.Lists{
			Teams: n("team"), Practices: n("practice"), Platforms: n("platform"), Categories: n("category"),
			Tools: n("tool"), Tiers: n("tier"), Languages: n("language"), Environments: n("environment"),
			Paths: n("path"), Patterns: n("architecture"),
			Services: []docs.Named{{ID: "service", Name: v, Summary: v, Team: "team", Form: "https://forms.example.com/a"}},
		},
		Titles: map[string]string{"process/other": v, "standard/other": v},
	}
}

func hostilePattern(v string) []byte {
	body, _ := json.Marshal(map[string]any{
		"id": "hostile", "kind": "process", "title": v, "summary": v, "owner": "team", "category": "category",
		"practice": "practice", "platform": "platform", "rigour": "mandatory", "estimatedDuration": v, "status": "active",
		"paths": []string{"path"}, "patterns": []string{"architecture"}, "tiers": []string{"tier"}, "languages": []string{"language"},
		"environments": []string{"environment"}, "standards": []string{"other"},
		"prerequisites": []any{map[string]any{"title": v, "description": v, "processId": "other"}, map[string]any{"title": v}},
		"actors":        []any{map[string]any{"id": "me", "name": "You"}, map[string]any{"id": "them", "name": v}},
		"resources":     []any{map[string]any{"title": v, "url": "https://example.com", "kind": "doc", "description": v}},
		"steps": []any{
			map[string]any{"id": "a", "title": v, "actor": "me", "type": "action", "description": v, "instructions": []string{v, v},
				"tool": "tool", "url": "https://example.com", "urlLabel": v, "duration": v, "outcome": v,
				"resources": []any{map[string]any{"title": v, "url": "https://example.com", "kind": "doc", "description": v}},
				"next":      []any{map[string]any{"to": "b"}}},
			map[string]any{"id": "b", "title": v, "actor": "them", "type": "decision", "description": v,
				"next": []any{map[string]any{"to": "c", "label": v}, map[string]any{"to": "d", "label": v}}},
			map[string]any{"id": "c", "title": v, "actor": "me", "type": "service", "service": "service", "description": v, "next": []any{map[string]any{"to": "d"}}},
			map[string]any{"id": "d", "title": v, "actor": "them", "type": "subprocess", "subProcessId": "other", "outcome": v},
		},
	})
	return body
}

func hostileStandard(v, id string) []byte {
	req := func(rid string) map[string]any {
		return map[string]any{"id": rid, "title": v, "level": "must", "statement": v, "rationale": v, "guidance": []string{v, v},
			"examples":     map[string]any{"good": []string{v}, "bad": []string{v}},
			"verification": map[string]any{"method": "review", "description": v},
			"review":       map[string]any{"lookFor": []string{v, v}, "paths": []string{v, "*.go"}},
			"tiers":        []string{"tier"}, "processId": "other"}
	}
	plain := req(id + "-2")
	delete(plain, "review")
	body, _ := json.Marshal(map[string]any{
		"id": "hostile", "kind": "standard", "title": v, "summary": v, "owner": "team", "category": "category",
		"practice": "practice", "platform": "platform", "scope": v, "status": "active", "paths": []string{"path"},
		"patterns": []string{"architecture"}, "exceptionProcessId": "other",
		"resources":    []any{map[string]any{"title": v, "url": "https://example.com", "kind": "doc", "description": v}},
		"requirements": []any{req(id + "-1"), plain},
	})
	return body
}

var (
	skFence   = regexp.MustCompile("^(`{3,}|~{3,})")
	skATX     = regexp.MustCompile(`^(#{1,6})(\s|$)`)
	skBullet  = regexp.MustCompile(`^[-+*](\s|$)`)
	skOrdered = regexp.MustCompile(`^\d{1,9}[.)](\s|$)`)
	skRule    = regexp.MustCompile(`^(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$`)
	skSetext  = regexp.MustCompile(`^(=+|-+)\s*$`)
	skTable   = regexp.MustCompile(`^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$`)
	skHTML    = regexp.MustCompile(`^<([A-Za-z]|/|!|\?)`)
	skDef     = regexp.MustCompile(`^\[[^\]]+\]:`)
)

// skeleton is the block structure of a Markdown text, line by line, without its words: which
// lines open or close the front matter and fences, which are headings (and of what level), list
// items (at what indentation), rules, tables, quotes, HTML and link definitions.
func skeleton(md string) []string {
	var out []string
	lines := strings.Split(md, "\n")
	fence, front := "", false
	for i, l := range lines {
		if i == 0 && l == "---" {
			front = true
			out = append(out, "front")
			continue
		}
		if front {
			if l == "---" {
				front = false
				out = append(out, "/front")
			}
			continue
		}
		t := strings.TrimLeft(l, " \t")
		ind := len(l) - len(t)
		if fence != "" {
			if strings.HasPrefix(t, fence) && strings.Trim(t, fence[:1]+" ") == "" {
				fence = ""
				out = append(out, "/fence")
			}
			continue
		}
		switch {
		case t == "":
		case skFence.MatchString(t):
			fence = skFence.FindString(t)
			out = append(out, "fence@"+strconv.Itoa(ind))
		case skATX.MatchString(t):
			out = append(out, "h"+strconv.Itoa(len(skATX.FindStringSubmatch(t)[1])))
		case skRule.MatchString(t):
			out = append(out, "hr")
		case skSetext.MatchString(t) && i > 0 && strings.TrimSpace(lines[i-1]) != "":
			out = append(out, "setext")
		case skBullet.MatchString(t):
			out = append(out, "li@"+strconv.Itoa(ind))
		case skOrdered.MatchString(t):
			out = append(out, "ol@"+strconv.Itoa(ind))
		case strings.ContainsAny(t, "|:") && strings.Contains(t, "-") && skTable.MatchString(t):
			out = append(out, "table")
		case t[0] == '>':
			out = append(out, "quote")
		case skHTML.MatchString(t):
			out = append(out, "html")
		case skDef.MatchString(t):
			out = append(out, "definition")
		}
	}
	return out
}

func generateAll(t *testing.T, v string) map[string]string {
	t.Helper()
	c := hostileContext(v)
	out := map[string]string{}
	p, err := skills.ForProcess(hostilePattern(v), c, nil)
	if err != nil || len(p) != 1 {
		t.Fatalf("pattern: %d, %v", len(p), err)
	}
	out["pattern"] = p[0].Body
	s, err := skills.ForStandard(hostileStandard(v, "R"), c, nil)
	if err != nil || len(s) != 2 {
		t.Fatalf("standard: %d, %v", len(s), err)
	}
	out["standard"], out["review"] = s[0].Body, s[1].Body
	return out
}

func TestFieldsMakeNoStructure(t *testing.T) {
	plain := generateAll(t, "Plain words")
	for _, v := range hostileValues(t) {
		got := generateAll(t, v)
		for kind, body := range got {
			want, have := skeleton(plain[kind]), skeleton(body)
			if strings.Join(want, " ") != strings.Join(have, " ") {
				t.Errorf("the %s with %q in every field has another structure:\nwant %v\nhave %v\n%s", kind, v, want, have, body)
			}
		}
	}
	// the files the app's test renders: every hostile value at once, and plain words
	all := strings.Join(hostileValues(t), "\n")
	for name, v := range map[string]string{"hostile": all, "plain": "Plain words"} {
		for kind, body := range generateAll(t, v) {
			golden := filepath.Join("testdata", "hostile", name+"-"+kind+".md")
			if os.Getenv("PM_UPDATE_GOLDEN") != "" {
				if err := os.WriteFile(golden, []byte(body), 0o644); err != nil {
					t.Fatal(err)
				}
			}
			if want, err := os.ReadFile(golden); err != nil || string(want) != body {
				t.Errorf("the %s differs from %s (PM_UPDATE_GOLDEN=1 writes it)", kind, golden)
			}
		}
	}
}

// A code span or a fence the template puts around a field is longer than any run of backticks
// inside it; a heading's text cannot lose a closing run of #.
func TestDelimitersOutlastTheField(t *testing.T) {
	if got := skills.CodeSpan("a `b` ``c``"); got != "``` a `b` ``c`` ```" {
		t.Errorf("code span: %q", got)
	}
	if got := skills.CodeSpan("`x`"); got != "`` `x` ``" {
		t.Errorf("code span with a tick at its ends: %q", got)
	}
	if got := skills.Fenced("a\n````\nb"); got != "`````\na\n````\nb\n`````" {
		t.Errorf("fence: %q", got)
	}
	if got := skills.Heading("Ends with ##"); got != `Ends with \##` {
		t.Errorf("heading: %q", got)
	}
}

// Extra guidance is Markdown on purpose: its headings move under "## Extra guidance", the deeper
// ones follow at most to six, and a fence it leaves open is closed before the footer.
func TestExtraGuidanceStaysInItsSection(t *testing.T) {
	c := hostileContext("Plain words")
	extra := map[string]string{"process-hostile": "# My own top\n\ntext\n\n## Second\n\n###### Six deep\n\nSetext\n======\n\n```bash\nnever closed"}
	p, err := skills.ForProcess(hostilePattern("Plain words"), c, extra)
	if err != nil || len(p) != 1 {
		t.Fatalf("%d, %v", len(p), err)
	}
	body := p[0].Body
	i := strings.Index(body, "## Extra guidance\n")
	if i < 0 {
		t.Fatal("no extra guidance")
	}
	got := body[i:]
	want := "## Extra guidance\n\n### My own top\n\ntext\n\n#### Second\n\n###### Six deep\n\n### Setext\n\n```bash\nnever closed\n```\n"
	if got != want {
		t.Errorf("extra guidance:\n%q\nwant\n%q", got, want)
	}
}

// A row an author just opened and left empty (Add, a tip) writes no empty bullet into a skill or its
// preview: "How to comply" with one blank item is the same file as without it.
func TestAnEmptyRowWritesNoBullet(t *testing.T) {
	c := hostileContext("Plain words")
	with := func(items []string) string {
		var doc map[string]any
		_ = json.Unmarshal(hostileStandard("Plain words", "R"), &doc)
		req := doc["requirements"].([]any)[0].(map[string]any)
		req["guidance"] = items
		body, _ := json.Marshal(doc)
		s, err := skills.ForStandard(body, c, nil)
		if err != nil || len(s) != 2 {
			t.Fatalf("standard: %d, %v", len(s), err)
		}
		return s[0].Body
	}
	if a, b := with([]string{"Do it.", ""}), with([]string{"Do it."}); a != b {
		t.Fatalf("an empty row changed the file:\n%s\n---\n%s", a, b)
	}
	if a, b := with([]string{"  "}), with(nil); a != b {
		t.Fatalf("only an empty row changed the file:\n%s\n---\n%s", a, b)
	}
}
