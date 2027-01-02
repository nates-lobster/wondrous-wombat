# Osmosis Changelog

All notable changes to Osmosis are logged here. This file is parsed directly by the in-app **Changelog & Feedback** viewer so users always see accurate release notes after an update.

## [0.3.0-alpha] - 2026-12-29
Title: Learning engine overhaul, Free Response runner, unified session setup, and full onboarding tour

### Added
- **Unified Start Session Setup**: Clicking **Start session** on Overview opens a single setup dialog with a **Multiple choice | Free Response | Cards** switcher, scope controls, question count, and optional timer. Clicking **Practice** on a chapter skips setup and starts immediately.
- **In-Place Study Pop-ups**: **Source**, **Ask AI**, and **Card(s)** now open as modal pop-ups right inside Multiple Choice and Free Response sessions so you never lose your place.
- **Key-Point Cards Tab in Question Bank**: Added a dedicated **Key-Point Cards** tab alongside Multiple Choice and Free Response so all deck content can be managed in one place.
- **Sample Free Response Prompts**: Added 3 starter Free Response prompts (fill-in-the-blank, short answer, and conceptual) to the sample Cell biology workspace so new users can test every study mode out of the box.
- **End-to-End Onboarding Tour & Calibration Handoff**: Rebuilt the welcome tour to walk new users through every feature in the sample workspace—including importing questions via the free prompt guide, JSON, or PDF—then launches the guided settings calibration wizard and prompts to create a blank workspace or account.
- **Account Creation Email Verification Code**: Registering an account now automatically issues a 6-digit email verification code and transitions directly to the code verification step, safeguarding account ownership and unlocking verified perks (including free trial and student bonuses).
- **Broad Topic Prompt Rules**: Updated the copyable AI prompt guides and PDF importer to group questions into broad reusable topics (~10–20+ items each, or chapter-only when smaller) and support fill-in-the-blank, short-answer, and multi-step free-response prompts.

### Changed
- **Card-by-Card Free Response Runner**: Rebuilt **Free Response** to match the sequential Multiple Choice flow with a clean **Answer** input (`Type your answer...`), **Grade with AI** as the default primary action, **Self-grade** as the free secondary option, and a session summary with **Review missed**.
- **Overview Chapters Switcher**: Added a **Multiple choice | Free Response** toggle directly inside the Chapters & topics panel on Overview, plus inline FRQ counts on chapter rows.
- **Accurate Progress & Recall Labels**: Reworked progress bars to clearly separate mastered (green), in progress (yellow), and due (red) states, communicated the 2-pass mastery requirement, replaced misleading `+1d` / `+2d` badges with **Next in Nd** and **Review soon**, and turned off confidence rating prompts by default (still available as an opt-in in Settings).
- **Grouped Sidebar & Visual Polish**: Organized the sidebar into **Study**, **Content**, and **System** groups, brightened muted text and inactive calendar dates for stronger readability, softened nested row borders, and preserved the crisp 3D bevel hierarchy on primary buttons and cards.
- **Plain-English Copy**: Simplified labels across the Learning Engine and session runner, including renaming **FRQ Practice** to **Free Response**.

### Moved
- **Add, Import & Export -> Question Bank**: Centralized adding, importing, and exporting MCQs, Free Response prompts, and Key-Point Cards inside **Question Bank**. Empty study tabs link straight to **Question Bank**.
- **Recent Sessions -> Statistics**: Moved the **Recent sessions** history out of Overview and into **Statistics** to keep the home screen focused on starting a run.

### Fixed
- **Recall Percentage Calculation**: Fixed a math bug where answering every question wrong could still display `99%` recall by properly capping retrievability after misses.
- **Misleading Full-Width Progress Bars**: Fixed progress bars appearing full-width after a single correct pass or all-wrong run so bar fills accurately reflect mastery progress and due items.
- **Legacy Confidence Default Migration**: Applied a one-time migration turning off legacy default-on confidence prompts on existing workspaces while preserving manual opt-in going forward.

### Removed
- **Knowledge Map**: Removed the unused **Knowledge Map** tab and view to streamline navigation.

## [0.2.0-alpha] - 2026-12-27
Title: Tabletop decks, fullscreen spreadsheet, guided setup, and Shared Library draft

### Added
- **In-app Changelog & Update Tour**: Clicking the version number in the sidebar opens the Changelog modal. First-time visitors get the full onboarding walkthrough; returning visitors after an update see release notes and can launch **Show me what's new**.
- **Show/Hide Version Toggle**: Control whether the version label appears in the sidebar under **Settings -> Release & Changelog**.
- **Mini Osmosis Screen Picker**: Inside Feedback, navigate an interactive page tree with a live scaled wireframe preview of any Osmosis window to attach screen context or jump straight there and capture it.
- **Fullscreen Spreadsheet Popout (MCQ & FRQ)**: Switch between **Grouped** and **Spreadsheet** modes in Question Bank to open a full-window database overlay with an **MCQ | FRQ** switcher, compact single-row `fx` formula bar, `Arrow`/`Tab`/`Enter`/`Escape` cell navigation, column letter headers, search/chapter filtering, `+ Add row`, undo, duplicate, bulk delete, and CSV export.
- **Guided Review Setup & WPM Calibration**: Added an interactive step-by-step setup wizard in **Settings -> Review schedule & defaults** that explains each choice in plain language and includes a live timed reading passage to measure your natural WPM.
- **Overview Deck Hover Navigation**: Hovering or focusing the Daily Key Points deck on Overview captures `←`, `→`, and `Space` so you can cycle cards directly without clicking buttons.
- **Shared Library (Draft Marketplace)**: Added a new **Shared Library** page to prepare selective workspace shares (pick exact MCQs, key-point cards, FRQs, figure crops, and chapters to share or hold back), toggle private vs. public draft visibility, and model creator compensation (150%–200% credit payback target plus post-payback commission split). Public catalog sync and token checkout are planned server-side features.

### Changed
- **Warm Cream Chiseled Light Mode**: Replaced the harsh pure-white Light Mode surfaces with a softer warm cream/parchment palette, tinted chrome rails, stronger bottom-right bevel edges, and deeper tactile shadows for clearer 3D hierarchy.
- **Daily Key Points Hero Deck**: Replaced the Overview diffusion diagram with an interactive cycling flashcard stack of daily key points right in the hero area, freeing up space on the Overview page.
- **Key-Point Cards Tabletop Flow**: Simplified away the confusing "Key points vs. Topic briefs" split. Opening Key-Point Cards now lays out each chapter as a stacked deck on a table: pick a chapter, choose topics from its menu, then review one-sided cards Quizlet-style (`←` Still learning, `Space` Cycle, `→` Learned), ending with options to review missed cards, pick more topics, or drill that chapter's questions.
- **Full Off-Screen Card Animations**: Key-Point Cards pull completely off the left/right edges of the screen (`←` / `→`) or tuck downward (`Space`) with the next card rising from the stack. Advancing to the next question in the Study Runner slides the completed question card off to the left.
- **Blank New Workspaces**: Creating a new workspace now starts completely empty instead of cloning the Cell biology starter data.
- **Unified Review Schedule Settings**: Standardized all rows in **Settings -> Review schedule & defaults** to use matching tactile segmented tracks, `- / +` steppers, and uniform On/Off switches instead of mixed native inputs.
- **Changelog Labels & Icon**: Renamed **What moved tour** to **Show me what's new** with a magnifying-glass icon and renamed **Recent notes** to **Submitted feedback**.

### Moved
- **Feedback Button -> Changelog Area**: Removed the floating bottom-right Feedback button. Send feedback and view **Submitted feedback** inside the **Changelog & Feedback** modal (click the version number in the sidebar, or open **Settings -> Release & Changelog**).
- **Window Screen Share -> Mini Osmosis Navigator**: Replaced the unreliable browser Window capture button with the built-in Mini Osmosis window picker and page tree.

### Fixed
- **MCQ Next-Question Answer Flash**: Cleared per-question feedback and phase synchronously before advancing the study cursor and keyed reveal styling to the active question, eliminating the brief green/red highlight flash on the next question.
- **Spreadsheet Sticky `#` Column Bleed**: Made the pinned row number (`#`) column and header fully opaque so scrolled cells no longer show through underneath it.
- **Smoother Scrolling**: Enabled smooth scroll behavior and contained overscroll inside dialogs (including the Changelog viewer) so scrolling feels steady instead of sudden or jerky.

## [0.1.0-alpha.1] - 2026-12-10
Title: Initial alpha release

### Added
- Adaptive spaced-repetition study runner with confidence ratings, blind recall, and leech tracking.
- Free-Response (FRQ) practice with atomic self-graded rubric claims.
- Question Bank with JSON imports, copyable prompt guides, variant packs, and PDF ingestion.
- Key-Point Cards, Knowledge Map, Statistics, offline IndexedDB caching, and optional cloud sync.
