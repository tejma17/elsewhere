import { openAiChat } from "./ai-launch.js";
import { escapeHtml as e } from "./domain.js";
import { icon } from "./icons.js";
import { friendlyMessage } from "./errors.js";
import { cleanPlanReply } from "./plan-json.js";
import {
  inspirationGuides,
  inspirationPanel,
  inspirationPreferences,
  bindInspiration,
  buildInspirationBrief,
  buildInspirationTemplate,
  SCRIPT_PLACEHOLDER,
} from "./plan-inspiration.js";

export function createAiPlanFlow(trip, draft, initial = "") {
  const sourceImport = draft.platform !== "own";
  const template = buildInspirationTemplate(trip, draft);
  const steps = [
    sourceImport ? "Instructions" : "Your plan",
    sourceImport ? "Transcript" : "Prompt",
    "Your AI",
    "Reply",
  ];
  let step = initial.trim() ? 4 : 1;
  let furthest = step,
    advance = () => false;
  const body = `<section class="ai-flow" aria-label="Plan import with your AI">
    <nav class="ai-flow-steps" aria-label="Import steps">${steps.map((label, index) => `<button type="button" data-ai-step="${index + 1}"><span>${index + 1}</span>${label}</button>`).join("")}</nav>
    <section data-ai-panel="1">
      ${sourceImport ? '<a class="ai-connection-shortcut" href="/ai/connections" target="_blank" rel="noopener noreferrer">Connect your AI for direct itinerary saves ↗</a>' : ""}
      <h3 tabindex="-1">${sourceImport ? "Copy a description or transcript" : "Have you already planned this trip?"}</h3>
      ${sourceImport ? `<p class="ai-flow-intro">Copy the Instagram description or YouTube transcript, including stays and transport.</p>${inspirationGuides()}<p class="field-hint">Choose Next to paste the text.</p>` : `<fieldset class="ai-plan-status"><legend class="sr-only">Is your itinerary already planned?</legend><label><input type="radio" name="manual_mode" value="format" ${draft.manualMode === "format" ? "checked" : ""}><span><strong>Yes, I have a plan</strong><small>Format the itinerary you agreed in your AI chat.</small></span></label><label><input type="radio" name="manual_mode" value="plan" ${draft.manualMode === "plan" ? "checked" : ""}><span><strong>No, help me plan</strong><small>Let your AI ask questions and build a plan with you.</small></span></label></fieldset><p class="field-hint">Choose one, inspect the prompt, then take it to any AI you use.</p>`}
    </section>
    <section data-ai-panel="2" hidden>
      <h3 tabindex="-1" data-manual-prompt-title>${sourceImport ? "Review trip preferences" : "Review the prompt"}</h3>
      ${sourceImport ? `${inspirationPreferences(trip, draft)}${inspirationPanel(draft, { compact: true, showGuide: false })}` : '<p class="ai-flow-intro" data-manual-prompt-description></p>'}
      <details class="ai-prompt-template" open><summary>${sourceImport ? "Sample prompt · full template" : "Read the complete prompt"}</summary><p>${sourceImport ? `Your description or transcript fills <code>${SCRIPT_PLACEHOLDER}</code>.` : "Preview the prompt before copying."}</p><textarea id="ai-ready-prompt" readonly spellcheck="false" aria-label="AI prompt template">${e(template)}</textarea></details>
      <p class="field-hint">Next, choose your AI and copy the ready-to-use prompt.</p>
    </section>
    <section data-ai-panel="3" hidden>
      <h3 tabindex="-1">Copy prompt and open your AI</h3>
      <p class="ai-flow-intro">Copy the prompt and paste it into your AI chat.</p>
      ${sourceImport ? "" : '<p class="field-hint" data-manual-chat-hint></p>'}
      <label class="field ai-provider-field">Your AI<select name="ai_provider"><option value="chatgpt">ChatGPT</option><option value="claude">Claude</option><option value="gemini">Gemini</option><option value="other">Another AI</option></select></label>
      <div class="ai-transfer-actions"><button type="button" class="btn ai-copy-prompt" id="copy-ai-prompt">${icon("copy")} ${sourceImport ? "Copy prompt + transcript" : "Copy prompt"}</button><button type="button" class="btn secondary" id="open-ai-window">Open AI ↗</button></div>
      <details id="ai-manual-copy" class="ai-prompt-template" hidden open><summary>Full prompt for manual copying</summary><textarea id="ai-copy-text" readonly spellcheck="false" aria-label="Complete prompt with your script"></textarea><button type="button" class="btn secondary sm" id="ai-copy-done">I’ve copied it</button></details>
      <p class="field-hint">Copy the full reply, then choose Next.</p>
    </section>
    <section data-ai-panel="4" hidden>
      <h3 tabindex="-1">Paste the AI reply</h3>
      <p class="ai-flow-intro">Review the imported plan before saving.</p>
      <div class="inspiration-text-heading"><label for="quick-plan-text">Final AI reply</label><button type="button" class="btn ghost sm" id="paste-plan">${icon("copy")} Paste reply</button></div>
      <textarea id="quick-plan-text" class="quick-plan-text" name="plan" maxlength="30000" aria-label="Final AI reply" placeholder="Paste the complete AI response here…">${e(initial)}</textarea>
      <p class="field-hint">Paste the full reply, then choose Review itinerary.</p>
    </section>
    <p id="ai-transfer-status" class="ai-flow-status" role="status" aria-live="polite"></p>
  </section>`;

  function mount(form) {
    form.classList.add("ai-plan-form");
    form.querySelector(".modal-actions").classList.add("sticky");
    const status = form.querySelector("#ai-transfer-status");
    const reply = form.elements.plan;
    const submit = form.querySelector('button[type="submit"]');
    const back = form.querySelector("#ai-step-back");
    const open = form.querySelector("#open-ai-window");
    const provider = form.elements.ai_provider;
    const transcript = form.elements.inspiration_text;
    reply.value = cleanPlanReply(reply.value);
    const updateReply = (text) => {
      if (text.length > 30000)
        throw new Error("Paste up to 30,000 characters at a time.");
      const cleaned = cleanPlanReply(text);
      reply.value = cleaned;
      reply.dispatchEvent(new Event("input", { bubbles: true }));
      status.textContent = "Reply pasted. Choose Review itinerary.";
    };
    reply.addEventListener("paste", (event) => {
      const text = event.clipboardData?.getData("text/plain");
      if (!text) return;
      event.preventDefault();
      try {
        updateReply(
          reply.value.slice(0, reply.selectionStart) +
            text +
            reply.value.slice(reply.selectionEnd),
        );
      } catch (error) {
        status.textContent = friendlyMessage(error);
      }
    });
    let copiedPrompt = "";
    const updateNavigation = () => {
      for (const button of form.querySelectorAll("[data-ai-step]")) {
        const target = Number(button.dataset.aiStep);
        button.setAttribute("aria-current", target === step ? "step" : "false");
        button.disabled = target > furthest;
      }
      open.disabled = !copiedPrompt;
    };
    const setStep = (value, { focus = true } = {}) => {
      step = value;
      furthest = Math.max(furthest, step);
      for (const panel of form.querySelectorAll("[data-ai-panel]"))
        panel.hidden = Number(panel.dataset.aiPanel) !== step;
      reply.required = step === 4;
      reply.disabled = step !== 4;
      if (transcript) {
        transcript.required = step === 2;
        transcript.disabled = step !== 2;
      }
      for (const choice of form.querySelectorAll('[name="manual_mode"]'))
        choice.disabled = step !== 1;
      back.hidden = step === 1;
      submit.hidden = false;
      submit.textContent =
        step === 4
          ? "Review itinerary"
          : [
              "",
              sourceImport ? "Next: paste transcript" : "Next: view prompt",
              "Next: choose AI",
              "Next: paste reply",
            ][step];
      status.textContent = "";
      form.querySelector(".form-error").hidden = true;
      updateNavigation();
      if (focus)
        form
          .querySelector(`[data-ai-panel="${step}"] h3`)
          .focus({ preventScroll: true });
      form.scrollTop = 0;
      form.closest("dialog").scrollTop = 0;
    };
    const source = sourceImport
      ? bindInspiration(form, draft, {
          status,
          changed: () => {
            form.querySelector("#ai-ready-prompt").value =
              buildInspirationTemplate(trip, draft);
            copiedPrompt = "";
            furthest = Math.min(furthest, 2);
            form.querySelector("#ai-manual-copy").hidden = true;
            if (step > 2) setStep(2);
            else updateNavigation();
          },
        })
      : { capture: () => draft };
    const currentPrompt = () => buildInspirationBrief(trip, source.capture());
    if (!sourceImport) {
      const updateManualMode = () => {
        const planning = draft.manualMode === "plan";
        form.querySelector("#ai-ready-prompt").value = buildInspirationTemplate(trip, draft);
        form.querySelector("[data-manual-prompt-title]").textContent = planning ? "Planning prompt" : "Formatting prompt";
        form.querySelector("[data-manual-prompt-description]").textContent = planning
          ? "Use this prompt to plan dates, travel, stays and activities with your AI."
          : "Paste this in the AI chat containing your finished plan. It formats the agreed itinerary without changing it.";
        form.querySelector("[data-manual-chat-hint]").textContent = planning
          ? "Refine the plan with your AI, then copy its final reply."
          : "Use the same AI chat where you agreed the itinerary, so the formatting prompt has your plan’s context.";
      };
      for (const choice of form.querySelectorAll('[name="manual_mode"]'))
        choice.onchange = () => {
          draft.manualMode = choice.value;
          copiedPrompt = "";
          furthest = 1;
          form.querySelector("#ai-manual-copy").hidden = true;
          updateManualMode();
          updateNavigation();
        };
      updateManualMode();
    }
    advance = () => {
      if (step === 4) {
        reply.value = cleanPlanReply(reply.value);
        return true;
      }
      try {
        if (step === 1 && !sourceImport && !draft.manualMode) {
          status.textContent = "Choose whether you already have a plan or want help planning.";
          form.querySelector('[name="manual_mode"]').focus();
          return false;
        }
        if (step === 2) currentPrompt();
        if (step === 3 && copiedPrompt !== currentPrompt()) {
          status.textContent =
            "Copy the prompt first, then open your AI and bring back its reply.";
          form.querySelector("#copy-ai-prompt").focus();
          return false;
        }
        setStep(step + 1);
      } catch (error) {
        status.textContent = friendlyMessage(error);
        transcript?.focus();
      }
      return false;
    };
    // Intermediate Next actions never invoke the itinerary parser or save records.
    form.addEventListener(
      "submit",
      (event) => {
        if (step === 4) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        advance();
      },
      true,
    );
    back.onclick = () => setStep(Math.max(1, step - 1));
    for (const button of form.querySelectorAll("[data-ai-step]"))
      button.onclick = () => {
        const target = Number(button.dataset.aiStep);
        if (target <= furthest) setStep(target);
      };
    provider.value = draft.aiProvider || "chatgpt";
    const updateProvider = () => {
      const name = {
        chatgpt: "ChatGPT",
        claude: "Claude",
        gemini: "Gemini",
        other: "your AI",
      }[provider.value];
      open.textContent = `Open ${name} ↗`;
    };
    updateProvider();
    provider.onchange = () => {
      draft.aiProvider = provider.value;
      updateProvider();
    };
    form.querySelector("#copy-ai-prompt").onclick = async (event) => {
      const button = event.currentTarget;
      if (button.disabled) return;
      let prompt;
      try {
        prompt = currentPrompt();
      } catch (error) {
        setStep(2);
        status.textContent = friendlyMessage(error);
        transcript?.focus();
        return;
      }
      button.disabled = true;
      try {
        await navigator.clipboard.writeText(prompt);
        if (!form.isConnected || step !== 3) return;
        if (prompt !== currentPrompt()) {
          status.textContent =
            "Your script or planning preferences changed. Copy the updated prompt before continuing.";
          return;
        }
        copiedPrompt = prompt;
        updateNavigation();
        form.querySelector("#ai-manual-copy").hidden = true;
        status.textContent =
          "Prompt copied. Paste it into your AI chat.";
      } catch {
        if (!form.isConnected || step !== 3) return;
        const manual = form.querySelector("#ai-manual-copy"),
          input = form.querySelector("#ai-copy-text");
        manual.hidden = false;
        input.value = prompt;
        input.focus();
        input.select();
        status.textContent =
          "Clipboard access is unavailable. Copy the selected full prompt with your keyboard, then choose I’ve copied it.";
      } finally {
        if (button.isConnected) button.disabled = false;
      }
    };
    form.querySelector("#ai-copy-done").onclick = () => {
      const manual = form.querySelector("#ai-copy-text").value;
      if (manual !== currentPrompt()) {
        status.textContent =
          "Your script or planning preferences changed. Copy the updated prompt before continuing.";
        return;
      }
      copiedPrompt = manual;
      updateNavigation();
      form.querySelector("#ai-manual-copy").hidden = true;
      status.textContent =
        "Paste the prompt into your AI chat.";
    };
    open.onclick = () => {
      if (!openAiChat(provider.value)) {
        status.textContent =
          "Open your AI and paste the prompt.";
        return;
      }
      status.textContent =
        "Copy your AI’s full reply, then choose Next.";
    };
    form.querySelector("#paste-plan").onclick = async () => {
      try {
        const text = await navigator.clipboard.readText();
        if (!form.isConnected || step !== 4) return;
        if (!text.trim())
          throw new Error(
            "Clipboard is empty. Copy the AI’s final reply first.",
          );
        updateReply(text);
      } catch (error) {
        if (!form.isConnected || step !== 4) return;
        status.textContent = /Clipboard is empty|30,000/.test(error.message)
          ? friendlyMessage(error)
          : "Clipboard access is unavailable. Paste the reply with your keyboard or Paste action.";
      }
      reply.focus();
    };
    setStep(step, { focus: false });
  }
  return { body, mount, advance: () => advance() };
}
