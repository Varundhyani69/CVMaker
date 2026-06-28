# Requirements Document

## Introduction

The LaTeX CV Optimizer is a local-only Electron desktop application (React frontend) that helps a user author and optimize a curriculum vitae (CV) rendered through an existing university LaTeX template. The application orchestrates the existing Python `hiring-agent` modules as a local subprocess/service and invokes a locally installed XeLaTeX engine (TeX Live / MacTeX) so the rendered Arial font matches the university template exactly.

The application delivers two primary capabilities:

1. **Manual CV Builder** — a two-pane editor (editable form fields on the left, live PDF preview on the right) that renders CV data through the LaTeX template (`cv-optimizer/templates/base_cv_template.tex`) and supports adding, removing, and reordering sections.
2. **CV + Job Description Optimizer** — an optimizer that ingests a current CV and a job description, recommends honest skill/keyword improvements that the user gates by comfort level, and iteratively re-optimizes and re-scores against the existing hiring-agent rubric until the score plateaus.

All CV data is persisted as JSON files on local disk for a reloadable library. The application reuses existing repository capabilities: the LLM provider layer (`models.py`), PDF-to-JSON Resume extraction (`pdf.py`), the JSON Resume schema (`models.py`), and the scoring/evaluation engine (`evaluator.py`, `score.py`).

Each feature must be validated against the existing hiring-agent scorer to confirm favorable or improved output after it is built.

## Glossary

- **Optimizer_App**: The Electron desktop application, including the React frontend and its orchestration layer.
- **CV_Builder**: The Manual CV Builder subsystem providing the two-pane editing and preview experience.
- **JD_Optimizer**: The CV + Job Description Optimizer subsystem.
- **LaTeX_Renderer**: The subsystem that compiles CV data through the LaTeX template using the local XeLaTeX engine to produce a PDF.
- **Agent_Service**: The local Python `hiring-agent` subprocess/service exposing extraction, LLM, and scoring capabilities to the Optimizer_App.
- **Scorer**: The existing hiring-agent evaluation engine (`evaluator.py`, `score.py`) that produces a CategoryScore-based EvaluationData result using `resume_evaluation_criteria.jinja`.
- **CV_Document**: The structured CV content, stored on local disk as a JSON file conforming to the JSON Resume schema defined in `models.py`.
- **CV_Library**: The local folder (e.g., `saved-cvs/`) containing persisted CV_Document JSON files.
- **CV_Template**: The university LaTeX template at `cv-optimizer/templates/base_cv_template.tex` using fontspec + Arial.
- **JD**: The job description text supplied by the user, either pasted or uploaded.
- **Skill_Recommendation**: A skill or keyword the JD_Optimizer proposes adding to or emphasizing in the CV_Document to improve alignment with the JD.
- **Comfort_Level**: The user-selected honesty constraint for a Skill_Recommendation, one of "I know this", "somewhat / kind of", or "don't add".
- **ATS_Score**: The total numeric score produced by the Scorer for a CV_Document, computed as category scores plus bonus minus deductions.
- **Score_Plateau**: The condition reached when an additional optimization iteration improves the ATS_Score by less than a configured threshold, or the configured maximum iteration count is reached.
- **CV_Section**: A named, ordered content block in a CV_Document (for example Header, Skills, Projects, Certifications, Achievements, Other Experiences, Education).
- **LLM_Provider**: The existing provider layer (`models.py`) supplying local Ollama (default model `gemma3:4b`) and optional Gemini language model access.

## Requirements

### Requirement 1: Application orchestration and local environment

**User Story:** As a CV author, I want a local desktop application that coordinates the LaTeX engine and the hiring-agent service, so that I can build and optimize my CV entirely on my own machine.

#### Acceptance Criteria

1. THE Optimizer_App SHALL run as an Electron desktop application with a React frontend.
2. WHEN the Optimizer_App starts, THE Optimizer_App SHALL launch the Agent_Service as a local subprocess.
3. THE Optimizer_App SHALL invoke the locally installed XeLaTeX engine to render the CV_Template.
4. THE Optimizer_App SHALL operate without sending CV_Document content, JD content, or rendered output to any cloud or remote network service.
5. WHERE the user selects a language model, THE Agent_Service SHALL use the LLM_Provider with the default Ollama model `gemma3:4b` and SHALL support Gemini as an alternative provider.
6. IF the XeLaTeX engine is not available on the local system, THEN THE Optimizer_App SHALL display an error message identifying the missing XeLaTeX engine.
7. IF the Agent_Service fails to start, THEN THE Optimizer_App SHALL display an error message identifying the Agent_Service startup failure.

### Requirement 2: CV data persistence and library

**User Story:** As a CV author, I want my CV data saved as reloadable files on disk, so that I can maintain a library of CVs and reopen them later.

#### Acceptance Criteria

1. THE Optimizer_App SHALL persist each CV_Document as a JSON file conforming to the JSON Resume schema defined in `models.py`.
2. WHEN the user saves a CV_Document, THE Optimizer_App SHALL write the JSON file to the CV_Library folder.
3. WHEN the user opens the CV_Library, THE Optimizer_App SHALL list each saved CV_Document available for reloading.
4. WHEN the user selects a saved CV_Document from the CV_Library, THE Optimizer_App SHALL load the CV_Document content into the CV_Builder.
5. IF a selected CV_Document JSON file does not conform to the JSON Resume schema, THEN THE Optimizer_App SHALL display an error message identifying the invalid CV_Document file and SHALL retain the current editing session.

### Requirement 3: Manual CV builder editing and live preview

**User Story:** As a CV author, I want a two-pane editor with form fields and a live preview, so that I can edit my CV content and immediately see the rendered result.

#### Acceptance Criteria

1. THE CV_Builder SHALL present a two-pane layout with editable form fields in the left pane and a rendered CV preview in the right pane.
2. WHEN the user edits a form field in the left pane, THE CV_Builder SHALL update the corresponding CV_Document content.
3. WHEN the CV_Document content changes, THE LaTeX_Renderer SHALL render the updated CV_Document through the CV_Template and THE CV_Builder SHALL display the rendered result in the right pane.
4. WHEN the user requests an export, THE LaTeX_Renderer SHALL produce a PDF of the current CV_Document rendered through the CV_Template.
5. IF the LaTeX_Renderer fails to compile the CV_Document, THEN THE CV_Builder SHALL display the compilation error and SHALL retain the last successfully rendered preview.

### Requirement 4: CV section coverage

**User Story:** As a CV author, I want the builder to support every section in the university template, so that my CV matches the required format.

#### Acceptance Criteria

1. THE CV_Builder SHALL provide editable fields for the Header CV_Section, including name, LinkedIn, Email, GitHub, and Mobile.
2. THE CV_Builder SHALL provide editable fields for the Skills CV_Section organized into the categories Languages, CS Fundamentals, Frontend, Backend, Databases, AI & LLMs, Tools & Platforms, and Concepts.
3. THE CV_Builder SHALL provide editable fields for each entry in the Projects CV_Section, including title, GitHub link, Live link, date range, bullet highlights, and a Tech line.
4. THE CV_Builder SHALL provide editable fields for each entry in the Certifications CV_Section.
5. THE CV_Builder SHALL provide editable fields for each entry in the Achievements CV_Section.
6. THE CV_Builder SHALL provide editable fields for each entry in the Other Experiences CV_Section, including role, organization, links, date, bullet highlights, and a skills line.
7. THE CV_Builder SHALL provide editable fields for each entry in the Education CV_Section, including institution, location, degree or score, and dates.

### Requirement 5: Section management and reordering

**User Story:** As a CV author, I want to add new sections and rearrange existing ones, so that I can adapt my CV structure for different needs.

#### Acceptance Criteria

1. WHEN the user adds a new CV_Section, THE CV_Builder SHALL include the new CV_Section in the CV_Document.
2. WHEN the user removes a CV_Section, THE CV_Builder SHALL remove the CV_Section from the CV_Document.
3. WHEN the user reorders the CV_Sections, THE CV_Builder SHALL update the CV_Section order in the CV_Document.
4. WHEN the CV_Section order in the CV_Document changes, THE LaTeX_Renderer SHALL render the CV_Sections in the updated order.

### Requirement 6: Optimizer input ingestion

**User Story:** As a CV author, I want to provide my current CV and a target job description, so that the optimizer can compare them.

#### Acceptance Criteria

1. WHEN the user uploads a CV as a PDF, THE JD_Optimizer SHALL extract the CV content into a CV_Document using the PDF-to-JSON Resume extraction in `pdf.py`.
2. WHEN the user loads a saved CV_Document from the CV_Library, THE JD_Optimizer SHALL use the loaded CV_Document as the optimization input.
3. WHEN the user pastes or uploads a JD, THE JD_Optimizer SHALL store the JD text as the optimization target.
4. IF the user starts optimization without a JD, THEN THE JD_Optimizer SHALL display a message requesting a JD.
5. IF PDF extraction produces no valid CV_Document, THEN THE JD_Optimizer SHALL display an error message identifying the extraction failure.

### Requirement 7: Honesty-constrained skill recommendations

**User Story:** As a CV author, I want to control which recommended skills are added based on my real comfort level, so that my CV is optimized without fabricating experience.

#### Acceptance Criteria

1. WHEN the JD_Optimizer analyzes the CV_Document against the JD, THE JD_Optimizer SHALL produce a list of Skill_Recommendations derived from the JD.
2. THE JD_Optimizer SHALL allow the user to assign a Comfort_Level of "I know this", "somewhat / kind of", or "don't add" to each Skill_Recommendation.
3. WHERE a Skill_Recommendation has a Comfort_Level of "don't add", THE JD_Optimizer SHALL exclude that Skill_Recommendation from the optimized CV_Document.
4. WHERE a Skill_Recommendation has a Comfort_Level of "somewhat / kind of", THE JD_Optimizer SHALL represent that Skill_Recommendation in the optimized CV_Document at a qualified proficiency consistent with the assigned Comfort_Level.
5. THE JD_Optimizer SHALL add to the optimized CV_Document only content that is supported by existing CV_Document evidence or by Skill_Recommendations the user has marked with a Comfort_Level of "I know this" or "somewhat / kind of".

### Requirement 8: Iterative optimization and scoring loop

**User Story:** As a CV author, I want the optimizer to repeatedly improve and re-score my CV until it stops improving, so that I reach the best honest ATS score.

#### Acceptance Criteria

1. WHEN the user starts optimization, THE JD_Optimizer SHALL generate an optimized CV_Document that maximizes the ATS_Score while honoring the assigned Comfort_Level constraints.
2. WHEN an optimized CV_Document is generated, THE JD_Optimizer SHALL score the optimized CV_Document using the Scorer with `evaluator.py` and `resume_evaluation_criteria.jinja`.
3. WHILE the ATS_Score has not reached a Score_Plateau, THE JD_Optimizer SHALL re-optimize and re-score the CV_Document.
4. WHEN a Score_Plateau is reached, THE JD_Optimizer SHALL stop iterating and SHALL present the final optimized CV_Document with its ATS_Score.
5. THE JD_Optimizer SHALL render the optimized CV_Document through the same CV_Template used by the CV_Builder.
6. IF the Scorer fails to return a valid ATS_Score during an iteration, THEN THE JD_Optimizer SHALL stop iterating and SHALL display the scoring failure with the last successfully scored CV_Document.

### Requirement 9: Scorer-based feature validation

**User Story:** As a CV author, I want each feature validated against the hiring-agent scorer, so that I have confidence the produced CVs score favorably.

#### Acceptance Criteria

1. WHEN the CV_Builder produces a CV_Document for validation, THE Optimizer_App SHALL score the CV_Document using the Scorer and SHALL record the resulting ATS_Score.
2. WHEN the JD_Optimizer completes its iterative loop, THE Optimizer_App SHALL compare the final ATS_Score to the ATS_Score of the original input CV_Document.
3. THE JD_Optimizer SHALL confirm that the final optimized CV_Document ATS_Score is greater than or equal to the original input CV_Document ATS_Score.
4. IF the final optimized CV_Document ATS_Score is lower than the original input CV_Document ATS_Score, THEN THE JD_Optimizer SHALL present the original input CV_Document as the result and SHALL report that no honest improvement was found.
