package skills

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"

	"github.com/kubek80/process-manager/server/internal/docs"
)

// PreviewFile is one file the generator would write for a document as it is being edited: the
// skill workbench on the editing screen shows it. Nothing of it is stored.
type PreviewFile struct {
	ID      string `json:"id"`
	Kind    string `json:"kind"`
	Title   string `json:"title"`
	Path    string `json:"path"`
	Content string `json:"content"`
	// Extra is the stored extra guidance of this file, which the content already holds.
	Extra string `json:"extra"`
	// Published says whether people have this file now (an active skill); Same, whether the
	// preview says exactly what they have (then Content is that text, footer included).
	Published bool `json:"published"`
	Same      bool `json:"same"`
}

// Stored is what the preview may read of the document as it is stored: whether to read anything
// at all (false for a new document, and for a draft the caller may not see, which must look new)
// and the version a publication would give it.
type Stored struct {
	Read        bool
	NextVersion int
}

// Preview generates the files of a process or standard from a body that is not stored, as if it
// were published. It writes nothing: no skill, no version, no count. Other documents are named as
// the published skill names them (a draft by its id, a skill only when it is there). reason says,
// when nothing would be generated, why.
func (s *Store) Preview(ctx context.Context, d *docs.Store, kind, id string, body []byte, st Stored) (files []PreviewFile, reason string, err error) {
	var doc map[string]json.RawMessage
	if err := json.Unmarshal(body, &doc); err != nil {
		return nil, "", err
	}
	doc["status"] = json.RawMessage(`"active"`) // what it will be once published
	asPublished, err := json.Marshal(doc)
	if err != nil {
		return nil, "", err
	}
	c, err := NewContext(ctx, d)
	if err != nil {
		return nil, "", err
	}
	extra := map[string]string{}
	if st.Read {
		rows, err := s.Pool.Query(ctx, `select id, extra from skills where source_kind = $1 and source_id = $2`, kind, id)
		if err != nil {
			return nil, "", err
		}
		for rows.Next() {
			var sid, e string
			if err := rows.Scan(&sid, &e); err != nil {
				rows.Close()
				return nil, "", err
			}
			extra[sid] = e
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return nil, "", err
		}
	}
	var generated []Generated
	if kind == docs.Process {
		generated, err = ForProcess(asPublished, c, extra)
	} else {
		generated, err = ForStandard(asPublished, c, extra)
	}
	if err != nil {
		return nil, "", err
	}
	if len(generated) == 0 {
		if kind == docs.Process {
			return []PreviewFile{}, "A pattern becomes a skill once it has at least one step.", nil
		}
		return []PreviewFile{}, "A standard becomes a skill once it has at least one requirement.", nil
	}
	next := st.NextVersion
	if next < 1 {
		next = 1
	}
	files = []PreviewFile{}
	for _, g := range generated {
		f := PreviewFile{ID: g.ID, Kind: g.Kind, Title: g.Title, Path: Path(g.Kind, g.ID), Extra: extra[g.ID]}
		version, latest, latestContent := 0, "", ""
		if st.Read {
			var active bool
			err := s.Pool.QueryRow(ctx, `select s.active, v.version, v.content_hash, v.content from skills s join skill_versions v on v.skill_id = s.id
				where s.id = $1 order by v.version desc limit 1`, g.ID).Scan(&active, &version, &latest, &latestContent)
			if err != nil && !errors.Is(err, pgx.ErrNoRows) {
				return nil, "", err
			}
			f.Published = active
		}
		if f.Published && hash(g.Body+"\n"+FooterMark+footer) == latest {
			f.Same, f.Content = true, latestContent
		} else {
			// a preview is a preview wherever it goes (copied, pasted into a ticket): its footer never
			// reads like a published version's
			f.Content = g.Body + "\n---\n\n" + FooterMark + fmt.Sprintf(PreviewFooter, docs.KindWord(kind), id)
		}
		files = append(files, f)
	}
	return files, "", nil
}
