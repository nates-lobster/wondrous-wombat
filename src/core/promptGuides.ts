/**
 * Copyable Markdown prompt guides for generating Osmosis-compatible MCQ, FRQ, and Key-Point Card JSON
 * externally in any AI agent (100% free BYO workflow — no server credits required).
 */

export const MCQ_PROMPT_GUIDE_MD = `# Osmosis MCQ Generator Prompt

You are creating high-signal multiple-choice questions for spaced-repetition study in Osmosis.
Read the source notes/chapter I paste below and output **only valid JSON** matching the schema.

## Topic Grouping Rules (Important)
- Keep \`topic\` labels **broad**, grouping related questions together so each topic generally holds **10–20 questions** (sometimes more or fewer if natural—avoid creating lots of tiny 1–2 question topics).
- Reuse the **exact same** \`topic\` spelling and capitalization across every question in that topic.
- If a chapter does not have clear, broad sub-topics worth 10+ questions each, **do not invent sub-topics**: set \`topic\` to the same label as the chapter (or \`"General"\`).

## Quality Rules
- Write clear, specific stems that test understanding, mechanism, or application (not trivia recall).
- Provide 4 balanced, plausible options of similar length and grammar. Never use "all of the above" or "none of the above".
- \`answer\` is a **zero-based index** (\`0\` to \`options.length - 1\`).
- Include \`explanation\` (overall takeaway) AND \`optionExplanations\` (same length/order as \`options\`, explaining why each choice is right or wrong).
- Optionally include 1–2 \`variants\` testing the exact same concept from a fresh angle so the learner cannot memorize option positions.
- Do not include Markdown fences or commentary outside the JSON object.

## Output JSON Schema
\`\`\`json
{
  "questions": [
    {
      "id": "ch1-concept-slug-1",
      "chapter": "Chapter 1: Foundations",
      "topic": "Broad Topic Name",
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

export const FRQ_PROMPT_GUIDE_MD = `# Osmosis Free Response Generator Prompt

You are creating free-response prompts (fill-in-the-blank, short answer, or multi-step conceptual prompts) with clear grading rubrics for Osmosis.
Read the source notes/chapter I paste below and output **only valid JSON** matching the schema.

## Topic Grouping Rules (Important)
- Keep \`topic\` labels **broad**, matching the same broad groupings as MCQs (generally **10–20 items per topic** across a full set—never create lots of 1–2 item micro-topics).
- Reuse the **exact same** \`topic\` spelling and capitalization across related prompts.
- If a chapter does not have broad sub-topics, **skip sub-topics**: set \`topic\` to the same label as the chapter (or \`"General"\`).

## Quality Rules
- Mix fill-in-the-blank, short-answer recall, and multi-step conceptual prompts as appropriate for the material.
- Break every prompt's grading rubric into **atomic, independently checkable items** (\`rubricClaims\`). A fill-in-the-blank prompt can have 1 item; a conceptual prompt typically has 2–4 items.
- Give each item a point \`weight\` (typically \`1\` or \`2\`).
- Include a concise, accurate \`sampleAnswer\` covering every rubric item.
- Use a consistent \`conceptId\` (\`chapter:topic\` lowercased with hyphens) to connect prompts to topic mastery.
- Do not include Markdown fences or commentary outside the JSON object.

## Output JSON Schema
\`\`\`json
{
  "frqPrompts": [
    {
      "id": "frq-ch1-mechanism-1",
      "chapter": "Chapter 1: Foundations",
      "topic": "Broad Topic Name",
      "conceptId": "chapter-1:broad-topic-name",
      "prompt": "Explain how X drives Y under condition Z, and predict what happens if X is inhibited.",
      "rubricClaims": [
        { "id": "c1", "label": "Identifies the role of X in initiating the process.", "weight": 1 },
        { "id": "c2", "label": "Describes the causal link connecting X to Y under condition Z.", "weight": 1 },
        { "id": "c3", "label": "Correctly predicts the downstream consequence when X is inhibited.", "weight": 1 }
      ],
      "sampleAnswer": "A concise answer that satisfies each rubric item clearly."
    }
  ]
}
\`\`\`

## Source Material
[Paste your notes, lecture slides, or textbook excerpt here]
`;

export const CARD_PROMPT_GUIDE_MD = `# Osmosis Key-Point Card Generator Prompt

You are creating crisp Key-Point Cards for rapid concept review in Osmosis.
Read the source notes/chapter I paste below and output **only valid JSON** matching the schema.

## Topic Grouping Rules (Important)
- Keep \`topic\` labels **broad**, matching the same broad groupings as MCQs/FRQs so cards link cleanly to study topics.
- Reuse the **exact same** \`topic\` spelling and capitalization across related cards.
- If a chapter does not have broad sub-topics, set \`topic\` to the same label as the chapter (or \`"General"\`).

## Quality Rules
- Each card should capture **one high-yield takeaway** (\`point\`) plus optional 2–3 concise \`bullets\` (under 15 words each).
- Focus on core mechanisms, cause-and-effect relationships, contrasts, and exam traps rather than bloated paragraphs.
- Do not include Markdown fences or commentary outside the JSON object.

## Output JSON Schema
\`\`\`json
{
  "cards": [
    {
      "id": "card-ch1-concept-1",
      "chapter": "Chapter 1: Foundations",
      "topic": "Broad Topic Name",
      "point": "One crisp takeaway summarizing the core mechanism or distinction.",
      "bullets": [
        "Key step or cause-and-effect link.",
        "Common pitfall or contrast to watch for."
      ]
    }
  ]
}
\`\`\`

## Source Material
[Paste your notes, lecture slides, or textbook excerpt here]
`;

