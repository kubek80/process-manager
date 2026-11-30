package httpapi

import (
	"fmt"
	"strings"
	"testing"

	"github.com/kubek80/process-manager/server/internal/docs"
)

// The skill workbench: POST /api/{processes|standards}/{id}/skill-preview answers what a document
// as edited would generate. It stores, counts and logs nothing, and is for exactly those who may
// work on the document's drafts; to anybody else a draft stays something that does not exist.

func previewPath(kind, id string) string {
	path := "processes"
	if kind == docs.Standard {
		path = "standards"
	}
	return "/api/" + path + "/" + id + "/skill-preview"
}

func previewFiles(t *testing.T, out map[string]any) []map[string]any {
	t.Helper()
	list, _ := out["files"].([]any)
	var files []map[string]any
	for _, f := range list {
		files = append(files, f.(map[string]any))
	}
	return files
}

func TestASkillPreviewFollowsTheEditAndStoresNothing(t *testing.T) {
	e := setup(t, nil)
	a := e.as(alex)
	before := e.fingerprint()

	// as stored: the same text people have now, footer and all
	status, out := a.do("POST", previewPath(docs.Process, gcp), e.body(docs.Process, gcp, "", ""))
	wantStatus(t, status, 200, out)
	files := previewFiles(t, out)
	stored, err := e.deps.Skills.Content(bg, "process-"+gcp, 0)
	must(t, err)
	if len(files) != 1 || files[0]["id"] != "process-"+gcp || files[0]["kind"] != "skill" || files[0]["path"] != ".claude/skills/process-"+gcp+"/SKILL.md" ||
		files[0]["published"] != true || files[0]["same"] != true || files[0]["content"] != stored || out["canEditExtra"] != true {
		t.Fatalf("as stored: %v", out)
	}

	// edited: the new words, said to differ, with the numbers a publication would give
	status, out = a.do("POST", previewPath(docs.Process, gcp), e.body(docs.Process, gcp, "Request a GCP project", "Request a Google Cloud project"))
	wantStatus(t, status, 200, out)
	files = previewFiles(t, out)
	doc := e.version(docs.Process, gcp)
	content, _ := files[0]["content"].(string)
	if files[0]["same"] != false || files[0]["published"] != true || !strings.Contains(content, "# Pattern: Request a Google Cloud project") ||
		!strings.Contains(content, fmt.Sprintf("from the pattern `%s`, version %d. This is version 2 of the generated text.", gcp, doc.Version+1)) ||
		!strings.HasPrefix(content, "---\nname: process-"+gcp+"\n") {
		t.Fatalf("edited: %v", files[0])
	}

	// a standard: its skill and its review agent
	status, out = e.as(dana).do("POST", previewPath(docs.Standard, logging), e.body(docs.Standard, logging, "", ""))
	wantStatus(t, status, 200, out)
	if files = previewFiles(t, out); len(files) != 2 || files[0]["kind"] != "skill" || files[1]["kind"] != "review-agent" || files[1]["same"] != true {
		t.Fatalf("standard: %v", out)
	}

	// nothing to generate yet: an empty list and the reason in a sentence
	status, out = a.do("POST", previewPath(docs.Process, gcp), strings.Replace(e.body(docs.Process, gcp, "", ""), `"steps": [`, `"steps": [], "oldSteps": [`, 1))
	wantStatus(t, status, 200, out)
	if len(previewFiles(t, out)) != 0 || out["reason"] != "A pattern becomes a skill once it has at least one step." {
		t.Fatalf("no steps: %v", out)
	}

	// nothing was stored, counted or logged: no skill version, no document version, no
	// activity, no download, nothing for the index
	after := e.fingerprint()
	for table, sum := range before {
		if table != "sessions" && after[table] != sum {
			t.Errorf("the preview changed the table %s", table)
		}
	}
}

func TestASkillPreviewHoldsTheExtraGuidance(t *testing.T) {
	e := setup(t, nil)
	a := e.as(alex)
	status, out := a.do("PUT", "/api/skills/process-"+gcp+"/extra", map[string]string{"extra": "Use the sandbox folder for tests."})
	wantStatus(t, status, 200, out)
	status, out = a.do("POST", previewPath(docs.Process, gcp), e.body(docs.Process, gcp, "Request a GCP project", "Request a Google Cloud project"))
	wantStatus(t, status, 200, out)
	f := previewFiles(t, out)[0]
	if f["extra"] != "Use the sandbox folder for tests." || !strings.Contains(f["content"].(string), "## Additional guidance\n\nUse the sandbox folder for tests.") {
		t.Fatalf("extra: %v", f)
	}
	// a member may draft and so preview it, but writes no guidance
	status, out = e.as(morgan).do("POST", previewPath(docs.Process, gcp), e.body(docs.Process, gcp, "", ""))
	wantStatus(t, status, 200, out)
	if out["canEditExtra"] != false {
		t.Fatalf("a member: %v", out)
	}
}

func TestASkillPreviewIsOnlyForWhoMayDraftIt(t *testing.T) {
	e := setup(t, nil)
	body := e.body(docs.Process, gcp, "", "")
	// the editors and the owners and members of its platform may draft it
	for _, who := range []string{alex, jordan, morgan, dana} {
		status, out := e.as(who).do("POST", previewPath(docs.Process, gcp), body)
		wantStatus(t, status, 200, out)
	}
	// a reader, and an owner of another practice, may not: for them it is not there to work on
	const refused = "Only those who may work on the drafts of this pattern can see the skill it would make."
	for _, who := range []string{sam, riley} {
		status, out := e.as(who).do("POST", previewPath(docs.Process, gcp), body)
		wantError(t, status, out, 403, refused)
	}
	// moving it where the person may not draft is refused like a draft save
	status, out := e.as(morgan).do("POST", previewPath(docs.Process, gcp), strings.Replace(body, `"platform": "google-cloud"`, `"platform": "github"`, 1))
	wantError(t, status, out, 403, refused)
	// signed out
	if status, _ := e.anonymous().do("POST", previewPath(docs.Process, gcp), body); status != 401 {
		t.Fatalf("signed out: %d", status)
	}
	// the body must be the document of this address
	status, out = e.as(alex).do("POST", previewPath(docs.Process, gcp), strings.Replace(body, `"id": "`+gcp+`"`, `"id": "another-one"`, 1))
	wantError(t, status, out, 400, "The id in the pattern must stay “"+gcp+"”.")
	status, out = e.as(alex).do("POST", previewPath(docs.Process, gcp), "not json")
	wantError(t, status, out, 400, "The pattern cannot be read: send it as it is on the editing screen.")
	status, out = e.as(alex).do("POST", previewPath(docs.Process, gcp), `{"id": "`+gcp+`", "steps": "not a list"}`)
	wantError(t, status, out, 400, "The pattern cannot be turned into a skill yet: it is not complete enough to be read.")
	// limited in size like a draft save
	big := strings.Replace(body, `"summary": "`, `"summary": "`+strings.Repeat("x", 1<<20), 1)
	if status, _ := e.as(alex).do("POST", previewPath(docs.Process, gcp), big); status != 413 {
		t.Fatalf("too large: %d", status)
	}
}

func TestASkillPreviewGivesNoDraftAway(t *testing.T) {
	e := setup(t, nil)
	const secret = "SECRET REORG OF TEAM X"
	const sub = "raise-servicenow-request" // owned by the service management team, platform servicenow
	status, out := e.as(alex).do("PUT", "/api/processes/"+sub, e.asDraft(docs.Process, sub, secret))
	wantStatus(t, status, 200, out)
	must(t, e.deps.Skills.SyncAll(bg, e.deps.Docs))
	if _, err := e.deps.Docs.Pool.Exec(bg, `update skills set extra = 'SECRET GUIDANCE' where id = $1`, "process-"+sub); err != nil {
		t.Fatal(err)
	}

	// riley may not see the draft: a preview of that id in riley's own practice answers exactly as
	// for an id that does not exist - nothing stored of the draft is read or said
	mine := strings.Replace(strings.Replace(e.asDraft(docs.Process, sub, "Riley's own"), `"platform": "servicenow",`, ``, 1), `"practice": "service-management"`, `"practice": "security"`, 1)
	r := e.as(riley)
	status, hidden := r.do("POST", previewPath(docs.Process, sub), mine)
	wantStatus(t, status, 200, hidden)
	status, fresh := r.do("POST", previewPath(docs.Process, "a-new-one"), strings.ReplaceAll(mine, `"id": "`+sub+`"`, `"id": "a-new-one"`))
	wantStatus(t, status, 200, fresh)
	h, f := previewFiles(t, hidden)[0], previewFiles(t, fresh)[0]
	text := fmt.Sprint(hidden)
	if strings.Contains(text, "SECRET") || h["published"] != false || h["same"] != false || h["extra"] != "" || hidden["canEditExtra"] != false ||
		f["published"] != false || strings.ReplaceAll(h["content"].(string), sub, "a-new-one") != f["content"] {
		t.Fatalf("the preview of a hidden draft differs from one of a new id:\n%v\n%v", hidden, fresh)
	}
	// somebody who may draft nothing there gets the same refusal for the draft and a new id
	status, a := e.as(sam).do("POST", previewPath(docs.Process, sub), mine)
	status2, b := e.as(sam).do("POST", previewPath(docs.Process, "a-new-one"), strings.ReplaceAll(mine, `"id": "`+sub+`"`, `"id": "a-new-one"`))
	if status != 403 || status2 != 403 || a["error"] != b["error"] {
		t.Fatalf("a reader: %d %v / %d %v", status, a, status2, b)
	}

	// the preview of another document names the draft as its published skill does: by its id
	status, out = e.as(alex).do("POST", previewPath(docs.Process, gcp), e.body(docs.Process, gcp, "", ""))
	wantStatus(t, status, 200, out)
	if c := previewFiles(t, out)[0]["content"].(string); strings.Contains(c, secret) || !strings.Contains(c, "“"+sub+"”") {
		t.Fatalf("the draft's title is given away:\n%s", c)
	}
}

func TestASkillPreviewChangesNothingWhileViewingAs(t *testing.T) {
	e := setup(t, nil)
	d := e.as(dana)
	d.viewAs(alex)
	status, out := d.do("POST", previewPath(docs.Process, gcp), e.body(docs.Process, gcp, "", ""))
	wantError(t, status, out, 403, "You are viewing the portal as Alex Editor, so nothing can be changed. Stop viewing first.")
}
