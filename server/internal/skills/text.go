package skills

import (
	"regexp"
	"strings"
)

// What a person typed reaches a skill or a review agent only through the functions of this file.
// The generator stays a template; these make sure that a field's text never makes structure in it.
//
// The decision is: block structure is neutralised, inline text is left as typed.
//   - A line of a field can never become a heading (ATX, or the text above a `---` / `===` line), a
//     rule, a list item, a quote, a table, a fence, indented code, an HTML block, a link definition
//     or the end of the front matter: the character that would start it gets a backslash, which
//     Markdown shows as nothing and an assistant reads as "this is text".
//   - A text over several lines stays inside the list item or paragraph it was written into: its
//     other lines are indented to the item, and the person's line breaks stay line breaks (a hard
//     break of two spaces, never a backslash at the end of a line, which a shell reads as "the
//     command goes on").
//   - Backticks, asterisks, underscores, pipes and backslashes inside a line stay exactly as typed:
//     the assistant reads the file itself, and a backslash added inside a command or a file glob
//     (`*.go`) would change what it runs. A line that merely starts with `*.go` is left alone; only
//     `* ` (a list) or `***` (a rule) is escaped.
//   - Where the generator itself wraps a field in code (a code span, a fenced example), the
//     delimiter is longer than any run of backticks inside, so the field cannot close it.
//
// Extra guidance is Markdown on purpose and stays Markdown (`guidance`): only its headings are moved
// under the "Extra guidance" heading and a fence it leaves open is closed before the footer.

var (
	atxHeading = regexp.MustCompile(`^#{1,6}(\s|$)`)
	bullet     = regexp.MustCompile(`^[-+*](\s|$)`)
	rule       = regexp.MustCompile(`^([-*_])(\s*([-*_]))*\s*$`)
	setext     = regexp.MustCompile(`^(=+|-+)\s*$`)
	ordered    = regexp.MustCompile(`^(\d{1,9})([.)])(\s|$)`)
	fenceStart = regexp.MustCompile("^(```|~~~)")
	tableRow   = regexp.MustCompile(`^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$`)
	htmlStart  = regexp.MustCompile(`^<([A-Za-z][A-Za-z0-9-]*[\s/>]|[A-Za-z][A-Za-z0-9-]*$|/|!|\?)`)
	linkDef    = regexp.MustCompile(`^\[[^\]]+\]:`)
	backticks  = regexp.MustCompile("`+")
	closingATX = regexp.MustCompile(`\s(#+)\s*$`)
)

// isRule: three or more of the same of -, * or _, with only spaces between them.
func isRule(t string) bool {
	if !rule.MatchString(t) {
		return false
	}
	c, n := rune(t[0]), 0
	for _, r := range t {
		if r == c {
			n++
		} else if r != ' ' && r != '\t' {
			return false
		}
	}
	return n >= 3
}

// startSafe makes one line of a field safe at the start of a Markdown line: its leading spaces
// go (four would make code), and a character that would start a block gets a backslash.
func startSafe(line string) string {
	t := strings.TrimLeft(strings.TrimRight(line, " \t\r"), " \t")
	if t == "" {
		return ""
	}
	if m := ordered.FindStringSubmatch(t); m != nil {
		return m[1] + `\` + t[len(m[1]):]
	}
	switch {
	case atxHeading.MatchString(t), t[0] == '>', bullet.MatchString(t), isRule(t), setext.MatchString(t),
		fenceStart.MatchString(t), linkDef.MatchString(t), htmlStart.MatchString(t),
		strings.Contains(t, "-") && tableRow.MatchString(t) && strings.ContainsAny(t, "|:"):
		return `\` + t
	}
	return t
}

// oneLine is a text on one line: its runs of white space, line breaks included, become one space.
func oneLine(s string) string { return strings.Join(strings.Fields(s), " ") }

// Line is a name, a title or another short text inside a line the template writes: on one line,
// so it cannot end the line, the heading or the list item it stands in.
func Line(s string) string { return oneLine(s) }

// LineStart is a short text that starts a line or a list item ("- <title>"): on one line, and
// safe at the start of it.
func LineStart(s string) string { return startSafe(oneLine(s)) }

// Heading is a short text inside a heading line: on one line, and a run of # at its end is not
// taken for the heading's closing sequence.
func Heading(s string) string {
	s = oneLine(s)
	if m := closingATX.FindStringSubmatchIndex(s); m != nil {
		s = s[:m[2]] + `\` + s[m[2]:]
	}
	return s
}

// Text is a field that starts a paragraph or a list item's content; in is the indentation of what
// belongs to that item ("" for a paragraph of its own). Every line is safe at its start, the
// other lines are indented by in, and line breaks stay line breaks.
func Text(s, in string) string { return lines(s, in, true) }

// After is a field that goes on in a line the template started ("Why: <field>", "- Result:
// <field>"): its first line is not at the start of a line, so it is left as typed; the others are
// as in Text.
func After(s, in string) string { return lines(s, in, false) }

func lines(s, in string, first bool) string {
	parts := strings.Split(strings.ReplaceAll(strings.TrimSpace(s), "\r\n", "\n"), "\n")
	var out []string
	for i, p := range parts {
		switch {
		case i == 0 && first:
			p = startSafe(p)
		case i == 0:
			p = strings.TrimRight(p, " \t\r")
		default:
			p = startSafe(p)
		}
		if p == "" && (len(out) == 0 || out[len(out)-1] == "") {
			continue // one empty line at most, and none at the start
		}
		out = append(out, p)
	}
	var b strings.Builder
	for i, p := range out {
		if i > 0 {
			if p != "" && out[i-1] != "" {
				b.WriteString("  ") // the person's line break, kept as one
			}
			b.WriteString("\n")
			if p != "" {
				b.WriteString(in)
			}
		}
		b.WriteString(p)
	}
	return b.String()
}

// longestRun is the longest run of backticks in a text.
func longestRun(s string) int {
	n := 0
	for _, m := range backticks.FindAllString(s, -1) {
		if len(m) > n {
			n = len(m)
		}
	}
	return n
}

// CodeSpan is a text on one line as inline code, with a delimiter longer than any run of backticks
// inside it (and a space inside the delimiters when the text starts or ends with one).
func CodeSpan(s string) string {
	s = oneLine(s)
	tick := strings.Repeat("`", longestRun(s)+1)
	if strings.HasPrefix(s, "`") || strings.HasSuffix(s, "`") {
		return tick + " " + s + " " + tick
	}
	return tick + s + tick
}

// Fenced is a code block holding a text exactly as typed, fenced by more backticks than any run
// inside it, so that no line of it can close the block.
func Fenced(s string) string {
	fence := strings.Repeat("`", max(3, longestRun(s)+1))
	return fence + "\n" + strings.TrimRight(s, "\n") + "\n" + fence
}

// guidance is the extra guidance as Markdown, as its owners wrote it, but kept inside its section:
// its highest heading becomes level 3, one under "## Extra guidance", the others follow (at most
// six); a heading written with a line of = or - under it counts as one; a fence left open is
// closed, so the footer after it stays the footer. The stored text is never changed.
func guidance(s string) string {
	ls := strings.Split(strings.ReplaceAll(strings.TrimSpace(s), "\r\n", "\n"), "\n")
	type head struct{ at, level int }
	var heads []head
	open := "" // the fence that is open, if any
	for i, l := range ls {
		t := strings.TrimLeft(l, " ")
		if len(l)-len(t) > 3 {
			continue
		}
		if open != "" {
			if strings.HasPrefix(t, open) && strings.Trim(t, open[:1]+" \t") == "" {
				open = ""
			}
			continue
		}
		if m := fenceStart.FindString(t); m != "" {
			c := t[:1]
			n := len(t) - len(strings.TrimLeft(t, c))
			open = strings.Repeat(c, n)
			continue
		}
		if atxHeading.MatchString(t) {
			heads = append(heads, head{i, len(t) - len(strings.TrimLeft(t, "#"))})
			continue
		}
		// a line of = or - under a paragraph line makes it a heading of level 1 or 2
		if i > 0 && strings.TrimSpace(ls[i-1]) != "" && (setext.MatchString(t) || (strings.Trim(strings.TrimSpace(t), "-") == "" && strings.TrimSpace(t) != "")) {
			prev := strings.TrimLeft(ls[i-1], " ")
			if len(ls[i-1])-len(prev) <= 3 && !atxHeading.MatchString(prev) && !bullet.MatchString(prev) && !ordered.MatchString(prev) && !strings.HasPrefix(prev, ">") && !fenceStart.MatchString(prev) && !isRule(prev) {
				level := 2
				if t[0] == '=' {
					level = 1
				}
				heads = append(heads, head{-i, level}) // negative: the heading's text is the line above
			}
		}
	}
	if len(heads) > 0 {
		top := 6
		for _, h := range heads {
			top = min(top, h.level)
		}
		shift := 3 - top
		drop := map[int]bool{}
		for _, h := range heads {
			level := min(6, max(1, h.level+shift))
			if h.at >= 0 {
				t := strings.TrimLeft(ls[h.at], " ")
				ls[h.at] = strings.Repeat("#", level) + strings.TrimLeft(t, "#")
			} else {
				ls[-h.at-1] = strings.Repeat("#", level) + " " + strings.TrimSpace(ls[-h.at-1])
				drop[-h.at] = true
			}
		}
		kept := ls[:0]
		for i, l := range ls {
			if !drop[i] {
				kept = append(kept, l)
			}
		}
		ls = kept
	}
	out := strings.Join(ls, "\n")
	if open != "" {
		out += "\n" + open
	}
	return out
}
