package httpapi

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"

	"github.com/kubek80/process-manager/server/internal/docs"
	"github.com/kubek80/process-manager/server/internal/skills"
)

// previewSkill answers the files a process or standard would generate as it is on the editing
// screen now, for the skill workbench (POST /api/{processes|standards}/{id}/skill-preview, the
// document as edited in the body). It stores nothing, makes no version, counts nothing, writes no
// activity and indexes nothing. It is for exactly those who may work on the drafts of the
// document; a draft somebody may not see is, for them, a new document: nothing stored of it is
// read, and the answer is the one for an id that does not exist. See docs/backend.md.
func (a *api) previewSkill(kind string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		if !docs.ValidID(id) {
			notThere(w)
			return
		}
		body, err := io.ReadAll(r.Body)
		if err != nil {
			a.fail(w, r, err)
			return
		}
		var head struct {
			ID *string `json:"id"`
		}
		if json.Unmarshal(body, &head) != nil || head.ID == nil {
			writeError(w, 400, "The "+word[kind]+" cannot be read: send it as it is on the editing screen.")
			return
		}
		if *head.ID != id {
			writeError(w, 400, "The id in the "+word[kind]+" must stay “"+id+"”.")
			return
		}
		s := who(r)
		cur, err := a.Docs.Get(r.Context(), kind, id)
		if err != nil && !errors.Is(err, docs.ErrNotFound) {
			a.fail(w, r, err)
			return
		}
		// a draft the caller may not see is, for them, something that does not exist
		stored := err == nil && canSee(s, kind, cur.Body)
		// one refusal for every case, in the workbench's own words (nothing is being saved): the
		// same for a document they see, a draft they may not see and an id that does not exist
		if (stored && !s.CanDraft(kind, belongsOf(cur.Body))) || !s.CanDraft(kind, belongsOf(body)) {
			writeError(w, 403, "Only those who may work on the drafts of this "+word[kind]+" can see the skill it would make.")
			return
		}
		st := skills.Stored{Read: stored, NextVersion: 1}
		if stored {
			st.NextVersion = cur.Version + 1
		}
		files, reason, err := a.Skills.Preview(r.Context(), a.Docs, kind, id, body, st)
		if err != nil {
			writeError(w, 400, "The "+word[kind]+" cannot be turned into a skill yet: it is not complete enough to be read.")
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		writeJSON(w, 200, map[string]any{
			"files":  files,
			"reason": reason,
			// extra guidance is written with PUT /api/skills/{id}/extra, by whoever may edit the
			// published document, once it has a skill
			"canEditExtra": stored && s.CanEdit(kind, belongsOf(cur.Body)),
		})
	}
}
