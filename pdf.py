import os
import sys
import json
import time
import logging
import pymupdf

from models import (
    JSONResume,
    Basics,
    Work,
    Education,
    Skill,
    Project,
    Award,
    BasicsSection,
    WorkSection,
    EducationSection,
    SkillsSection,
    ProjectsSection,
    AwardsSection,
)
from llm_utils import initialize_llm_provider, extract_json_from_response
from pymupdf_rag import to_markdown
from typing import Callable, List, Optional, Dict, Any
from prompt import (
    DEFAULT_MODEL,
    MODEL_PARAMETERS,
    MODEL_PROVIDER_MAPPING,
    GEMINI_API_KEY,
)
from prompts.template_manager import TemplateManager
from transform import transform_parsed_data

logger = logging.getLogger(__name__)

# The fixed set of sections extracted (one sequential LLM call each). Defined at
# module scope so both the existing extraction path and the progress-reporting
# variant agree on the order and total count (used as ``total`` in progress
# callbacks).
SECTION_NAMES = ["basics", "work", "education", "skills", "projects", "awards"]


class PDFHandler:
    def __init__(self):
        self.template_manager = TemplateManager()
        self._initialize_llm_provider()

    def _initialize_llm_provider(self):
        """Initialize the appropriate LLM provider based on the model."""
        self.provider = initialize_llm_provider(DEFAULT_MODEL)

    def extract_text_from_pdf(self, pdf_path: str) -> Optional[str]:
        try:
            if not os.path.exists(pdf_path):
                raise FileNotFoundError(f"PDF file not found: {pdf_path}")

            with pymupdf.open(pdf_path) as doc:
                pages = range(doc.page_count)
                resume_text = to_markdown(
                    doc,
                    pages=pages,
                )
                logger.debug(
                    f"Extracted text from PDF: {len(resume_text) if resume_text else 0} characters"
                )
                return resume_text
        except Exception as e:
            logger.error(f"An error occurred while reading the PDF: {e}")
            return None

    def _call_llm_for_section(
        self, section_name: str, text_content: str, prompt: str, return_model=None
    ) -> Optional[Dict]:
        try:
            start_time = time.time()
            logger.debug(
                f"🔄 Extracting {section_name} section using {DEFAULT_MODEL}..."
            )

            model_params = MODEL_PARAMETERS.get(
                DEFAULT_MODEL, {"temperature": 0.1, "top_p": 0.9}
            )

            section_system_message = self.template_manager.render_template(
                "system_message", section_name_param=section_name
            )
            if not section_system_message:
                logger.error(
                    f"❌ Failed to render system message template for {section_name}"
                )
                return None

            chat_params = {
                "model": DEFAULT_MODEL,
                "messages": [
                    {"role": "system", "content": section_system_message},
                    {"role": "user", "content": prompt},
                ],
                "options": {
                    "stream": False,
                    "temperature": model_params["temperature"],
                    "top_p": model_params["top_p"],
                },
            }

            kwargs = {}
            if return_model:
                kwargs["format"] = return_model.model_json_schema()

            # Use the appropriate provider to make the API call
            response = self.provider.chat(**chat_params, **kwargs)

            response_text = response["message"]["content"]

            try:
                response_text = extract_json_from_response(response_text)
                json_start = response_text.find("{")
                json_end = response_text.rfind("}")
                if json_start != -1 and json_end != -1:
                    response_text = response_text[json_start : json_end + 1]
                parsed_data = json.loads(response_text)
                logger.debug(f"✅ Successfully extracted {section_name} section")

                transformed_data = transform_parsed_data(parsed_data)
                end_time = time.time()
                total_time = end_time - start_time
                logger.debug(
                    f"⏱️ Total time for separate section extraction: {total_time:.2f} seconds"
                )

                return transformed_data
            except json.JSONDecodeError as e:
                logger.error(f"❌ Error parsing JSON for {section_name} section: {e}")
                logger.error(f"Raw response: {response_text}")
                return None

        except Exception as e:
            logger.error(f"❌ Error calling LLM for {section_name} section: {e}")
            return None

    def extract_basics_section(self, resume_text: str) -> Optional[Dict]:
        prompt = self.template_manager.render_template(
            "basics", text_content=resume_text
        )
        if not prompt:
            logger.error("❌ Failed to render basics template")
            return None
        return self._call_llm_for_section("basics", resume_text, prompt, BasicsSection)

    def extract_work_section(self, resume_text: str) -> Optional[Dict]:
        prompt = self.template_manager.render_template("work", text_content=resume_text)
        if not prompt:
            logger.error("❌ Failed to render work template")
            return None
        return self._call_llm_for_section("work", resume_text, prompt, WorkSection)

    def extract_education_section(self, resume_text: str) -> Optional[Dict]:
        prompt = self.template_manager.render_template(
            "education", text_content=resume_text
        )
        if not prompt:
            logger.error("❌ Failed to render education template")
            return None
        return self._call_llm_for_section(
            "education", resume_text, prompt, EducationSection
        )

    def extract_skills_section(self, resume_text: str) -> Optional[Dict]:
        prompt = self.template_manager.render_template(
            "skills", text_content=resume_text
        )
        if not prompt:
            logger.error("❌ Failed to render skills template")
            return None
        return self._call_llm_for_section("skills", resume_text, prompt, SkillsSection)

    def extract_projects_section(self, resume_text: str) -> Optional[Dict]:
        prompt = self.template_manager.render_template(
            "projects", text_content=resume_text
        )
        if not prompt:
            logger.error("❌ Failed to render projects template")
            return None
        return self._call_llm_for_section(
            "projects", resume_text, prompt, ProjectsSection
        )

    def extract_awards_section(self, resume_text: str) -> Optional[Dict]:
        prompt = self.template_manager.render_template(
            "awards", text_content=resume_text
        )
        if not prompt:
            logger.error("❌ Failed to render awards template")
            return None
        return self._call_llm_for_section("awards", resume_text, prompt, AwardsSection)

    def extract_json_from_text(self, resume_text: str) -> Optional[JSONResume]:
        try:
            return self._extract_all_sections_separately(resume_text)
        except Exception as e:
            logger.error(f"Error calling Ollama: {e}")
            return None

    def extract_json_fast(
        self,
        pdf_path: str,
        on_progress: Optional[Callable[[str, int, int], None]] = None,
    ) -> Optional[JSONResume]:
        """Extract a CV PDF into a ``JSONResume`` using the fast deterministic path.

        Strategy (PRIMARY = deterministic, FALLBACK = LLM):

        1. Extract the PDF text once (pymupdf ``to_markdown``, ~0.6s).
        2. Run the pure, no-LLM :func:`agent_service.heuristic_extract.heuristic_extract`
           on that text. The user's CVs follow the app's regular template layout,
           so this parse is near-instant and robust. If it returns a resume
           (sufficient confidence), report progress complete and return it
           **without any LLM call**.
        3. Only if the deterministic parse returns ``None`` (low confidence) fall
           back to the existing per-section LLM extraction
           (:meth:`_extract_all_sections_separately`), forwarding ``on_progress``
           so the caller still gets per-section updates for the slow path.

        ``on_progress(stage, completed, total)`` is best-effort and mirrors the
        callback shape used by the LLM path. For the deterministic path it is
        invoked once for ``("parsing", 0, 1)`` and once for ``("parsing", 1, 1)``
        on success. A raising callback never breaks extraction. Returns ``None``
        only when both the deterministic parse and the LLM fallback fail (or the
        PDF text could not be read).
        """
        # Imported lazily so importing pdf.py never hard-depends on the parser
        # module and to keep the heuristic path self-contained.
        from agent_service.heuristic_extract import heuristic_extract

        def _emit(stage: str, completed: int, total: int) -> None:
            if on_progress is None:
                return
            try:
                on_progress(stage, completed, total)
            except Exception as cb_error:  # noqa: BLE001 - progress is best-effort
                logger.warning(
                    f"⚠️ progress callback raised for {stage}: {cb_error}"
                )

        try:
            logger.debug(f"📄 Extracting text from PDF (fast path): {pdf_path}")
            _emit("reading", 0, 1)
            text_content = self.extract_text_from_pdf(pdf_path)

            if not text_content:
                logger.error("❌ Failed to extract text from PDF")
                return None

            logger.debug(
                f"✅ Successfully extracted {len(text_content)} characters from PDF"
            )

            # PRIMARY: deterministic parse (no LLM).
            start_time = time.time()
            _emit("parsing", 0, 1)
            resume = heuristic_extract(text_content)
            if resume is not None:
                logger.info(
                    f"⚡ Deterministic parse succeeded in "
                    f"{time.time() - start_time:.3f}s (no LLM)."
                )
                _emit("parsing", 1, 1)
                return resume

            # FALLBACK: the deterministic parser was not confident — use the LLM.
            logger.info(
                "🔁 Deterministic parse not confident; falling back to "
                "per-section LLM extraction."
            )
            return self._extract_all_sections_separately(
                text_content, on_progress=on_progress
            )

        except Exception as e:
            logger.error(f"❌ Error during fast PDF to JSON extraction: {e}")
            return None

    def extract_json_from_pdf(self, pdf_path: str) -> Optional[JSONResume]:
        try:
            logger.debug(f"📄 Extracting text from PDF: {pdf_path}")
            text_content = self.extract_text_from_pdf(pdf_path)

            if not text_content:
                logger.error("❌ Failed to extract text from PDF")
                return None

            logger.debug(
                f"✅ Successfully extracted {len(text_content)} characters from PDF"
            )

            logger.debug("🔄 Extracting all sections separately...")
            return self._extract_all_sections_separately(text_content)

        except Exception as e:
            logger.error(f"❌ Error during PDF to JSON extraction: {e}")
            return None

    def extract_json_from_pdf_progress(
        self,
        pdf_path: str,
        on_progress: Optional[Callable[[str, int, int], None]] = None,
    ) -> Optional[JSONResume]:
        """Extract a CV PDF into a ``JSONResume`` while reporting per-section progress.

        Behaves exactly like :meth:`extract_json_from_pdf` (same six sequential
        section LLM calls, same ``Optional[JSONResume]`` result, ``None`` on any
        failure) but additionally invokes ``on_progress(stage, completed, total)``
        once before each section is extracted, where ``stage`` is the section
        name about to be extracted (e.g. ``"skills"``), ``completed`` is the
        number of sections already finished (the first section reports ``0`` and
        the last reports ``len(SECTION_NAMES) - 1``), and ``total`` is the fixed
        section count (``len(SECTION_NAMES)`` == 6).

        ``on_progress`` is best-effort: a raising callback is swallowed so
        progress reporting can never break extraction. Passing ``None`` makes
        this identical to the non-progress method.
        """
        try:
            logger.debug(f"📄 Extracting text from PDF: {pdf_path}")
            text_content = self.extract_text_from_pdf(pdf_path)

            if not text_content:
                logger.error("❌ Failed to extract text from PDF")
                return None

            logger.debug(
                f"✅ Successfully extracted {len(text_content)} characters from PDF"
            )

            logger.debug("🔄 Extracting all sections separately (with progress)...")
            return self._extract_all_sections_separately(
                text_content, on_progress=on_progress
            )

        except Exception as e:
            logger.error(f"❌ Error during PDF to JSON extraction: {e}")
            return None

    def _extract_section_data(
        self, text_content: str, section_name: str, return_model=None
    ) -> Optional[Dict]:
        section_extractors = {
            "basics": self.extract_basics_section,
            "work": self.extract_work_section,
            "education": self.extract_education_section,
            "skills": self.extract_skills_section,
            "projects": self.extract_projects_section,
            "awards": self.extract_awards_section,
        }

        if section_name not in section_extractors:
            logger.error(f"❌ Invalid section name: {section_name}")
            logger.error(f"Valid sections: {list(section_extractors.keys())}")
            return None

        return section_extractors[section_name](text_content)

    def _extract_single_section(
        self, text_content: str, section_name: str, return_model=None
    ) -> Optional[Dict]:
        section_data = self._extract_section_data(
            text_content, section_name, return_model
        )
        if section_data:
            complete_resume = {
                "basics": None,
                "work": None,
                "volunteer": None,
                "education": None,
                "awards": None,
                "certificates": None,
                "publications": None,
                "skills": None,
                "languages": None,
                "interests": None,
                "references": None,
                "projects": None,
                "meta": None,
            }

            complete_resume.update(section_data)
            return complete_resume

        return None

    def _extract_all_sections_separately(
        self,
        text_content: str,
        on_progress: Optional[Callable[[str, int, int], None]] = None,
    ) -> Optional[JSONResume]:
        start_time = time.time()

        sections = SECTION_NAMES
        total = len(sections)

        complete_resume = {
            "basics": None,
            "work": None,
            "volunteer": None,
            "education": None,
            "awards": None,
            "certificates": None,
            "publications": None,
            "skills": None,
            "languages": None,
            "interests": None,
            "references": None,
            "projects": None,
            "meta": None,
        }

        for completed, section_name in enumerate(sections):
            # Report progress just before starting this section's LLM call.
            # ``completed`` is the number of sections already finished, so the
            # current stage shows e.g. "skills 3/6" while it is being worked on.
            if on_progress is not None:
                try:
                    on_progress(section_name, completed, total)
                except Exception as cb_error:  # noqa: BLE001 - progress is best-effort
                    logger.warning(
                        f"⚠️ progress callback raised for {section_name}: {cb_error}"
                    )

            section_data = self._extract_section_data(text_content, section_name)

            if section_data:
                complete_resume.update(section_data)
                logger.debug(f"✅ Successfully extracted {section_name} section")
            else:
                logger.error(
                    f"⚠️ Failed to extract {section_name} section. Aborting extraction to prevent partial/invalid resume data."
                )
                return None

        try:
            if complete_resume.get("basics") and isinstance(
                complete_resume["basics"], dict
            ):
                try:
                    complete_resume["basics"] = Basics(**complete_resume["basics"])
                except Exception as e:
                    logger.error(f"❌ Error creating Basics object: {e}")
                    complete_resume["basics"] = None

            json_resume = JSONResume(**complete_resume)

            end_time = time.time()
            total_time = end_time - start_time
            logger.info(
                f"⏱️ Total time for separate section extraction: {total_time:.2f} seconds"
            )

            return json_resume

        except Exception as e:
            logger.error(f"❌ Error creating JSONResume object: {e}")
            return None
