/**
 * Copyable Markdown prompt guides for generating Osmosis-compatible MCQ and FRQ JSON
 * externally in any AI agent (100% free BYO workflow — no server credits required).
 */

export const MCQ_PROMPT_GUIDE_MD = `# Osmosis MCQ Generator Prompt

You are creating high-signal multiple-choice questions for spaced-repetition study in Osmosis.
Read the source notes/chapter I paste below and output **only valid JSON** matching the schema.

## Quality Rules
- Write clear, specific stems that test understanding, mechanism, or application (not trivia recall).
- Provide 4 balanced, plausible options of similar length and grammar. Never use "all of the above" or "none of the above".
- \`answer\` is a **zero-based index** (\`0\` to \`options.length - 1\`).
- Include \`explanation\` (overall takeaway) AND \`optionExplanations\` (same length/order as \`options\`, explaining why each choice is right or wrong).
- Optionally include 1–2 \`variants\` testing the exact same concept from a fresh angle so the learner cannot memorize option positions.
- Do not include Markdown fences or commentary outside the JSON array/object.

## Output JSON Schema
\`\`\`json
{
  "questions": [
    {
      "id": "ch1-concept-slug-1",
      "chapter": "Chapter 1: Foundations",
      "topic": "Exact Topic Name",
      "keywords": ["term1", "term2"],
      "question": "Clear question stem testing mechanism or application?",
      "options": [
        "Plausible distractor A",
        "Correct answer B",
        "Plausible distractor C",
        "Plausible distractor D"
      ],
      "answer": 1,
      "explanation": "Concise summary of the underlying principle.",
      "optionExplanations": [
        "Why A is incorrect.",
        "Why B is correct.",
        "Why C is incorrect.",
        "Why D is incorrect."
      ],
      "variants": [
        {
          "question": "Alternate scenario testing the same core concept?",
          "options": ["Option 1", "Option 2", "Option 3", "Option 4"],
          "answer": 0,
          "explanation": "Brief takeaway for this variant.",
          "optionExplanations": ["Why 1 is right.", "Why 2 is wrong.", "Why 3 is wrong.", "Why 4 is wrong."]
        }
      ]
    }
  ]
}
\`\`\`

## Source Material
[Paste your notes, lecture slides, or textbook excerpt here]
`;

export const FRQ_PROMPT_GUIDE_MD = `# Osmosis Free-Response (FRQ) Generator Prompt

You are creating structured free-response synthesis prompts with atomic grading rubrics for Osmosis.
Read the source notes/chapter I paste below and output **only valid JSON** matching the schema.

## Quality Rules
- Create 3–5 multi-step prompts per chapter that require explaining causes, mechanisms, comparisons, or quantitative reasoning.
- Break every prompt's grading rubric into 3–5 **atomic, independently checkable claims** (\`rubricClaims\`) so learners can self-grade partial credit fairly.
- Give each claim a point \`weight\` (typically \`1\` or \`2\`).
- Include a concise, accurate \`sampleAnswer\` covering every rubric claim.
- Use a consistent \`conceptId\` (\`chapter:topic\` lowercased with hyphens) to connect prompts to topic mastery.
- Do not include Markdown fences or commentary outside the JSON object.

## Output JSON Schema
\`\`\`json
{
  "frqPrompts": [
    {
      "id": "frq-ch1-mechanism-1",
      "chapter": "Chapter 1: Foundations",
      "topic": "Exact Topic Name",
      "conceptId": "chapter-1:exact-topic-name",
      "prompt": "Explain how X drives Y under condition Z, and predict what happens if X is inhibited.",
      "rubricClaims": [
        { "id": "c1", "label": "Identifies the role of X in initiating the process.", "weight": 1 },
        { "id": "c2", "label": "Describes the causal link connecting X to Y under condition Z.", "weight": 1 },
        { "id": "c3", "label": "Correctly predicts the downstream consequence when X is inhibited.", "weight": 1 }
      ],
      "sampleAnswer": "A model 3-5 sentence explanation that satisfies each rubric claim clearly."
    }
  ]
}
\`\`\`

## Source Material
[Paste your notes, lecture slides, or textbook excerpt here]
`;
