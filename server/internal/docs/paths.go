package docs

import (
	"fmt"
	"strings"
)

// PathNames names the paths a document is for, in the order it gives them, each with its other
// names (the entry's "alsoCalled"): "Greenfield, Paved path (also called golden path, paved
// road)". An id that is not in the list is named by its id. Empty when it names none. The
// architecture patterns a document is tagged with are named the same way (PatternNames).
func PathNames(list []Named, ids []string) string {
	out := make([]string, 0, len(ids))
	for _, id := range ids {
		n, ok := find(list, id)
		if !ok {
			out = append(out, id)
			continue
		}
		name := n.Name
		if also := OtherNames(n); len(also) > 0 {
			name += " (also called " + strings.Join(also, ", ") + ")"
		}
		out = append(out, name)
	}
	return strings.Join(out, ", ")
}

// PatternNames names the architecture patterns a document is tagged with, as PathNames names
// the paths: "Event-driven (also called event-based, EDA), Microservices".
func PatternNames(list []Named, ids []string) string { return PathNames(list, ids) }

// OtherNames are the other names of an entry of the paths, the architecture patterns or the services, trimmed, without empty ones.
func OtherNames(n Named) []string {
	var out []string
	for _, a := range n.AlsoCalled {
		if a = strings.TrimSpace(a); a != "" {
			out = append(out, a)
		}
	}
	return out
}

// otherNameClashes: an other name of a path belongs to one path only, and is no other path's
// name, whatever its case, so that a search or an agent can tell which path is meant. In the
// app's words (otherNameClashes in src/lib/paths.ts).
func otherNameClashes(paths []Named) []string {
	return nameClashes("paths", "path", "paths", paths, false)
}

// otherPatternNameClashes: the same for the architecture patterns (patternNameClashes in
// src/lib/patterns.ts).
func otherPatternNameClashes(patterns []Named) []string {
	return nameClashes("patterns", "architecture", "architectures", patterns, true)
}

// otherServiceNameClashes: the same for the services (otherNameClashes with the noun "service"
// in src/lib/validate.ts).
func otherServiceNameClashes(services []Named) []string {
	return nameClashes("services", "service", "services", services, true)
}

// nameClashes: the clashes of names in one list, in the app's words (otherNameClashes in
// src/lib/paths.ts). Names are compared without case and outer spaces; accents stay different
// ("Café" is not "Cafe"). Two entries of a list whose names must tell them apart (`unique`: the
// services and the architectures, never the teams or tools, whose names may repeat in a real
// organisation) may not have the same name; inside one entry, an other name is not its own name
// and not given twice.
func nameClashes(key, one, many string, entries []Named, unique bool) []string {
	var out []string
	k := func(s string) string { return strings.ToLower(strings.TrimSpace(s)) }
	// an entry whose name another has too is named with its id, so that it can be told from its twin
	twin := func(i int) string {
		for j, x := range entries {
			if j != i && k(x.Name) != "" && k(x.Name) == k(entries[i].Name) {
				return fmt.Sprintf(" (the one with the id “%s”)", entries[i].ID)
			}
		}
		return ""
	}
	for i, e := range entries {
		if unique && k(e.Name) != "" {
			for j := 0; j < i; j++ {
				if k(entries[j].Name) == k(e.Name) {
					out = append(out, fmt.Sprintf("%s[%d].name: Two %s are named “%s”: give one of them another name.", key, i, many, strings.TrimSpace(e.Name)))
					break
				}
			}
		}
		// as typed: "Firewall " and "Firewall" are the same name twice (the same words twice are the format's own rule)
		raw := e.AlsoCalled
		for a, also := range raw {
			if k(also) == "" {
				continue
			}
			if k(also) == k(e.Name) {
				out = append(out, fmt.Sprintf("%s[%d].alsoCalled: The %s “%s” is also called “%s”, which is its own name: take it off.", key, i, one, e.Name, strings.TrimSpace(also)))
				continue
			}
			twice := false
			for _, b := range raw[:a] {
				twice = twice || (k(b) == k(also) && b != also)
			}
			if twice {
				out = append(out, fmt.Sprintf("%s[%d].alsoCalled: The %s “%s” is also called “%s” twice: keep it once.", key, i, one, e.Name, strings.TrimSpace(also)))
			}
		}
		others := OtherNames(e)
		for _, also := range others {
			for j, o := range entries {
				if j == i {
					continue
				}
				if k(o.Name) == k(also) {
					out = append(out, fmt.Sprintf("%s[%d].alsoCalled: The %s “%s” is also called “%s”, which is the name of the %s “%s”: take it off “%s”%s.", key, i, one, e.Name, also, one, o.Name, e.Name, twin(i)))
					break
				}
				same := false
				for _, y := range OtherNames(o) {
					same = same || k(y) == k(also)
				}
				if j < i && same {
					out = append(out, fmt.Sprintf("%s[%d].alsoCalled: The %s “%s” and “%s” are both also called “%s”: keep it on one of them.", key, i, many, o.Name, e.Name, also))
					break
				}
			}
		}
	}
	return out
}
