package httpapi

import (
	"testing"

	"github.com/kubek80/process-manager/server/internal/skills"
)

// The current version keeps the name it has in a repository; an older version, or any version of a
// withdrawn skill, carries its number, so that versions saved side by side are told apart.
func TestSkillFileName(t *testing.T) {
	skill := skills.Skill{ID: "process-x", Kind: skills.KindSkill, Version: 4, Active: true}
	review := skills.Skill{ID: "review-x", Kind: skills.KindReview, Version: 4, Active: true}
	for _, c := range []struct {
		sk      skills.Skill
		version int
		want    string
	}{
		{skill, 0, "SKILL.md"}, {skill, 4, "SKILL.md"}, {skill, 1, "SKILL-v1.md"},
		{review, 0, "review-x.md"}, {review, 4, "review-x.md"}, {review, 2, "review-x-v2.md"},
		{skills.Skill{ID: "process-x", Kind: skills.KindSkill, Version: 3}, 0, "SKILL-v3.md"},
		{skills.Skill{ID: "review-x", Kind: skills.KindReview, Version: 3}, 1, "review-x-v1.md"},
	} {
		if got := skillFileName(c.sk, c.version); got != c.want {
			t.Errorf("%s v%d: %s, want %s", c.sk.ID, c.version, got, c.want)
		}
	}
}
