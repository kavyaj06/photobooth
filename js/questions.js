// STRNGRS questionnaire: wording and order copied exactly from the Canva deck (slides 3–27).
// Answers are stored as 1..7 where 1 = "strongly agree" (left) and 7 = "strongly disagree" (right).
// Scoring weights live in supabase/migrations (function strngrs_compat) so there is one source of truth.
export const STATEMENTS = [
  "I enjoy continuing conversations with new people out of genuine curiosity.",
  "I'd rather have one deep conversation than several casual ones.",
  "I need time alone, even when I'm comfortable around people.",
  "I find it easier to connect when the other person initiates.",
  "I prefer meeting people through mutual friends over approaching strangers.",
  "I notice when someone I'm interested in takes unusually long to reply.",
  "I'd rather address something uncomfortable than pretend everything is fine.",
  "I sometimes expect people close to me to notice when something is wrong.",
  "I lose interest when conversations become repetitive and predictable.",
  "Sharing little details about my day makes me feel closer to someone.",
  "I need to feel understood before opening up emotionally.",
  "I value having parts of my life that remain entirely my own.",
  "I grow closer to people around whom I can be completely unfiltered.",
  "When someone becomes distant, I prefer seeking clarity over waiting.",
  "I feel uncomfortable when one person becomes more emotionally dependent than the other.",
  "Consistent effort matters more to me than occasional grand gestures.",
  "I enjoy ordinary activities as long as I'm spending time with someone I like.",
  "Spontaneous invitations excite me more than carefully planned dates.",
  "I appreciate people who remember small details about me.",
  "I prefer letting relationships develop naturally rather than defining them too early.",
  "Discussing our individual ambitions is important to me in a relationship.",
  "Discussing our individual ambitions is important to me in a relationship.", // duplicate in the deck (slide 24); ignored by scoring
  "I struggle to connect with someone whose commitment expectations differ from mine.",
  "I prefer resolving disagreements rather than pretending nothing happened.",
  "I prefer someone who challenges my perspectives over someone who always agrees with me.",
];

export const GENDERS = ['male', 'female', 'non-binary', 'prefer not to say'];
export const SEEKING = ['male', 'female', 'non-binary', 'everyone', 'prefer not to say'];
