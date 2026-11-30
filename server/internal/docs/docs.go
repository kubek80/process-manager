// Package docs stores the content of the portal: processes, standards and the lists.
// Every save is a new version; nothing is ever overwritten without a trace.
package docs

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Kinds of document.
const (
	Process  = "process"
	Standard = "standard"
	Catalog  = "catalog"
	// CatalogID is the id of the single catalog document.
	CatalogID = "catalog"
)

var (
	// ErrInvalid marks input the caller must fix.
	ErrInvalid = errors.New("invalid")
	// ErrNotFound is returned when a document or version does not exist.
	ErrNotFound = errors.New("not found")

	idPattern = regexp.MustCompile(`^[a-z0-9]+(-[a-z0-9]+)*$`)
)

// ValidID reports whether id is a well-formed document id.
func ValidID(id string) bool { return len(id) <= 80 && idPattern.MatchString(id) }

// ValidKind reports whether kind is one this store holds.
func ValidKind(kind string) bool { return kind == Process || kind == Standard || kind == Catalog }

// Doc is the current version of a document.
type Doc struct {
	Kind      string
	ID        string
	Version   int
	Body      json.RawMessage
	UpdatedAt time.Time
	UpdatedBy string
	// CreatedAt is when the document was added: when its first version was saved (since it was
	// last deleted, if it ever was).
	CreatedAt time.Time
	// ChangesBy, on a version a save just stored: whoever saved the changes it published last,
	// when that is not who saved the version (see Version.ChangesBy); "" otherwise.
	ChangesBy string
	// ChangesByName: their name, where the working draft kept it ("" otherwise).
	ChangesByName string
}

// Version describes one saved version.
type Version struct {
	Version int       `json:"version"`
	SavedAt time.Time `json:"savedAt"`
	SavedBy string    `json:"savedBy"`
	// SavedByName is the name of whoever saved it, where the portal knows it (filled in by the
	// API, not stored with the version).
	SavedByName string `json:"savedByName,omitempty"`
	Note        string `json:"note"` // what changed, in the words of whoever saved it
	Deleted     bool   `json:"deleted"`
	// ChangesBy: a version that published changes somebody else saved last names that person
	// (whoever saved the working draft last, or the never-published version it made visible);
	// SavedBy is the publisher. ChangesByName: the name the working draft kept, else filled in
	// by the API where the portal knows it.
	ChangesBy     string `json:"changesBy,omitempty"`
	ChangesByName string `json:"changesByName,omitempty"`
	// What the document belonged to and its status in this version: who may see it follows
	// from them (a version that was a draft stays with the people who work on the document).
	Owner    string `json:"-"`
	Platform string `json:"-"`
	Practice string `json:"-"`
	Status   string `json:"status,omitempty"` // what readers saw: "active" (published), "deprecated", "draft"
}

// Storable reports whether text can be stored: the database refuses a NUL character and
// anything that is not valid UTF-8.
func Storable(text string) bool { return utf8.ValidString(text) && !strings.ContainsRune(text, 0) }

// Conflict is returned when a change was made from a version that is no longer the current
// one: somebody else saved (or deleted) in between. Current is the zero Doc when the document
// does not exist.
type Conflict struct {
	Current Doc
	Exists  bool
}

func (c *Conflict) Error() string {
	if !c.Exists {
		return "the document no longer exists"
	}
	return fmt.Sprintf("the document was changed in the meantime: it is now at version %d", c.Current.Version)
}

// MaxNote is the longest note kept with a version.
const MaxNote = 300

// Change is one save.
type Change struct {
	Kind, ID string
	Body     []byte
	By       string // email of whoever saves
	Note     string // what changed; optional
	// Base is the version the change was made from. nil skips the check (imports); 0 means
	// "I am creating this": the save is refused when the document already exists.
	Base *int
	// Check runs under the lock with the stored document (nil when there is none), before
	// anything is written: the place for rights that depend on the stored owner.
	Check func(current *Doc) error
	// After runs in the same transaction when a new version was written.
	After func(ctx context.Context, tx pgx.Tx, saved Doc) error
	// Drafts says what happens when the document has a working draft (see DraftRule).
	Drafts DraftRule
	// Revision is the revision of the working draft that is published or replaced (Drafts:
	// PublishDraft, ReplaceDraft).
	Revision int
	// Log is kept for the callers; nothing is logged by a save at the moment.
	Log *slog.Logger
	// DraftDropped runs in the same transaction when a save from a working draft (PublishDraft,
	// ReplaceDraft) removed the draft but stored no version, the body being the stored one: the
	// place to record that the draft is gone.
	DraftDropped func(ctx context.Context, tx pgx.Tx, dropped WorkingDraft) error
}

// Removal is one delete.
type Removal struct {
	Kind, ID string
	By       string
	Base     *int
	Check    func(current *Doc) error
	After    func(ctx context.Context, tx pgx.Tx) error
}

// lock serialises every change to one document, including creating it: without it two first
// saves of the same id race for version 1.
func lock(ctx context.Context, tx pgx.Tx, kind, id string) error {
	_, err := tx.Exec(ctx, `select pg_advisory_xact_lock(hashtextextended($1, 7461))`, kind+"/"+id)
	return err
}

func current(ctx context.Context, tx pgx.Tx, kind, id string) (*Doc, error) {
	d := Doc{}
	err := tx.QueryRow(ctx, `select kind, id, version, body, updated_at, updated_by, created_at from documents where kind = $1 and id = $2`, kind, id).
		Scan(&d.Kind, &d.ID, &d.Version, &d.Body, &d.UpdatedAt, &d.UpdatedBy, &d.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &d, nil
}

func checkBase(base *int, cur *Doc) error {
	if base == nil {
		return nil
	}
	have := 0
	if cur != nil {
		have = cur.Version
	}
	if *base == have {
		return nil
	}
	if cur == nil {
		return &Conflict{}
	}
	return &Conflict{Current: *cur, Exists: true}
}

type Store struct {
	Pool *pgxpool.Pool
	// Log is told what an import does to working drafts; nil: the default logger.
	Log *slog.Logger
	// Prepare converts a file of an earlier shape before it is imported (the lists in which teams
	// name a tribe: upgrade.PillarsFromTribes); nil: files are imported as they are.
	Prepare func(kind string, body []byte) ([]byte, error)
}

// Pretty re-indents JSON without changing the order of the keys.
func Pretty(body []byte) ([]byte, error) {
	var buf bytes.Buffer
	if err := json.Indent(&buf, bytes.TrimSpace(body), "", "  "); err != nil {
		return nil, fmt.Errorf("%w: not valid JSON: %v", ErrInvalid, err)
	}
	return buf.Bytes(), nil
}

// List returns the current documents of one kind, ordered by id.
func (s *Store) List(ctx context.Context, kind string) ([]Doc, error) {
	rows, err := s.Pool.Query(ctx, `select kind, id, version, body, updated_at, updated_by, created_at from documents where kind = $1 order by id`, kind)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Doc{}
	for rows.Next() {
		var d Doc
		if err := rows.Scan(&d.Kind, &d.ID, &d.Version, &d.Body, &d.UpdatedAt, &d.UpdatedBy, &d.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, d)
	}
	return out, rows.Err()
}

// Get returns one document.
func (s *Store) Get(ctx context.Context, kind, id string) (Doc, error) {
	var d Doc
	err := s.Pool.QueryRow(ctx, `select kind, id, version, body, updated_at, updated_by, created_at from documents where kind = $1 and id = $2`, kind, id).
		Scan(&d.Kind, &d.ID, &d.Version, &d.Body, &d.UpdatedAt, &d.UpdatedBy, &d.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return d, ErrNotFound
	}
	return d, err
}

// Put saves a document as a new version without checking what it was based on. See Save.
// A working draft of the document is kept (see KeepDraft).
func (s *Store) Put(ctx context.Context, kind, id string, body []byte, by string) (Doc, bool, error) {
	return s.Save(ctx, Change{Kind: kind, ID: id, Body: body, By: by, Log: s.Log})
}

// Save stores a document as a new version. The body must be a JSON object; except for the
// catalog its "id" must equal the id. Saving an unchanged body creates no version
// (changed=false). A *Conflict is returned when c.Base is not the current version.
func (s *Store) Save(ctx context.Context, c Change) (doc Doc, changed bool, err error) {
	err = pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		doc, changed, err = SaveIn(ctx, tx, c)
		return err
	})
	if err != nil {
		return Doc{}, false, err
	}
	return doc, changed, nil
}

// SaveIn is Save inside a transaction of the caller, for changes that must go together with
// others (converting an older database).
func SaveIn(ctx context.Context, tx pgx.Tx, c Change) (doc Doc, changed bool, err error) {
	kind, id := c.Kind, c.ID
	if !ValidKind(kind) || !ValidID(id) || (kind == Catalog && id != CatalogID) {
		return doc, false, fmt.Errorf("%w: id %q", ErrInvalid, id)
	}
	var head struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal(c.Body, &head); err != nil {
		return doc, false, fmt.Errorf("%w: not a JSON object: %v", ErrInvalid, err)
	}
	if kind != Catalog && head.ID != id {
		return doc, false, fmt.Errorf("%w: the id in the document (%q) must match the address (%q)", ErrInvalid, head.ID, id)
	}
	if !utf8.Valid(c.Body) {
		return doc, false, fmt.Errorf("%w: the document contains characters that are not valid text", ErrInvalid)
	}
	pretty, err := Pretty(c.Body)
	if err != nil {
		return doc, false, err
	}
	if !Storable(c.Note) {
		return doc, false, fmt.Errorf("%w: the note contains characters that are not valid text", ErrInvalid)
	}
	note := strings.TrimSpace(c.Note)
	if r := []rune(note); len(r) > MaxNote {
		note = string(r[:MaxNote])
	}
	if err := lock(ctx, tx, kind, id); err != nil {
		return doc, false, err
	}
	cur, err := current(ctx, tx, kind, id)
	if err != nil {
		return doc, false, err
	}
	if c.Check != nil {
		if err := c.Check(cur); err != nil {
			return doc, false, err
		}
	}
	// a draft that was published or discarded by someone else in the meantime is said first:
	// that, rather than a newer version, is what the person needs to know
	var draft *WorkingDraft
	if c.Drafts != KeepDraft && cur != nil {
		if draft, err = draftIn(ctx, tx, kind, id); err != nil {
			return doc, false, err
		}
	}
	fromDraft := c.Drafts == PublishDraft || c.Drafts == ReplaceDraft
	if fromDraft && cur == nil {
		return doc, false, &Conflict{} // deleted, with its working draft
	}
	// the published document's changes are published, never saved over it
	if c.Drafts == ReplaceDraft && Published(cur.Body) {
		return doc, false, ErrPublished
	}
	if c.Drafts == ReplaceDraft && draft == nil && c.Base != nil && *c.Base != cur.Version {
		// somebody saved it as the document itself meanwhile (perhaps in another window): that is
		// what the person is told, with who and which version
		return doc, false, &Conflict{Current: *cur, Exists: true}
	}
	if fromDraft && (draft == nil || draft.Revision != c.Revision) {
		return doc, false, &DraftConflict{Current: draft, Discarded: draft == nil && c.Drafts == ReplaceDraft}
	}
	if err := checkBase(c.Base, cur); err != nil {
		return doc, false, err
	}
	switch {
	case c.Drafts == RefuseIfDraft && draft != nil:
		return doc, false, &DraftPending{Draft: *draft, Status: StatusOf(cur.Body), NewStatus: StatusOf(pretty)}
	case fromDraft:
		if _, err := tx.Exec(ctx, `delete from working_drafts where kind = $1 and id = $2`, kind, id); err != nil {
			return doc, false, err
		}
	}
	if cur != nil && bytes.Equal(cur.Body, pretty) {
		if fromDraft && c.DraftDropped != nil {
			if err := c.DraftDropped(ctx, tx, *draft); err != nil {
				return doc, false, err
			}
		}
		return *cur, false, nil
	}
	// whose changes a person's save makes visible to readers, when somebody else saved them last:
	// a working draft it publishes or stores, or the never-published version it publishes
	changesBy, changesByName := "", ""
	if c.Drafts != KeepDraft {
		switch {
		case fromDraft && draft != nil:
			changesBy, changesByName = draft.UpdatedBy, draft.UpdatedByName
		case cur != nil && StatusOf(cur.Body) == "draft" && StatusOf(pretty) != "draft":
			changesBy = cur.UpdatedBy
		}
		if !strings.Contains(changesBy, "@") || strings.EqualFold(strings.TrimSpace(changesBy), strings.TrimSpace(c.By)) {
			changesBy, changesByName = "", ""
		}
	}
	// continue the numbering even if the document was deleted in between
	var next int
	if err := tx.QueryRow(ctx, `select coalesce(max(version), 0) + 1 from document_versions where kind = $1 and id = $2`, kind, id).Scan(&next); err != nil {
		return doc, false, err
	}
	err = tx.QueryRow(ctx, `insert into documents (kind, id, version, body, updated_by) values ($1, $2, $3, $4, $5)
		on conflict (kind, id) do update set version = excluded.version, body = excluded.body, updated_by = excluded.updated_by, updated_at = now()
		returning kind, id, version, body, updated_at, updated_by, created_at`, kind, id, next, pretty, c.By).
		Scan(&doc.Kind, &doc.ID, &doc.Version, &doc.Body, &doc.UpdatedAt, &doc.UpdatedBy, &doc.CreatedAt)
	if err != nil {
		return doc, false, err
	}
	if _, err := tx.Exec(ctx, `insert into document_versions (kind, id, version, body, saved_by, note, changes_by, changes_by_name) values ($1, $2, $3, $4, $5, $6, $7, $8)`,
		kind, id, next, pretty, c.By, note, changesBy, changesByName); err != nil {
		return doc, false, err
	}
	doc.ChangesBy, doc.ChangesByName = changesBy, changesByName
	if c.After != nil {
		if err := c.After(ctx, tx, doc); err != nil {
			return doc, false, err
		}
	}
	return doc, true, nil
}

// Delete removes a document and records the deletion in its history. See Remove.
func (s *Store) Delete(ctx context.Context, kind, id, by string) error {
	return s.Remove(ctx, Removal{Kind: kind, ID: id, By: by})
}

// Remove deletes a document and records the deletion in its history.
func (s *Store) Remove(ctx context.Context, r Removal) error {
	return pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		if err := lock(ctx, tx, r.Kind, r.ID); err != nil {
			return err
		}
		cur, err := current(ctx, tx, r.Kind, r.ID)
		if err != nil {
			return err
		}
		if cur == nil {
			return ErrNotFound
		}
		if r.Check != nil {
			if err := r.Check(cur); err != nil {
				return err
			}
		}
		if err := checkBase(r.Base, cur); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `delete from documents where kind = $1 and id = $2`, r.Kind, r.ID); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `insert into document_versions (kind, id, version, body, saved_by)
			select $1, $2, coalesce(max(version), 0) + 1, null, $3 from document_versions where kind = $1 and id = $2`, r.Kind, r.ID, r.By); err != nil {
			return err
		}
		if r.After != nil {
			return r.After(ctx, tx)
		}
		return nil
	})
}

// History lists the versions of a document, newest first.
func (s *Store) History(ctx context.Context, kind, id string) ([]Version, error) {
	rows, err := s.Pool.Query(ctx, `select version, saved_at, saved_by, note, changes_by, changes_by_name, body is null, coalesce(body->>'owner', ''),
		coalesce(body->>'platform', ''), coalesce(body->>'practice', ''), coalesce(body->>'status', '')
		from document_versions where kind = $1 and id = $2 order by version desc`, kind, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Version{}
	for rows.Next() {
		var v Version
		if err := rows.Scan(&v.Version, &v.SavedAt, &v.SavedBy, &v.Note, &v.ChangesBy, &v.ChangesByName, &v.Deleted, &v.Owner, &v.Platform, &v.Practice, &v.Status); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

// Published says when each document of one kind was first published, by id: the time of its
// first stored version (since it was last deleted, if it ever was) whose status is not "draft",
// the first one readers could see. A document never published is not in the map. One query for
// a list.
func (s *Store) Published(ctx context.Context, kind string) (map[string]time.Time, error) {
	rows, err := s.Pool.Query(ctx, `select v.id, min(v.saved_at) from document_versions v
		where v.kind = $1 and v.body is not null and coalesce(v.body->>'status', '') <> 'draft'
		and v.version > coalesce((select max(d.version) from document_versions d
			where d.kind = v.kind and d.id = v.id and d.body is null), 0)
		group by v.id`, kind)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]time.Time{}
	for rows.Next() {
		var id string
		var at time.Time
		if err := rows.Scan(&id, &at); err != nil {
			return nil, err
		}
		out[id] = at
	}
	return out, rows.Err()
}

// LastDeletion returns the version that records the most recent deletion of a document, or 0
// when it was never deleted.
func (s *Store) LastDeletion(ctx context.Context, kind, id string) (int, error) {
	var n int
	err := s.Pool.QueryRow(ctx, `select coalesce(max(version), 0) from document_versions where kind = $1 and id = $2 and body is null`, kind, id).Scan(&n)
	return n, err
}

// Deletion is the most recent deletion of a document: who deleted it and when, and the body of
// its last version before that.
type Deletion struct {
	By   string
	At   time.Time
	Last json.RawMessage
}

// LastDeleted returns the most recent deletion of a document that does not exist now, when seen
// is a version of what was deleted (one saved after any earlier deletion): somebody who was
// working on that version is told who deleted it. ErrNotFound otherwise - also when it was never
// deleted, exists again, or seen is 0 or a version of something deleted before.
func (s *Store) LastDeleted(ctx context.Context, kind, id string, seen int) (Deletion, error) {
	var d Deletion
	err := s.Pool.QueryRow(ctx, `select v.saved_by, v.saved_at, (select p.body from document_versions p
			where p.kind = v.kind and p.id = v.id and p.version < v.version and p.body is not null order by p.version desc limit 1)
		from document_versions v
		where v.kind = $1 and v.id = $2 and v.body is null and $3 > 0 and $3 < v.version
			and not exists (select 1 from documents d where d.kind = $1 and d.id = $2)
			and exists (select 1 from document_versions x where x.kind = $1 and x.id = $2 and x.version = $3 and x.body is not null)
			and not exists (select 1 from document_versions x where x.kind = $1 and x.id = $2 and x.body is null and x.version > $3 and x.version < v.version)
			and v.version = (select max(m.version) from document_versions m where m.kind = $1 and m.id = $2)`, kind, id, seen).Scan(&d.By, &d.At, &d.Last)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && d.Last == nil) {
		return Deletion{}, ErrNotFound
	}
	return d, err
}

// VersionBody returns the body of one saved version.
func (s *Store) VersionBody(ctx context.Context, kind, id string, version int) (json.RawMessage, error) {
	var body []byte
	err := s.Pool.QueryRow(ctx, `select body from document_versions where kind = $1 and id = $2 and version = $3`, kind, id, version).Scan(&body)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && body == nil) {
		return nil, ErrNotFound
	}
	return body, err
}

// CountKind returns how many documents of one kind exist.
func (s *Store) CountKind(ctx context.Context, kind string) (int, error) {
	var n int
	err := s.Pool.QueryRow(ctx, `select count(*) from documents where kind = $1`, kind).Scan(&n)
	return n, err
}

// Count returns how many documents exist; zero means the database has never been filled.
func (s *Store) Count(ctx context.Context) (int, error) {
	var n int
	err := s.Pool.QueryRow(ctx, `select count(*) from documents`).Scan(&n)
	return n, err
}

// folders maps the kinds to their folder in an import or export directory.
var folders = map[string]string{Process: "processes", Standard: "standards"}

// ImportDir loads processes/*.json, standards/*.json and catalog/catalog.json from dir.
// It returns how many documents were added or changed. Files that validate refuses (nil: no
// check) are reported and skipped; nothing is deleted.
func (s *Store) ImportDir(ctx context.Context, dir, by string, validate func(kind string, body []byte) error) (changed int, problems []string, err error) {
	put := func(kind, id, file string) {
		data, readErr := os.ReadFile(file)
		if readErr != nil {
			problems = append(problems, fmt.Sprintf("%s: %v", file, readErr))
			return
		}
		if s.Prepare != nil {
			converted, err := s.Prepare(kind, data)
			if err != nil {
				problems = append(problems, fmt.Sprintf("%s: %v", file, err))
				return
			}
			data = converted
		}
		if validate != nil {
			if err := validate(kind, data); err != nil {
				problems = append(problems, fmt.Sprintf("%s: %v", file, err))
				return
			}
		}
		_, did, putErr := s.Put(ctx, kind, id, data, by)
		if putErr != nil {
			problems = append(problems, fmt.Sprintf("%s: %v", file, putErr))
			return
		}
		if did {
			changed++
			// unpublished changes stay; publishing them later shows that the document moved on
			var by string
			if s.Pool.QueryRow(ctx, `select updated_by from working_drafts where kind = $1 and id = $2`, kind, id).Scan(&by) == nil {
				log := s.Log
				if log == nil {
					log = slog.Default()
				}
				log.Info("imported over a document that has unpublished changes: they are kept, and whoever publishes them is told that the document changed in the meantime",
					"kind", kind, "id", id, "lastSavedBy", by)
			}
		}
	}
	if file := filepath.Join(dir, "catalog", "catalog.json"); exists(file) {
		put(Catalog, CatalogID, file)
	}
	for _, kind := range []string{Process, Standard} {
		entries, readErr := os.ReadDir(filepath.Join(dir, folders[kind]))
		if readErr != nil {
			continue // a missing folder just means there is nothing of that kind
		}
		for _, e := range entries {
			if e.IsDir() || !strings.HasSuffix(e.Name(), ".json") {
				continue
			}
			put(kind, strings.TrimSuffix(e.Name(), ".json"), filepath.Join(dir, folders[kind], e.Name()))
		}
	}
	return changed, problems, nil
}

func exists(path string) bool {
	_, err := os.Stat(path)
	return err == nil
}

// ExportDir writes every document to dir in the layout ImportDir reads: a backup that can be
// committed to git. Files of documents that no longer exist are removed.
func (s *Store) ExportDir(ctx context.Context, dir string) (int, error) {
	n := 0
	write := func(path string, body []byte) error {
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			return err
		}
		n++
		return os.WriteFile(path, append(bytes.TrimSpace(body), '\n'), 0o644)
	}
	if cat, err := s.Get(ctx, Catalog, CatalogID); err == nil {
		if err := write(filepath.Join(dir, "catalog", "catalog.json"), cat.Body); err != nil {
			return n, err
		}
	} else if !errors.Is(err, ErrNotFound) {
		return n, err
	}
	for _, kind := range []string{Process, Standard} {
		list, err := s.List(ctx, kind)
		if err != nil {
			return n, err
		}
		keep := map[string]bool{}
		for _, d := range list {
			keep[d.ID+".json"] = true
			if err := write(filepath.Join(dir, folders[kind], d.ID+".json"), d.Body); err != nil {
				return n, err
			}
		}
		entries, _ := os.ReadDir(filepath.Join(dir, folders[kind]))
		for _, e := range entries {
			if !e.IsDir() && strings.HasSuffix(e.Name(), ".json") && !keep[e.Name()] {
				if err := os.Remove(filepath.Join(dir, folders[kind], e.Name())); err != nil {
					return n, err
				}
			}
		}
	}
	return n, nil
}

// ---------- reading documents

// Target is what feedback and permissions need to know about a process or a standard.
type Target struct {
	Kind     string
	ID       string
	Title    string
	Owner    string            // team id
	Platform string            // platform id
	Practice string            // practice id
	Status   string            // "" counts as active
	Items    map[string]string // step or requirement id -> fingerprint of its content
	Titles   map[string]string // step or requirement id -> title
}

// TargetOf reads a process or standard. ok is false for anything else or unparsable bodies.
func TargetOf(d Doc) (Target, bool) {
	if d.Kind != Process && d.Kind != Standard {
		return Target{}, false
	}
	var p struct {
		Title        string            `json:"title"`
		Owner        string            `json:"owner"`
		Platform     string            `json:"platform"`
		Practice     string            `json:"practice"`
		Status       string            `json:"status"`
		Steps        []json.RawMessage `json:"steps"`
		Requirements []json.RawMessage `json:"requirements"`
	}
	if json.Unmarshal(d.Body, &p) != nil {
		return Target{}, false
	}
	t := Target{Kind: d.Kind, ID: d.ID, Title: p.Title, Owner: p.Owner, Platform: p.Platform, Practice: p.Practice, Status: p.Status, Items: map[string]string{}, Titles: map[string]string{}}
	items := p.Steps
	if d.Kind == Standard {
		items = p.Requirements
	}
	for _, raw := range items {
		var item map[string]any
		if json.Unmarshal(raw, &item) != nil {
			continue
		}
		id, _ := item["id"].(string)
		if id == "" {
			continue
		}
		t.Items[id] = Fingerprint(item)
		t.Titles[id], _ = item["title"].(string)
	}
	return t, true
}

// Fingerprint changes whenever anything in the value changes. encoding/json sorts map keys,
// so formatting and key order do not affect it.
func Fingerprint(v any) string {
	canonical, _ := json.Marshal(v)
	sum := sha256.Sum256(canonical)
	return hex.EncodeToString(sum[:8])
}

// KindWord is what a kind is called in a sentence for people and agents: the kind "process" is a
// pattern (the data, the API and the activity's actions keep "process").
func KindWord(kind string) string {
	if kind == Process {
		return "pattern"
	}
	return kind
}

// Named is an entry of one of the lists.
type Named struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Contact string `json:"contact,omitempty"`
	// Contacts: how to reach a team, platform or practice, each way on its own.
	Contacts    *Contacts `json:"contacts,omitempty"`
	URL         string    `json:"url,omitempty"`
	Description string    `json:"description,omitempty"`
	// Symbol: the picture of a path (greenfield's sprout, the paved path's road…); empty for a
	// neutral mark and for the other lists.
	Symbol string `json:"symbol,omitempty"`
	// AlsoCalled: the other names of a path ("golden path"), an architecture pattern ("EDA") or
	// a service ("DNS change"), found by the search.
	AlsoCalled []string `json:"alsoCalled,omitempty"`
	// Pillar: the pillar a team is part of; Tribe: the tribe a pillar is part of; Domain: the
	// domain a tribe is part of. All optional.
	Pillar string `json:"pillar,omitempty"`
	Tribe  string `json:"tribe,omitempty"`
	Domain string `json:"domain,omitempty"`
	// A service: Summary, one or two plain sentences; Team, the team that performs it; Form, the
	// request form people request it through, with FormLabel the words of its button. Its
	// Description is rich text (package richtext), not plain words as in the other lists.
	Summary   string `json:"summary,omitempty"`
	Team      string `json:"team,omitempty"`
	Form      string `json:"form,omitempty"`
	FormLabel string `json:"formLabel,omitempty"`
}

// DefaultFormLabel is the words of a service's button when it names none.
const DefaultFormLabel = "Request this service"

// FormWords is the words of a service's button.
func (n Named) FormWords() string {
	if strings.TrimSpace(n.FormLabel) != "" {
		return n.FormLabel
	}
	return DefaultFormLabel
}

// Contacts is how to reach a team, platform or practice (schema/catalog.schema.json): every
// link is http:// or https:// only.
type Contacts struct {
	Email      string `json:"email,omitempty"`
	Slack      string `json:"slack,omitempty"`
	SlackURL   string `json:"slackUrl,omitempty"`
	Chat       string `json:"chat,omitempty"`
	ChatURL    string `json:"chatUrl,omitempty"`
	Confluence string `json:"confluence,omitempty"`
	Page       string `json:"page,omitempty"`
	Form       string `json:"form,omitempty"`
}

// Empty reports whether no way to reach them is given.
func (c *Contacts) Empty() bool { return c == nil || *c == Contacts{} }

// Lists is the catalog document. A list that is missing is empty.
type Lists struct {
	Tiers        []Named `json:"tiers"`
	Paths        []Named `json:"paths"`
	Environments []Named `json:"environments"`
	Languages    []Named `json:"languages"`
	Teams        []Named `json:"teams"`
	Practices    []Named `json:"practices"`
	Platforms    []Named `json:"platforms"`
	Categories   []Named `json:"categories"`
	Tools        []Named `json:"tools"`
	// Patterns: the architecture patterns documents are tagged with; missing in lists that never
	// had any, which is an empty list (nothing is added for them).
	Patterns []Named `json:"patterns"`
	// Pillars group teams, Tribes group pillars and Domains group tribes, all optional; missing
	// lists are empty.
	Pillars []Named `json:"pillars"`
	Tribes  []Named `json:"tribes"`
	Domains []Named `json:"domains"`
	// Services: what teams do for others on request; missing in lists that never had any, which
	// is an empty list (nothing is added for them).
	Services []Named `json:"services"`
}

// EmptyCatalog is served before any lists exist.
const EmptyCatalog = `{"tiers":[],"paths":[],"environments":[],"languages":[],"teams":[],"practices":[],"platforms":[],"categories":[],"tools":[],"patterns":[],"pillars":[],"tribes":[],"domains":[],"services":[]}`

// Lists returns the catalog. A missing catalog is empty, not an error.
func (s *Store) Lists(ctx context.Context) (Lists, error) {
	var l Lists
	d, err := s.Get(ctx, Catalog, CatalogID)
	if errors.Is(err, ErrNotFound) {
		return l, nil
	}
	if err != nil {
		return l, err
	}
	return l, json.Unmarshal(d.Body, &l)
}

// Name looks an id up in a list and falls back to the id itself.
func Name(list []Named, id string) string {
	for _, n := range list {
		if n.ID == id {
			return n.Name
		}
	}
	return id
}

// Names resolves several ids, keeping their order.
func Names(list []Named, ids []string) []string {
	out := make([]string, 0, len(ids))
	for _, id := range ids {
		out = append(out, Name(list, id))
	}
	return out
}

func find(list []Named, id string) (Named, bool) {
	for _, n := range list {
		if n.ID == id {
			return n, true
		}
	}
	return Named{}, false
}

// Team finds a team.
func (l Lists) Team(id string) (Named, bool) { return find(l.Teams, id) }

// Platform finds a platform.
func (l Lists) Platform(id string) (Named, bool) { return find(l.Platforms, id) }

// Practice finds a practice.
func (l Lists) Practice(id string) (Named, bool) { return find(l.Practices, id) }

// Service finds a service.
func (l Lists) Service(id string) (Named, bool) { return find(l.Services, id) }

// Category finds a category.
func (l Lists) Category(id string) (Named, bool) { return find(l.Categories, id) }

// ByKey returns one list by its key in the document ("teams", "platforms", ...).
func (l Lists) ByKey(key string) []Named {
	switch key {
	case "tiers":
		return l.Tiers
	case "paths":
		return l.Paths
	case "environments":
		return l.Environments
	case "languages":
		return l.Languages
	case "teams":
		return l.Teams
	case "practices":
		return l.Practices
	case "platforms":
		return l.Platforms
	case "categories":
		return l.Categories
	case "tools":
		return l.Tools
	case "patterns":
		return l.Patterns
	case "pillars":
		return l.Pillars
	case "tribes":
		return l.Tribes
	case "domains":
		return l.Domains
	case "services":
		return l.Services
	}
	return nil
}
