package docs

// ListProblemsForTest is the clashes of names in the lists, as the check of the lists finds them.
func ListProblemsForTest(l Lists) []string {
	out := otherNameClashes(l.Paths)
	out = append(out, otherPatternNameClashes(l.Patterns)...)
	return append(out, otherServiceNameClashes(l.Services)...)
}
