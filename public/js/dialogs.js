import { isTripAdmin, applyTripRoleControls } from "./trip-permissions.js";
import { TRIP_THEMES } from "./trip-context.js";
import { prepareProfilePhoto, validateProfilePhoto } from "./profile-photo.js";
import { normalizeChecklistItem, CHECKLIST_PRIORITIES, reminderLabel } from "./checklist.js";
import { confirmRemoval } from "./confirm.js";
import { hasItinerary, replacementGuard } from "./plan-replacement.js";
import { icon } from "./icons.js";
import { applyDialogTripTheme } from "./dialog-theme.js";
import { bindDecimalInputs, bindExpenseCategory } from "./expense-fields.js";
import { iconButton, initials, avatar, coverCredit } from "./views.js";
import {
  escapeHtml as e,
  CATEGORIES,
  CURRENCY_UNITS,
  datesBetween,
  validDate,
  dateLabel,
  today,
  toMinor,
  minorDecimal,
  money,
  convertMinor,
  splitExpense,
  tripCurrency,
  tripAmount,
  tripMoney,
  tripEntryRate,
  validateInrRate,
  allocateMinor,
  validateFile,
  safeUrl,
  validateEntrySchedule,
  planEntryMove,
  planEntryTimeEdit,
} from "./domain.js";
import { extractItinerary, parseItinerary } from "./importer.js";
import { createStopPicker, tagField, bindTags } from "./stop-picker.js";
import { parseQuickPlan, planTags } from "./quick-plan.js";
import { inspirationState } from "./plan-inspiration.js";
import { createAiPlanFlow } from "./ai-plan-flow.js";
import { aiPlanningPrompt, connectedAiProviders, connectedAiOptions, bindAiLaunch, aiPlanningRoute } from "./ai-launch.js";
import { bindAiConnect } from "./ai-connect.js";
import { config } from "../config.js";
import { createPlanLocator, MAX_PLAN_SEARCHES } from "./plan-places.js";
import { createPlanReview } from "./plan-review.js";
import { historyView } from "./finance-history.js";
import { EXPENSE_CATEGORIES, expenseCategory } from "./spending-stories.js";
import { createAttachmentPicker } from "./attachments.js";
import { createPdfDocumentViewer } from "./pdf-document-viewer.js";
import { createImageDocumentViewer } from "./image-document-viewer.js";
import { TRANSPORT_MODES, validateTransport, linkedDocuments } from "./transport.js";
import { documentTargetKind, documentUploadTargets } from "./document-upload-context.js";
import { defaultTripDate, bindTripDates } from "./trip-dates.js";
import { searchBanners, bannerSource } from "./banners.js";
import { TRIP_RESETS } from "./trip-reset.js";
import { friendlyMessage } from "./errors.js";
import {
  tripInvitation,
  invitationImage,
  invitationShareData,
} from "./trip-share.js";

const field = (label, name, value = "", type = "text", attrs = "", hint = "") =>
  `<label class="field">${label}<input type="${type}" name="${name}" value="${e(value)}" ${attrs}>${hint ? `<span class="field-hint">${hint}</span>` : ""}</label>`;
const area = (label, name, value = "", attrs = "") =>
  `<label class="field">${label}<textarea name="${name}" ${attrs}>${e(value)}</textarea></label>`;
const select = (label, name, items, value = "", attrs = "") =>
  `<label class="field">${label}<select name="${name}" ${attrs}>${items.map(([id, text]) => `<option value="${e(id)}" ${id === value ? "selected" : ""}>${e(text)}</option>`).join("")}</select></label>`;
const categories = CATEGORIES.map((c) => [c[0], c[1]]);
const val = (form, name) => form.elements.namedItem(name)?.value || "";
const checked = (form, name) => Boolean(form.elements.namedItem(name)?.checked);
const zones = () =>
  `<datalist id="timezones">${["UTC", ...new Set(Intl.supportedValuesOf?.("timeZone") || ["Asia/Kolkata", "Asia/Tokyo", "Europe/London", "America/New_York"])].map((z) => `<option value="${e(z)}"></option>`).join("")}</datalist>`;
const timezoneChoices = (selected) =>
  [
    ...new Set([
      "UTC",
      "Asia/Kolkata",
      selected,
      ...(Intl.supportedValuesOf?.("timeZone") || [
        "Asia/Tokyo",
        "Europe/London",
        "America/New_York",
      ]),
    ]),
  ]
    .filter(Boolean)
    .sort()
    .map((zone) => [zone, zone.replaceAll("_", " ")]);
const suggestedTripEnd = (start) => {
  if (!validDate(start)) return "";
  const date = new Date(`${start}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 4);
  return date.toISOString().slice(0, 10);
};

const currencies = () =>
  `<datalist id="currencies">${Object.keys(CURRENCY_UNITS)
    .map((c) => `<option value="${c}"></option>`)
    .join("")}</datalist>`;
const zoneValid = (z) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: z });
    return true;
  } catch {
    return false;
  }
};
const dateOptions = (s) => [
  ["", "Unscheduled"],
  ...datesBetween(s.trip.start_date, s.trip.end_date).map((date, i) => [
    date,
    `Day ${i + 1} · ${dateLabel(date)}`,
  ]),
];

export function createDialogs(ctx) {
  const modal = document.getElementById("modal");
  let cleanup = () => {},
    focusBefore = null;
  function error(form, message) {
    const el = form.querySelector(".form-error");
    el.textContent = friendlyMessage(message);
    el.hidden = false;
    el.focus();
  }
  function present({
    title,
    description = "",
    body,
    label = "Save changes",
    submit,
    onMount,
    wide = false,
    onClose = () => {},
    actions = "",
    allowOffline = false,
    refreshAfterSubmit = true,
  }) {
    cleanup();
    cleanup = onClose;
    focusBefore = document.activeElement;
    modal.className = wide ? "modal-wide" : "";
    modal.innerHTML = `<div class="modal-header"><div><h2 id="modal-title">${title}</h2>${description ? `<p>${description}</p>` : ""}</div>${iconButton("close", "Close dialog", "close-modal")}</div><form class="modal-body"><div class="dialog-content">${body}</div><div class="form-error" role="alert" tabindex="-1" hidden></div><div class="modal-actions">${actions}<span class="spacer"></span><button type="button" class="btn secondary" data-action="close-modal">${submit ? "Cancel" : "Close"}</button>${submit ? `<button class="btn" type="submit">${label}</button>` : ""}</div></form>`;
    modal.onclose = () => {
      // A queued close event can arrive after another dialog has opened.
      if (modal.open) return;
      cleanup();
      cleanup = () => {};
      requestAnimationFrame(() => {
        if (modal.open) return;
        if (focusBefore?.isConnected)
          focusBefore.focus({ preventScroll: true });
        else document.getElementById("main")?.focus({ preventScroll: true });
      });
    };
    applyDialogTripTheme(modal);
    if (!modal.open) modal.showModal();
    const form = modal.querySelector("form");
    bindTripDates(form, () => form.dataset.tripStart !== undefined
      ? { start_date: form.dataset.tripStart } : ctx.snapshot()?.trip);
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (!navigator.onLine && !allowOffline && !ctx.store.local) {
        error(form, "You’re offline. Reconnect before saving.");
        return;
      }
      const btn = form.querySelector("button[type=submit]");
      if (btn?.disabled) return;
      const before = btn?.innerHTML;
      if (btn) {
        btn.disabled = true;
        btn.textContent = "Working…";
      }
      form.querySelector(".form-error").hidden = true;
      try {
        const result = await submit?.(form);
        // An upload/import may have been cancelled, or another dialog opened,
        // while the request was in flight. Never close that newer dialog.
        if (!form.isConnected) return;
        if (result !== false) {
          modal.close();
          if (result?.navigate) await ctx.navigate(result.navigate);
          else if (submit && refreshAfterSubmit) await ctx.refresh();
        }
      } catch (err) {
        if (err.name !== "AbortError")
          error(form, err);
      } finally {
        if (btn?.isConnected) {
          btn.disabled = false;
          btn.innerHTML = before;
        }
      }
    };
    bindDecimalInputs(form);
    onMount?.(form);
    applyTripRoleControls(form,ctx.snapshot(),ctx.store.user);
    modal.scrollTop = 0;
    form.scrollTop = 0;
    requestAnimationFrame(() => { if (form.isConnected) { modal.scrollTop = 0; form.scrollTop = 0; } });
    return form;
  }
  function confirm(title, text, fn, label = "Confirm", allowOffline = false) {
    present({
      title,
      description: text,
      body: "",
      label,
      submit: fn,
      allowOffline,
    });
  }

  function checklist(item = null) {
    const s = ctx.snapshot(), original = item ? { ...item } : null;
    const minutes = item?.remind_before_minutes;
    const reminder = minutes == null ? "none" : minutes === 0 ? "0" : minutes === 1440 ? "1440" : "custom";
    return present({
      title: item ? "Edit checklist item" : "Add checklist item",
      description: "Keep a task for everyone, or just for you.",
      body: `${field("Task", "title", item?.title || "", "text", 'required maxlength="200" autofocus')}${select("Who can see this?", "checklist_visibility", [["shared","Everyone on this trip"],["private","Only me"]], item?.private ? "private" : "shared")}${item && item.created_by !== ctx.store.user.id ? '<p class="field-hint">Only the person who added a task can change its visibility.</p>' : ""}${area("Notes · optional", "notes", item?.notes || "", 'rows="2" maxlength="2000"')}<div class="form-grid">${select("Priority", "priority", CHECKLIST_PRIORITIES, item?.priority || "normal")}${field("Date · optional", "due_date", item?.due_date || "", "date")}${field("Time · optional", "due_time", item?.due_time?.slice(0,5) || "", "time")}${field("Timezone", "timezone", item?.timezone || s.trip.timezone, "text", 'required list="timezones"')}${select("Remind me", "reminder", [["none","No reminder"],["0","On time"],["1440","1 day before"],["custom","Custom hours before"]], reminder)}<label class="field" id="checklist-hours-field" ${reminder === "custom" ? "" : "hidden"}>Hours before<input type="number" name="reminder_hours" value="${minutes > 0 ? minutes/60 : 1}" min="0.0166666667" max="8760" step="any"></label></div>${zones()}<p class="field-hint">Reminder times follow the selected timezone. Enable reminders in Checklist on each device. Private tasks and their reminders are only visible to you.</p>`,
      onMount: form => {
        if (original && original.created_by !== ctx.store.user.id) form.elements.checklist_visibility.disabled = true;
        const update = () => {
          form.querySelector("#checklist-hours-field").hidden = val(form,"reminder") !== "custom";
          form.elements.reminder_hours.required = val(form,"reminder") === "custom";
          form.elements.due_date.required = form.elements.due_time.required = val(form,"reminder") !== "none";
        };
        form.elements.reminder.addEventListener("change",update); update();
      },
      submit: async form => {
        const reminder = val(form,"reminder");
        const data = normalizeChecklistItem({ title:val(form,"title"), notes:val(form,"notes"), private:val(form,"checklist_visibility") === "private", priority:val(form,"priority"), due_date:val(form,"due_date"), due_time:val(form,"due_time"), timezone:val(form,"timezone"), completed:original?.completed || false,
          remind_before_minutes: reminder === "none" ? null : reminder === "custom" ? Math.round(Number(val(form,"reminder_hours"))*60) : Number(reminder) }, s.trip.timezone);
        await ctx.store.saveChecklist(s.trip.id,data,original);
        ctx.toast(original ? "Checklist updated." : "Checklist item added.");
      },
    });
  }

  async function resetTrip(scope) {
    const s = ctx.snapshot(), option = TRIP_RESETS[scope];
    if (!s || !option) return;
    if (!navigator.onLine && !ctx.store.local) throw new Error("Reconnect before resetting a trip.");
    const owner = ctx.store.user.id;
    const preview = await ctx.store.previewTripReset(s.trip.id, scope);
    if (ctx.store.user?.id !== owner || ctx.snapshot()?.trip.id !== s.trip.id) return;
    const labels = [
      ["entries", "Visits & stays"], ["transports", "Transport connections"],
      ...(scope !== "itinerary" ? [["places", "Saved places"]] : []),
      ...(scope === "all" ? [["documents", "Documents visible to you"], ["expenses", "Expenses"], ["settlements", "Settlements"], ["checklist", "Checklist items"]] : []),
    ];
    present({
      title: `${option.title}?`,
      description: e(s.trip.name),
      body: `<p class="reset-description">${option.description}</p><dl class="reset-counts">${labels.map(([key, label]) => `<div><dt>${label}</dt><dd>${preview.counts[key] || 0}</dd></div>`).join("")}</dl>${scope === "all" ? '<p class="form-note">Files remain in Google Drive and My uploads. Expenses and settlements remain in History but cannot be restored. Payments are not reversed.</p>' : ""}<p class="form-note">This affects everyone and cannot be undone.</p>${field("Type RESET to confirm", "confirm_reset", "", "text", 'required autocomplete="off" spellcheck="false" autocapitalize="characters" pattern="RESET" placeholder="RESET"')}`,
      label: option.label,
      onMount: (form) => form.querySelector('button[type="submit"]').classList.add("danger"),
      submit: async (form) => {
        if (val(form, "confirm_reset").trim() !== "RESET") throw new Error("Type RESET to confirm.");
        if (ctx.store.user?.id !== owner || ctx.snapshot()?.trip.id !== s.trip.id) throw new Error("Reopen the trip before resetting it.");
        await ctx.store.resetTrip(s.trip.id, scope, preview.token);
        ctx.toast(scope === "all" ? "Trip content cleared. Your trip details and people are still here." : scope === "places" ? "Places and their itinerary entries removed." : "Itinerary reset. Your saved places are still here.");
      },
    });
  }

  function trip(existing, { planWithAi = false } = {}) {
    const start = today();
    const t = existing || {
      name: "",
      destinations: "",
      start_date: start,
      end_date: suggestedTripEnd(start),
      currency: "INR",
      timezone:
        Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata",
      tags: [],
      maps_enabled: true,
    };
    let tripTags,
      banner = t.banner || {},
      searchController = null,
      uploadController = null,
      previewUrl = null,
      selectionVersion = 0;
    const locked =
      existing &&
      (ctx.snapshot().expenses.length || ctx.snapshot().settlements.length);
    const names = new Intl.DisplayNames(["en"], { type: "currency" });
    const codes = [
      "INR",
      ...Object.keys(CURRENCY_UNITS)
        .filter((c) => c !== "INR")
        .sort(),
    ];
    const quotes = new Map([
      ["INR", "1"],
      [t.currency, t.currency === "INR" ? "1" : t.inr_rate || ""],
    ]);
    if (tripCurrency(t) !== t.currency)
      quotes.set(tripCurrency(t), t.display_inr_rate || "");
    present({
      title: existing ? "Make this trip yours" : "Where are we off to?",
      description: existing
        ? "Update your trip details."
        : "Choose destinations, dates and currency.",
      label: existing ? "Save trip" : "Create trip",
      body: `<div class="form-grid">${field("Trip name", "name", t.name, "text", 'required maxlength="120" placeholder="A week of getting wonderfully lost"')}${field("Destinations", "destinations", t.destinations, "text", 'maxlength="500" placeholder="A city, a country, or a few of each"')}${field("Start date", "start_date", t.start_date, "date", "required")}${field("End date", "end_date", t.end_date, "date", "required")}${select(
        "Trip currency",
        "currency",
        codes.map((c) => [c, `${c} · ${names.of(c) || c}`]),
        tripCurrency(t),
        "required",
      )}${select("Default timezone", "timezone", timezoneChoices(t.timezone), t.timezone, "required")}<div id="trip-rate-field">${field("INR conversion rate", "display_inr_rate", "", "text", 'inputmode="decimal" maxlength="30" placeholder="e.g. 100"')}</div><div id="trip-base-rate-field">${field("Existing expense conversion rate", "inr_rate", "", "text", 'inputmode="decimal" maxlength="30"', `Used to convert costs already recorded in ${t.currency}.`)}</div>${tagField("Travel styles & tags")}<label class="check-field"><input type="checkbox" name="maps_enabled" ${t.maps_enabled ? "checked" : ""}>Enable maps and place search</label></div><section class="banner-editor"><div class="row between"><h3>Give your trip a cover</h3><button type="button" class="btn ghost sm" id="clear-banner">Use illustration</button></div><div class="banner-current"><img id="banner-current-image" src="${e(bannerSource(t))}" alt="Selected trip banner"><div id="banner-selected-credit">${coverCredit(t)}</div></div><div class="row"><input name="banner_keyword" aria-label="Banner image keyword" placeholder="Image keyword, e.g. Kyoto temples" value="${e(t.destinations)}"><button type="button" class="btn secondary sm" id="find-banner">Find free photos</button></div><p class="settings-help">Search by destination or keyword.</p><div id="banner-results" class="banner-results" aria-live="polite"></div><label class="field">Or upload your own banner<input type="file" name="banner_file" accept="image/jpeg,image/png,.jpg,.jpeg,.png"></label><p class="settings-help">JPEG or PNG · max 5 MB</p><p id="banner-upload-status" class="settings-help" role="status"></p></section>${zones()}${existing ? '<p class="form-note" style="margin-top:16px">Existing activities are kept when dates change.</p>' : ""}`,
      onClose: () => {
        searchController?.abort();
        uploadController?.abort();
        if (previewUrl) URL.revokeObjectURL(previewUrl);
      },
      onMount: (form) => {
        tripTags = bindTags(form, t.tags);
        const startInput = form.elements.start_date,
          endInput = form.elements.end_date;
        endInput.min = startInput.value;
        startInput.addEventListener("change", () => {
          if (!validDate(startInput.value)) return;
          endInput.min = startInput.value;
          endInput.value = suggestedTripEnd(startInput.value);
          endInput.focus({ preventScroll: true });
          try {
            endInput.showPicker?.();
          } catch {
            // Browsers without programmatic pickers keep the end field focused.
          }
        });
        const currencyInput = form.elements.currency,
          rateInput = form.elements.display_inr_rate,
          baseRateInput = form.elements.inr_rate;
        let selectedCurrency = currencyInput.value;
        const showRates = () => {
          const currency = currencyInput.value;
          const needsBaseRate = Boolean(
            locked && t.currency !== "INR" && currency !== t.currency,
          );
          form.querySelector("#trip-rate-field").hidden = currency === "INR";
          form.querySelector("#trip-base-rate-field").hidden = !needsBaseRate;
          rateInput.required = currency !== "INR";
          baseRateInput.required = needsBaseRate;
          rateInput.closest("label").firstChild.textContent =
            `1 ${currency} = how many INR?`;
          baseRateInput.closest("label").firstChild.textContent =
            `1 ${t.currency} = how many INR?`;
          rateInput.value = quotes.get(currency) || "";
          baseRateInput.value = quotes.get(t.currency) || "";
          selectedCurrency = currency;
        };
        currencyInput.addEventListener("change", () => {
          quotes.set(selectedCurrency, rateInput.value);
          showRates();
        });
        rateInput.addEventListener("input", () =>
          quotes.set(currencyInput.value, rateInput.value),
        );
        baseRateInput.addEventListener("input", () =>
          quotes.set(t.currency, baseRateInput.value),
        );
        showRates();
        const image = form.querySelector("#banner-current-image"),
          credit = form.querySelector("#banner-selected-credit"),
          previewStatus = form.querySelector("#banner-upload-status"),
          results = form.querySelector("#banner-results"),
          searchButton = form.querySelector("#find-banner");
        const resetSearch = () => {
          searchController?.abort();
          searchController = null;
          searchButton.disabled = false;
          searchButton.textContent = "Find free photos";
          results.removeAttribute("aria-busy");
        };
        const show = () => {
          image.src = bannerSource({ banner });
          credit.innerHTML = coverCredit({ banner });
          previewStatus.textContent = "";
        };
        if (banner.kind === "upload")
          ctx.store
            .bannerFile(banner.document_id)
            .then((blob) => {
              if (!image.isConnected || selectionVersion) return;
              previewUrl = URL.createObjectURL(blob);
              image.src = previewUrl;
            })
            .catch(() => {
              if (image.isConnected && !selectionVersion)
                previewStatus.textContent =
                  "Uploaded cover preview unavailable";
            });
        form.querySelector("#clear-banner").onclick = async () => {
          if (
            (banner.kind || form.elements.banner_file.files.length) &&
            !(await confirmRemoval(
              "Remove this cover?",
              "The illustration will replace this cover when you save. Uploaded files stay in Documents.",
              "Use illustration",
            ))
          )
            return;
          selectionVersion++;
          resetSearch();
          results.textContent = "";
          banner = {};
          form.elements.banner_file.value = "";
          show();
        };
        searchButton.onclick = async () => {
          searchController?.abort();
          const controller = new AbortController();
          searchController = controller;
          searchButton.disabled = true;
          searchButton.textContent = "Finding photos…";
          results.setAttribute("aria-busy", "true");
          results.textContent = "Finding a cover for your kind of trip…";
          try {
            const rows = await searchBanners(
              val(form, "banner_keyword") || val(form, "destinations"),
              controller.signal,
            );
            if (!results.isConnected || controller !== searchController) return;
            if (!rows.length) {
              results.textContent =
                "No landscape photos found. Try another keyword, or upload your own image.";
              return;
            }
            const choose = (i) => {
              selectionVersion++;
              banner = rows[i];
              form.elements.banner_file.value = "";
              show();
              results.querySelectorAll("button").forEach((b, n) => {
                b.classList.toggle("selected", n === i);
                b.setAttribute("aria-pressed", String(n === i));
              });
            };
            results.innerHTML = rows
              .map(
                (r, i) =>
                  `<button type="button" class="banner-choice" data-banner="${i}" aria-pressed="false" aria-label="Use ${e(r.title)}"><img src="${e(r.url)}" alt="${e(r.title)}" loading="lazy"><span class="banner-choice-credit">${e(r.artist)}</span></button>`,
              )
              .join("");
            results
              .querySelectorAll("button")
              .forEach(
                (b) => (b.onclick = () => choose(Number(b.dataset.banner))),
              );
            choose(0);
          } catch (err) {
            if (
              err.name !== "AbortError" &&
              results.isConnected &&
              controller === searchController
            )
              results.textContent = friendlyMessage(err);
          } finally {
            if (results.isConnected && controller === searchController)
              resetSearch();
          }
        };
        form.elements.banner_keyword.addEventListener("keydown", (event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            if (!searchButton.disabled) searchButton.click();
          }
        });
        if (ctx.store.local) {
          form.elements.banner_file.disabled = true;
          form.elements.banner_file.closest("label").firstChild.textContent = "Sign in to upload a banner · free photo search is available without an account";
        }
        form.elements.banner_file.onchange = () => {
          const file = form.elements.banner_file.files[0];
          if (!file) return;
          try {
            const mime = validateFile(file);
            if (
              !["image/jpeg", "image/png"].includes(mime) ||
              file.size > 5 * 1024 * 1024
            )
              throw new Error("Choose a JPEG or PNG banner up to 5 MB.");
            selectionVersion++;
            resetSearch();
            results.textContent = "";
            if (previewUrl) URL.revokeObjectURL(previewUrl);
            previewUrl = URL.createObjectURL(file);
            image.src = previewUrl;
            credit.innerHTML = "";
            previewStatus.textContent = "";
          } catch (err) {
            form.elements.banner_file.value = "";
            error(form, err);
          }
        };
      },
      submit: async (form) => {
        const selectedCurrency = val(form, "currency").toUpperCase(),
          currency = locked ? t.currency : selectedCurrency,
          displayRate =
            selectedCurrency === "INR"
              ? "1"
              : validateInrRate(val(form, "display_inr_rate")),
          baseRate =
            currency === "INR"
              ? "1"
              : currency === selectedCurrency
                ? displayRate
                : validateInrRate(val(form, "inr_rate"));
        const data = {
          ...t,
          name: val(form, "name").trim(),
          destinations: val(form, "destinations").trim(),
          start_date: val(form, "start_date"),
          end_date: val(form, "end_date"),
          currency,
          display_currency: selectedCurrency,
          inr_rate: baseRate,
          display_inr_rate: displayRate,
          timezone: val(form, "timezone"),
          tags: tripTags.read(),
          maps_enabled: checked(form, "maps_enabled"),
          banner,
        };
        datesBetween(data.start_date, data.end_date);
        toMinor("1", data.currency);
        if (!zoneValid(data.timezone))
          throw new Error("Choose a valid timezone from the suggestions.");
        if (!data.name) throw new Error("Give your trip a name.");
        const file = form.elements.banner_file.files[0];
        const upload = async (id) => {
          uploadController = new AbortController();
          const status = form.querySelector("#banner-upload-status");
          const doc = await ctx.store.upload(
            id,
            file,
            { kind: "other", private: false, date: null, place_id: null },
            (n, message) =>
              (status.textContent =
                message || (n === 100
                  ? "Finishing banner upload…"
                  : `Uploading banner: ${n}%`)),
            uploadController.signal,
          );
          return { kind: "upload", document_id: doc };
        };
        if (existing) {
          if (file) data.banner = await upload(t.id);
          await ctx.store.saveTrip(t.id, data, t.version);
          ctx.toast("Trip updated.");
        } else {
          const id = await ctx.store.createTrip(data);
          if (file)
            try {
              const uploaded = await upload(id);
              await ctx.store.setBanner(id, uploaded, 1);
            } catch (err) {
              ctx.toast(
                `Trip created. Banner was not attached: ${friendlyMessage(err)} You can change the cover from Edit trip.`,
                true,
              );
            }
          return { navigate: `/trips/${id}${planWithAi ? "?plan=prompt" : ""}` };
        }
      },
    });
  }

  function place(existing, defaults = {}) {
    const s = ctx.snapshot();
    let persisted = existing;
    const attachments = createAttachmentPicker({ store: ctx.store, snapshot: s, target: existing });
    const picker = createStopPicker({
      snapshot: s,
      place: existing,
      defaults,
      attachments: attachments.body,
      reserve: () => ctx.store.reserveMapSearch(s.trip.id),
    });
    present({
      title: existing ? "Edit place" : "Add a place",
      description: s.trip.maps_enabled
        ? "Find a place, then add the little details."
        : "Start with a name, then make it yours.",
      body: picker.body + (document.documentElement.hasAttribute("data-journey-beta") ? select("Assign a day (optional)","assign_date",[["","Keep in saved places"],...dateOptions(s).filter(([id])=>id)],"") : ""),
      label: "Save place",
      actions: existing
        ? '<button type="button" class="btn ghost sm" id="remove-place">Remove from saved places</button>'
        : "",
      onClose: () => { picker.close(); attachments.close(); },
      onMount: (form) => {
        picker.mount(form);
        attachments.mount(form);
        const remove = form.querySelector("#remove-place");
        if (remove) {
          remove.textContent = existing.deleted
            ? "Restore to saved places"
            : "Remove from saved places";
          remove.onclick = () =>
            confirm(
              existing.deleted
                ? "Restore this place?"
                : "Remove this saved place?",
              existing.deleted
                ? "This place will appear in Places again."
                : "Existing itinerary visits are retained.",
              () =>
                ctx.store.setDeleted(
                  s.trip.id,
                  "places",
                  persisted,
                  !persisted.deleted,
                ),
              existing.deleted ? "Restore place" : "Remove saved place",
            );
        }
      },
      submit: async (form) => {
        attachments.validate();
        const data = picker.read().data;
        const id = await ctx.store.savePlace(s.trip.id, data, persisted);
        persisted = { ...persisted, ...data, id, version: (persisted?.version || 0) + 1 };
        picker.remember(persisted);
        try { await attachments.save(id); }
        catch (error) { if (error.name === "AbortError") throw error; await ctx.refresh(); throw new Error(`Place saved. Finish attaching the file here: ${friendlyMessage(error)}`); }
        const date=val(form,"assign_date");
        if(date&&!s.entries.some(row=>!row.deleted&&row.place_id===id&&row.date===date))await ctx.store.saveEntry(s.trip.id,{place_id:id,date,time:null,notes:"",position:s.entries.filter(row=>!row.deleted&&row.date===date).length,visited:false});
        ctx.toast("Place saved.");
      },
    });
  }
  function activity(existing, defaults = {}) {
    const s = ctx.snapshot();
    let persisted = existing;
    const item = existing || {
      place_id: defaults.place_id || "",
      date: defaults.date || "",
      time: defaults.date ? "11:00" : "",
      duration: "",
      notes: "",
      position: s.entries.length,
      visited: false,
    };
    const p = s.places.find((place) => place.id === item.place_id);
    const isStay = (p?.category || defaults.category) === "stays";
    const transportEntry = (p?.category || defaults.category) === "transport";
    const attachments = createAttachmentPicker({ store: ctx.store, snapshot: s, target: p });
    const schedule = `<details class="stop-schedule" ${item.date || ["stays", "transport"].includes(p?.category) ? "open" : ""}><summary><span id="schedule-title">Day & time</span></summary><div class="form-grid">${select("Day", "date", dateOptions(s), item.date || "")}${field("Start time · local", "time", item.time?.slice(0, 5) || "", "time")}${field("Duration in minutes", "duration", item.duration ?? "", "number", 'min="0" max="10080" step="1"')}${transportEntry ? field("Departure timezone", "departure_timezone", item.departure_timezone || s.trip.timezone, "text", 'list="timezones"') : ""}<div class="full period-end"><div class="form-grid">${field("End date", "arrival_date", item.arrival_date || "", "date")}${field("End time · local", "arrival_time", item.arrival_time?.slice(0, 5) || "", "time")}${transportEntry ? field("Arrival timezone", "arrival_timezone", item.arrival_timezone || s.trip.timezone, "text", 'list="timezones"') : ""}</div><p class="settings-help" id="period-explanation"></p></div></div></details>${zones()}`;
    const picker = createStopPicker({
      snapshot: s,
      place: p,
      defaults,
      activity: true,
      notes: item.notes,
      schedule,
      attachments: attachments.body,
      onChoose: (place) => attachments.setTarget(place),
      reserve: () => ctx.store.reserveMapSearch(s.trip.id),
    });
    present({
      title: isStay ? existing ? "Edit stay" : "Add a stay" : existing ? "Edit stop" : "Add a stop",
      description: isStay
        ? "Add check-in, check-out and booking details."
        : s.trip.maps_enabled
          ? "Search for a place."
          : "Name your stop or choose somewhere you’ve saved.",
      body: picker.body,
      label: isStay ? existing ? "Save stay" : "Add stay" : existing ? "Save stop" : "Add stop",
      actions: existing
        ? `<button type="button" class="btn ghost sm" id="remove-entry">${isStay ? "Remove this stay" : "Remove this visit"}</button>`
        : "",
      onClose: () => { picker.close(); attachments.close(); },
      onMount: (form) => {
        picker.mount(form);
        attachments.mount(form);
        if (isStay) form.elements.category.closest("label").hidden = true;
        const updateSchedule = () => {
          const kind = val(form, "category"),
            stay = kind === "stays",
            transport = kind === "transport",
            period = stay || transport;
          const label = (name, value) => {
            form.elements[name].closest("label").firstChild.textContent = value;
          };
          label("notes", stay ? "Stay notes" : "Visit notes");
          form.elements.notes.placeholder = stay ? "Check-in details or a booking reminder…" : "When to go, what to try…";
          form.querySelector("#schedule-title").textContent = stay
            ? "Check-in & checkout"
            : transport
              ? "Departure & arrival"
              : "Day & time";
          label(
            "date",
            stay ? "Check-in day" : transport ? "Departure day" : "Day",
          );
          label(
            "time",
            stay
              ? "Check-in time · local"
              : transport
                ? "Departure time · local"
                : "Start time · local",
          );
          label("arrival_date", stay ? "Checkout date" : "Arrival date");
          label(
            "arrival_time",
            stay ? "Checkout time · local" : "Arrival time · local",
          );
          if (transportEntry) label("departure_timezone", "Departure timezone");
          form.querySelector(".period-end").hidden = !period;
          if (transportEntry) form.elements.arrival_timezone.closest("label").hidden = !transport;
          form.elements.duration.closest("label").hidden = period;
          form.elements.arrival_date.required =
            period && Boolean(val(form, "date"));
          form.querySelector("#period-explanation").textContent = stay
            ? "Your stay and booking appear on each day card through checkout, even when collapsed. Stays do not count as visited stops."
            : "One journey appears on departure, in-transit, and arrival days. Times use their own local timezones.";
          if (period && val(form, "date") && !val(form, "arrival_date")) {
            const start = new Date(`${val(form, "date")}T12:00:00Z`);
            if (stay) start.setUTCDate(start.getUTCDate() + 1);
            form.elements.arrival_date.value = start.toISOString().slice(0, 10);
          }
          if (period) form.querySelector(".stop-schedule").open = true;
        };
        form.elements.category.addEventListener("change", updateSchedule);
        form.elements.date.addEventListener("change", () => {
          if (val(form, "date") && !val(form, "time")) form.elements.time.value = "11:00";
          updateSchedule();
        });
        updateSchedule();
        form.querySelector("#remove-entry")?.addEventListener("click", () =>
          confirm(
            isStay ? "Remove this stay?" : "Remove this visit?",
            isStay ? "Remove this stay from all its dates and its transport connections. Its saved location and booking files remain available." : "The place stays in your saved places. This removes this itinerary entry and its transport connections; ticket files stay available.",
            async () => {
              await ctx.store.setDeleted(s.trip.id, "entries", persisted || item, true);
              ctx.toast(isStay ? "Stay removed. Its location and files are still saved." : "Visit removed. Its place is still saved.");
            },
            isStay ? "Remove stay" : "Remove visit",
          ),
        );
      },
      submit: async (form) => {
        attachments.validate();
        const picked = picker.read();
        const data = {
          ...item,
          date: val(form, "date") || null,
          time: val(form, "time") || null,
          duration:
            val(form, "duration") === "" ? null : Number(val(form, "duration")),
          notes: picked.notes,
          arrival_date: val(form, "arrival_date") || null,
          arrival_time: val(form, "arrival_time") || null,
          departure_timezone: transportEntry ? val(form, "departure_timezone") : existing ? item.departure_timezone || "" : s.trip.timezone,
          arrival_timezone: transportEntry ? val(form, "arrival_timezone") : existing ? item.arrival_timezone || "" : s.trip.timezone,
        };
        const kind = picked.data.category;
        if (!["stays", "transport"].includes(kind)) {
          data.arrival_date = data.arrival_time = null;
          data.arrival_timezone = "";
        } else {
          data.duration = null;
          if (kind === "stays") data.arrival_timezone = data.departure_timezone;
        }
        for (const zone of [data.departure_timezone, data.arrival_timezone])
          if (zone && !zoneValid(zone))
            throw new Error("Choose valid timezones for this stop.");
        const departureZone =
          data.departure_timezone ||
          s.days.find((day) => day.date === data.date)?.timezone ||
          s.trip.timezone;
        const arrivalZone =
          data.arrival_timezone ||
          s.days.find((day) => day.date === data.arrival_date)?.timezone ||
          s.trip.timezone;
        validateEntrySchedule(
          {
            ...data,
            departure_timezone: departureZone,
            arrival_timezone: arrivalZone,
          },
          kind,
          s.trip.timezone,
        );
        let linked = picked.place;
        const changed =
          !linked ||
          Object.entries(picked.data).some(
            ([key, value]) =>
              JSON.stringify(value) !==
              JSON.stringify(
                linked[key] ??
                  (key === "tags"
                    ? []
                    : ["lat", "lng"].includes(key)
                      ? null
                      : ""),
              ),
          );
        if (changed) {
          const id = await ctx.store.savePlace(s.trip.id, picked.data, linked);
          linked = {
            ...linked,
            ...picked.data,
            id,
            version: linked ? linked.version + 1 : 1,
          };
          // A failed visit save can be retried without creating another place.
          picker.remember(linked);
        }
        data.place_id = linked.id;
        const current = ctx.snapshot();
        const move = planEntryTimeEdit({ ...current, places: [...current.places.filter(place => place.id !== linked.id), linked] }, data, persisted);
        let id;
        if (move) {
          await ctx.store.moveEntry(s.trip.id, move);
          data.position = move.entry.position;
          id = move.entry.id;
        } else id = await ctx.store.saveEntry(s.trip.id, data, persisted);
        persisted = { ...data, id, version: (persisted?.version || 0) + 1 };
        try { await attachments.save(linked.id, { date: data.date }); }
        catch (error) { if (error.name === "AbortError") throw error; await ctx.refresh(); throw new Error(`${kind === "stays" ? "Stay" : "Stop"} saved. Finish attaching the file here: ${friendlyMessage(error)}`); }
        ctx.toast(kind === "stays" ? "Stay saved." : "Stop saved.");
      },
    });
  }
  function transport(existing, defaults = {}) {
    const s = ctx.snapshot();
    const stops = s.entries.filter((entry) => !entry.deleted && s.places.find((place) => place.id === entry.place_id)?.category !== "transport")
      .sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999") || a.position - b.position || a.id.localeCompare(b.id));
    if (stops.length < 2) return present({ title: "Connect two stops", body: '<p class="settings-help">Add at least two places to your itinerary, then connect them with a cab, bus, train or another way to get there.</p>' });
    const from = stops.find((entry) => entry.id === defaults.from_entry_id) || stops.find((entry) => entry.date === defaults.date) || stops[0];
    const to = stops.find((entry) => entry.id === defaults.to_entry_id && entry.id !== from.id) || stops[stops.indexOf(from) + 1] || stops.find((entry) => entry.id !== from.id);
    const x = existing || { from_entry_id: from.id, to_entry_id: to.id, mode: "cab", service: "", departure_date: defaults.date || from.date || s.trip.start_date,
      departure_time: "11:00", arrival_date: defaults.date || from.date || s.trip.start_date, arrival_time: "", departure_timezone: s.trip.timezone, arrival_timezone: s.trip.timezone, notes: "" };
    let persisted = existing;
    const attachments = createAttachmentPicker({ store: ctx.store, snapshot: s, kind: "transport", target: existing });
    const stopOptions = stops.map((entry) => [entry.id, `${s.places.find((place) => place.id === entry.place_id)?.title || "Saved stop"} · ${entry.date ? dateLabel(entry.date) : "Ideas"}${entry.time ? ` · ${entry.time.slice(0, 5)}` : ""}`]);
    for (const id of [x.from_entry_id, x.to_entry_id]) if (!stops.some((entry) => entry.id === id)) stopOptions.push([id, "Removed stop · choose another"]);
    present({
      title: existing ? "Edit connection" : "A way between places",
      description: "Choose stops, timings and tickets.",
      label: existing ? "Save connection" : "Add transport",
      body: `<div class="transport-editor"><div class="form-grid">${select("From stop", "from_entry_id", stopOptions, x.from_entry_id, "required")}${select("To stop", "to_entry_id", stopOptions, x.to_entry_id, "required")}${select("Transport", "mode", TRANSPORT_MODES, x.mode, "required")}${field("Service / reference · optional", "service", x.service, "text", 'maxlength="120" placeholder="Train number, cab booking…"')}${field("Departure date", "departure_date", x.departure_date, "date", "required")}${field("Departure time · local", "departure_time", x.departure_time?.slice(0, 5), "time")}${field("Arrival date", "arrival_date", x.arrival_date, "date", "required")}${field("Arrival time · local", "arrival_time", x.arrival_time?.slice(0, 5), "time")}<label class="field full">Notes<input name="notes" value="${e(x.notes || "")}" maxlength="10000" placeholder="Platform, pickup spot, a little reminder…"></label></div><details><summary>Departure & arrival timezones</summary><div class="form-grid">${field("Departure timezone", "departure_timezone", x.departure_timezone, "text", 'required list="timezones"')}${field("Arrival timezone", "arrival_timezone", x.arrival_timezone, "text", 'required list="timezones"')}</div></details>${zones()}${attachments.body}</div>`,
      actions: existing ? '<button type="button" class="btn ghost sm" id="remove-transport">Remove connection</button>' : "",
      onClose: () => attachments.close(),
      onMount: (form) => {
        attachments.mount(form);
        let suggestedArrival = val(form, "departure_date"), dateTouched = false;
        form.elements.departure_date.onchange = () => {
          dateTouched = true;
          if (!val(form, "arrival_date") || val(form, "arrival_date") === suggestedArrival) form.elements.arrival_date.value = val(form, "departure_date");
          suggestedArrival = val(form, "departure_date");
          if (suggestedArrival && !val(form, "departure_time")) form.elements.departure_time.value = "11:00";
        };
        form.elements.from_entry_id.onchange = () => {
          if (!existing && !dateTouched) {
            const entry = stops.find((row) => row.id === val(form, "from_entry_id"));
            if (entry?.date) { form.elements.departure_date.value = entry.date; form.elements.arrival_date.value = entry.date; suggestedArrival = entry.date; }
          }
        };
        form.querySelector("#remove-transport")?.addEventListener("click", () => confirm("Remove this connection?", "Both places and the original ticket files stay in your trip.", () => ctx.store.setDeleted(s.trip.id, "transports", persisted, true), "Remove connection"));
      },
      submit: async (form) => {
        attachments.validate();
        const data = Object.fromEntries(["from_entry_id", "to_entry_id", "mode", "service", "departure_date", "departure_time", "arrival_date", "arrival_time", "departure_timezone", "arrival_timezone", "notes"].map((key) => [key, val(form, key)]));
        for (const key of ["departure_timezone", "arrival_timezone"]) if (!zoneValid(data[key])) throw new Error("Choose valid departure and arrival timezones.");
        validateTransport(data, s);
        const id = await ctx.store.saveTransport(s.trip.id, data, persisted);
        persisted = { ...data, id, version: (persisted?.version || 0) + 1 };
        try { await attachments.save(id, { date: data.departure_date }); }
        catch (error) { if (error.name === "AbortError") throw error; await ctx.refresh(); throw new Error(`Connection saved. Finish attaching the ticket here: ${friendlyMessage(error)}`); }
        ctx.toast("Connection saved.");
      },
    });
  }
  function day(date) {
    const s = ctx.snapshot(),
      d = s.days.find((d) => d.date === date);
    present({
      title: dateLabel(date, { weekday: "long", month: "long" }),
      description: "A little context for the whole day.",
      body: `<div class="stack">${area("Day notes", "notes", d.notes, 'maxlength="10000" placeholder="Weather backup, a local holiday, a reservation to remember…"')}${field("Day timezone", "timezone", d.timezone, "text", 'required list="timezones"')}</div>${zones()}`,
      submit: async (form) => {
        const timezone = val(form, "timezone");
        if (!zoneValid(timezone)) throw new Error("Choose a valid timezone.");
        await ctx.store.saveDay(
          s.trip.id,
          date,
          { timezone, notes: val(form, "notes") },
          d.version,
        );
      },
    });
  }
  function expense(existing) {
    const s = ctx.snapshot(),
      currency = tripCurrency(s.trip),
      x = existing || {
        title: "",
        date: defaultTripDate(s.trip),
        payer_id: ctx.store.user.id,
        currency: s.trip.currency,
        original_minor: 0,
        rate: "1",
        method: "equal",
        split_input: Object.fromEntries(
          s.participants.filter((p) => p.active).map((p) => [p.user_id, "1"]),
        ),
        notes: "",
      };
    const shownAmount = existing ? tripAmount(x.base_minor, s.trip) : 0;
    const shownSplits =
      existing && x.method === "exact"
        ? Object.fromEntries(
            allocateMinor(
              shownAmount,
              Object.fromEntries(
                x.splits.map((share) => [share.user_id, share.amount_minor]),
              ),
            ).map((share) => [
              share.user_id,
              minorDecimal(share.amount_minor, currency),
            ]),
          )
        : x.split_input;
    present({
      title: existing ? "A small correction." : "Who picked up the tab?",
      description: `All amounts use ${currency}, the currency set for this trip.`,
      allowOffline: true,
      label: existing ? "Save correction" : "Add expense",
      body: `<div class="form-grid">${field("What was it for?", "title", x.title, "text", 'required maxlength="200" placeholder="Dinner, the train, our little home…"')}${field("Expense date", "date", x.date, "date", "required")}${select(
        "Paid by",
        "payer_id",
        s.participants.map((p) => [
          p.user_id,
          p.display_name + (p.active ? "" : " · left trip"),
        ]),
        x.payer_id,
      )}${field(`Amount · ${currency}`, "amount", existing ? minorDecimal(shownAmount, currency) : "", "text", 'required inputmode="decimal" placeholder="0.00"')}${select(
        "Split method",
        "method",
        [
          ["equal", "Equally"],
          ["exact", `Exact amounts in ${currency}`],
          ["percentage", "By percentage"],
        ],
        x.method,
      )}${select("Category", "category", EXPENSE_CATEGORIES, expenseCategory(x.category)[0])}</div><div style="margin-top:20px"><div class="eyebrow">SHARED WITH</div>${s.participants.map((p) => `<label class="split-row"><input type="checkbox" data-person="${p.user_id}" ${p.user_id in x.split_input ? "checked" : ""}><span>${e(p.display_name)}${!p.active ? " · left trip" : ""}</span><input type="text" inputmode="decimal" aria-label="Share for ${e(p.display_name)}" data-share="${p.user_id}" value="${e(shownSplits[p.user_id] || "")}" placeholder="${x.method === "percentage" ? "%" : s.trip.currency}"></label>`).join("")}</div><div id="expense-preview" class="expense-preview" aria-live="polite">Enter an amount to see everyone’s share.</div><div style="margin-top:16px">${area("Notes", "notes", x.notes, 'maxlength="10000"')}</div>${currencies()}`,
      actions: existing
        ? '<button type="button" class="btn ghost sm" id="remove-expense">Remove expense</button>'
        : "",
      onMount: (form) => {
        bindExpenseCategory(form, { existing: Boolean(existing) });
        const dateInput = form.elements.date;
        dateInput.value = existing?.date || defaultTripDate(s.trip);
        dateInput.defaultValue = dateInput.value;
        const update = () => {
          const method = val(form, "method");
          form.querySelectorAll("[data-share]").forEach((el) => {
            el.hidden = method === "equal";
            el.disabled = method === "equal";
            el.placeholder = method === "percentage" ? "%" : currency;
          });
          const preview = form.querySelector("#expense-preview");
          try {
            const data = expenseData(form, s, existing);
            preview.textContent = `Total: ${tripMoney(data.base_minor, s.trip)} · ${data.splits.map((r) => `${initials(s.participants.find((p) => p.user_id === r.user_id)?.display_name || "?")} ${tripMoney(r.amount_minor, s.trip)}`).join(" · ")}`;
          } catch (err) {
            preview.textContent = friendlyMessage(err);
          }
        };
        form.addEventListener("input", update);
        form.addEventListener("change", update);
        update();
        form.querySelector("#remove-expense")?.addEventListener("click", () =>
          confirm(
            "Remove this expense?",
            "Balances will update. The expense and its immutable history remain available, and you can restore it.",
            async () => {
              await ctx.store.setDeleted(s.trip.id, "expenses", x, true);
            },
            "Remove expense",
            true,
          ),
        );
      },
      submit: async (form) => {
        await ctx.store.saveExpense(
          s.trip.id,
          expenseData(form, s, existing),
          existing,
        );
        ctx.toast(
          existing
            ? "Expense corrected. Change history preserved."
            : "Expense added. That’s the maths taken care of.",
        );
      },
    });
  }
  function expenseData(form, s, existing = null) {
    const shownCurrency = tripCurrency(s.trip),
      entered = toMinor(val(form, "amount"), shownCurrency),
      unchangedAmount =
        existing && entered === tripAmount(existing.base_minor, s.trip),
      currency = unchangedAmount ? existing.currency : shownCurrency,
      original_minor = unchangedAmount ? existing.original_minor : entered,
      rate = unchangedAmount ? existing.rate : tripEntryRate(s.trip),
      method = val(form, "method");
    let split_input = Object.fromEntries(
      [...form.querySelectorAll("[data-person]:checked")].map((el) => [
        el.dataset.person,
        method === "equal"
          ? "1"
          : form.querySelector(`[data-share="${el.dataset.person}"]`).value,
      ]),
    );
    const base_minor = unchangedAmount
      ? existing.base_minor
      : convertMinor(original_minor, currency, s.trip.currency, rate);
    if (method === "exact") {
      if (!entered && unchangedAmount && existing.method === "exact") {
        const ids = Object.keys(split_input).sort();
        if (
          ids.join() !== Object.keys(existing.split_input).sort().join() ||
          ids.some((id) => toMinor(split_input[id], shownCurrency) !== 0)
        )
          throw new Error(
            "This amount is smaller than one currency unit. Choose a finer currency before changing its exact shares.",
          );
        split_input = existing.split_input;
      } else {
        const enteredShares = splitExpense(
          entered,
          method,
          split_input,
          shownCurrency,
        );
        split_input = Object.fromEntries(
          allocateMinor(
            base_minor,
            Object.fromEntries(
              enteredShares.map((share) => [share.user_id, share.amount_minor]),
            ),
          ).map((share) => [
            share.user_id,
            minorDecimal(share.amount_minor, s.trip.currency),
          ]),
        );
      }
    }
    const splits = splitExpense(
      base_minor,
      method,
      split_input,
      s.trip.currency,
    );
    if (!val(form, "title").trim()) throw new Error("Describe this expense.");
    return {
      title: val(form, "title").trim(),
      category: val(form, "category") || "uncategorised",
      date: val(form, "date"),
      payer_id: val(form, "payer_id"),
      currency,
      original_minor,
      rate,
      method,
      split_input,
      notes: val(form, "notes"),
      base_currency: s.trip.currency,
      finance_epoch: s.trip.finance_epoch || 0,
      base_minor,
      splits,
    };
  }
  function settlement(defaults = {}) {
    const s = ctx.snapshot(),
      currency = tripCurrency(s.trip),
      people = s.participants.map((p) => [
        p.user_id,
        p.display_name + (p.active ? "" : " · left trip"),
      ]);
    if (people.length < 2) {
      ctx.toast("Invite another traveller before recording a settlement.");
      return;
    }
    present({
      title: "Record a settlement",
      allowOffline: true,
      description:
        "Record a transfer made outside the app. This does not send money.",
      label: "Record settlement",
      body: `<div class="form-grid">${select("Who paid?", "from_id", people, defaults.from_id || people[0][0])}${select("Who received it?", "to_id", people, defaults.to_id || people[1][0])}${field(`Amount in ${currency}`, "amount", defaults.amount_minor ? minorDecimal(tripAmount(defaults.amount_minor, s.trip), currency) : "", "text", 'required inputmode="decimal"')}${field("Transfer date", "date", defaultTripDate(s.trip, defaults.date), "date", "required")}<div class="full">${area("Notes", "notes", "", 'maxlength="10000" placeholder="Cash, bank transfer, a little IOU settled…"')}</div></div>`,
      submit: async (form) => {
        if (document.documentElement.hasAttribute('data-journey-beta') && ![val(form, "from_id"),val(form, "to_id")].includes(ctx.store.user?.id))
          throw new Error("Only the people making or receiving this payment can record it.");
        if (val(form, "from_id") === val(form, "to_id"))
          throw new Error("Choose two different people.");
        const entered = toMinor(val(form, "amount"), currency);
        if (entered < 1) throw new Error("Enter a positive settlement.");
        const amount_minor =
          defaults.amount_minor &&
          entered === tripAmount(defaults.amount_minor, s.trip)
            ? Number(defaults.amount_minor)
            : convertMinor(
                entered,
                currency,
                s.trip.currency,
                tripEntryRate(s.trip),
              );
        if (amount_minor < 1) throw new Error("Enter a positive settlement.");
        await ctx.store.saveSettlement(s.trip.id, {
          from_id: val(form, "from_id"),
          to_id: val(form, "to_id"),
          amount_minor,
          date: val(form, "date"),
          notes: val(form, "notes"),
          base_currency: s.trip.currency,
          finance_epoch: s.trip.finance_epoch || 0,
        });
        ctx.toast("Settlement recorded.");
      },
    });
  }

  async function history(entity = null) {
    const s = ctx.snapshot();
    let records = s.history;
    if (navigator.onLine && !s._offline) {
      const saved = await ctx.store.financeHistory(s.trip.id, entity);
      records = [
        ...s.history.filter(
          (h) => h.pending && (!entity || h.entity_id === entity),
        ),
        ...saved,
      ];
    }
    present({
      title: entity ? "Record history" : "Expense history",
      description:
        "See who changed what, and when.",
      body: historyView({ ...s, history: records }, entity),
    });
  }
  async function syncQueue() {
    const pending = await ctx.store.finance.pending();
    present({
      title: "Unsynced changes",
      description:
        "Reconnect to finish syncing. Stay signed in until all changes are saved.",
      body: pending.length
        ? pending
            .map(
              (op) =>
                `<article class="pending-change"><strong>${e(op.data.title || (op.action.includes("settlement") ? "Settlement" : "Expense change"))}</strong><p>${e(op.trip?.name || "Trip")} · ${op.error ? "Needs review" : "Waiting to sync"}</p>${op.error ? `<p class="form-error">${e(friendlyMessage(op.error))}</p>` : ""}<div class="row wrap">${op.error && navigator.onLine ? `<button type="button" class="btn secondary sm" data-review-pending="${op.id}" data-trip="${op.trip.id}">Review against latest</button>` : ""}<button type="button" class="btn ghost sm" data-discard-pending="${op.id}" data-trip="${op.trip.id}">Discard local changes for this item</button></div></article>`,
            )
            .join("")
        : "<p>Everything is synced.</p>",
      onMount: (form) => {
        form
          .querySelectorAll("[data-discard-pending]")
          .forEach(
            (b) =>
              (b.onclick = () =>
                confirm(
                  "Discard this item’s local changes?",
                  "Only unsynced changes to this item will be removed from this device. Recorded expenses and history stay intact.",
                  async () =>
                    ctx.store.finance.discard(
                      b.dataset.trip,
                      b.dataset.discardPending,
                    ),
                  "Discard local changes",
                  true,
                )),
          );
        form.querySelectorAll("[data-review-pending]").forEach(
          (b) =>
            (b.onclick = async () => {
              try {
                const { op, current, snapshot } =
                  await ctx.store.finance.inspect(
                    b.dataset.trip,
                    b.dataset.reviewPending,
                  );
                const name = (id) =>
                  snapshot.participants.find((person) => person.user_id === id)
                    ?.display_name || "Traveller";
                const amount = (minor, record) =>
                  record.base_currency &&
                  record.base_currency !== snapshot.trip.currency
                    ? money(minor, record.base_currency)
                    : tripMoney(minor, snapshot.trip);
                const describe = (x) =>
                  x
                    ? `<strong>${e(x.title || "Settlement")}</strong><p>${amount(x.base_minor ?? x.amount_minor ?? 0, x)}</p><p>${e(x.date || "")} · ${x.deleted ? "Removed / reversed" : "Active"}</p>${x.payer_id ? `<p>Paid by ${e(name(x.payer_id))}</p>` : `<p>${e(name(x.from_id))} → ${e(name(x.to_id))}</p>`}${
                        x.split_input
                          ? `<p>${e(x.method)} · ${Object.entries(x.split_input)
                              .map(
                                ([id, value]) =>
                                  `${e(name(id))}${x.method === "equal" ? "" : `: ${x.method === "percentage" ? `${e(value)}%` : amount(toMinor(value, x.base_currency || snapshot.trip.currency), x)}`}`,
                              )
                              .join(", ")}</p>`
                          : ""
                      }<p>${e(x.notes || "No notes")}</p>`
                    : "<p>No recorded item yet.</p>";
                const currencyChanged =
                  op.data.base_currency &&
                  op.data.base_currency !== snapshot.trip.currency;
                const draft = op.action.startsWith("delete_")
                  ? { ...current, ...op.data }
                  : op.data;
                present({
                  title: "Review before syncing",
                  description: currencyChanged
                    ? `The trip currency changed to ${snapshot.trip.currency}. Copy this draft if needed, discard it from the queue, and enter the amount in the current currency.`
                    : "Compare the latest saved record with your local change. Keeping yours explicitly applies it to the latest version.",
                  body: `<div class="review-comparison"><section><h3>Latest saved</h3>${describe(current)}</section><section><h3>Your change</h3>${describe(draft)}</section></div>`,
                  label: "Keep my change",
                  submit: currencyChanged
                    ? undefined
                    : async () =>
                        ctx.store.finance.retry(
                          b.dataset.trip,
                          op.id,
                          current?.version ?? null,
                        ),
                });
              } catch (error) {
                ctx.toast(friendlyMessage(error), true);
              }
            }),
        );
      },
    });
  }
  async function profile() {
    if (!ctx.store.user) return;
    if (navigator.onLine) await ctx.store.loadProfile();
    ctx.redraw?.();
    document.querySelector(".profile-trigger")?.focus({ preventScroll: true });
    const user = ctx.store.user,
      version = ctx.store.profile?.version || 1;
    let photo = null,
      removePhoto = false,
      previewUrl = "";
    present({
      title: "Your profile",
      label: "Save profile",
      actions: ctx.store.demo ? "" : '<a class="btn ghost sm" href="/connections">Connections</a>',
      body: `<div class="profile-photo-editor"><div id="profile-photo-preview">${avatar(user.name, user.name, user.avatar)}</div><div><label class="btn secondary sm" for="profile-photo-file">Choose photo</label><input id="profile-photo-file" type="file" name="profile_photo" accept="image/jpeg,image/png,image/webp" hidden><button type="button" class="btn ghost sm" id="remove-profile-photo">Remove photo</button><p class="settings-help">JPEG, PNG or WebP · max 5 MB</p></div></div><div class="stack"><dl class="profile-account-info"><div><dt>Name</dt><dd>${e(user.name)}</dd></div><div><dt>Email</dt><dd>${e(user.email || "Connect to view your Google email")}</dd></div></dl></div><section class="profile-drive"><div class="row between"><h3>Google Drive</h3><span class="pill neutral" id="profile-drive-badge">${ctx.store.driveConnected ? "Connected" : "Not connected"}</span></div><p id="profile-drive-status" class="settings-help">${e(ctx.store.driveError ? friendlyMessage(ctx.store.driveError) : "Your uploads use your own Drive storage.")}</p><div class="row wrap"><button type="button" class="btn secondary sm" data-action="reconnect-drive">Reconnect Drive</button><button type="button" class="btn ghost sm" id="revoke-drive">Revoke authorisation</button></div><div id="revoke-drive-confirmation" class="revoke-drive-confirmation" hidden><strong>Revoke this app’s Google authorisation?</strong><p>This stops app access to uploads in your Drive, including files you shared with trips. Files stay in Drive. Google may ask you to grant permission again at your next sign-in.</p><div class="row wrap"><button type="button" class="btn secondary sm" id="cancel-revoke-drive">Keep connected</button><button type="button" class="btn danger sm" id="confirm-revoke-drive">Revoke authorisation</button></div></div><a class="settings-help" href="https://myaccount.google.com/connections" target="_blank" rel="noopener">Manage app access in Google ↗</a></section>`,
      onClose: () => {
        if (previewUrl) URL.revokeObjectURL(previewUrl);
      },
      onMount: (form) => {
        const preview = form.querySelector("#profile-photo-preview");
        form.elements.profile_photo.addEventListener("change", () => {
          try {
            const file = form.elements.profile_photo.files[0];
            if (!file) return;
            validateProfilePhoto(file);
            if (previewUrl) URL.revokeObjectURL(previewUrl);
            previewUrl = URL.createObjectURL(file);
            photo = file;
            removePhoto = false;
            preview.innerHTML = avatar(user.name, user.name, previewUrl);
            form.querySelector(".form-error").hidden = true;
          } catch (err) {
            form.elements.profile_photo.value = "";
            error(form, err);
          }
        });
        form.querySelector("#remove-profile-photo").onclick = async () => {
          if (
            !(await confirmRemoval(
              "Remove profile photo?",
              "Your initials will appear instead when you save your profile.",
              "Remove photo",
            ))
          )
            return;
          if (previewUrl) URL.revokeObjectURL(previewUrl);
          previewUrl = "";
          photo = null;
          removePhoto = true;
          form.elements.profile_photo.value = "";
          preview.innerHTML = avatar(user.name);
        };
        const confirmation = form.querySelector("#revoke-drive-confirmation");
        form.querySelector("#revoke-drive").onclick = () => {
          confirmation.hidden = false;
          form.querySelector("#confirm-revoke-drive").focus();
        };
        form.querySelector("#cancel-revoke-drive").onclick = () => {
          confirmation.hidden = true;
          form.querySelector("#revoke-drive").focus();
        };
        form.querySelector("#confirm-revoke-drive").onclick = async (event) => {
          const button = event.currentTarget;
          if (!navigator.onLine) {
            error(form, "Reconnect before revoking Drive authorisation.");
            return;
          }
          button.disabled = true;
          button.textContent = "Revoking…";
          try {
            await ctx.store.revokeDrive();
            ctx.clearDrivePreviews?.();
            confirmation.hidden = true;
            form.querySelector("#profile-drive-badge").textContent =
              "Not connected";
            form.querySelector("#profile-drive-status").textContent =
              friendlyMessage(ctx.store.driveError);
            ctx.toast(
              "Drive authorisation revoked. Your files remain in Drive.",
            );
          } catch (err) {
            error(form, err);
          } finally {
            button.disabled = false;
            button.textContent = "Revoke authorisation";
          }
        };
      },
      submit: async (form) => {
        const name = user.name;
        const prepared = photo ? await prepareProfilePhoto(photo) : null;
        await ctx.store.saveProfile(
          { name, photo: prepared, removePhoto },
          version,
        );
        ctx.toast("Profile updated.");
      },
    });
  }
  function moveEntry(item) {
    const s = ctx.snapshot();
    if (!item || item.deleted) throw new Error("This idea changed. Reload the itinerary and try again.");
    const assigning = !item.date;
    present({
      title: assigning ? "Assign a day" : "Move this stop",
      description:
        assigning
          ? "Choose a day for this idea. Its notes, details and any saved stay or journey length are kept."
          : "Choose a day or keep it in Ideas. Stay lengths and journey times are retained when rescheduling.",
      body: select(
        assigning ? "Day" : "Move to",
        "date",
        [["", assigning ? "Choose a day…" : "Ideas · unscheduled"], ...dateOptions(s).slice(1)],
        item.date || "",
        assigning ? "required" : "",
      ),
      label: assigning ? "Assign day" : "Move stop",
      submit: async (form) => {
        const date = val(form, "date") || null;
        if (assigning && !date) throw new Error("Choose a day for this idea.");
        if (date === item.date) return;
        const move = planEntryMove(s, item.id, date);
        if (move) await ctx.store.moveEntry(s.trip.id, move);
        ctx.revealDay?.(date || "unscheduled");
      },
    });
  }
  function join(code = "") {
    present({
      title: "Join a trip",
      description: "Bring your people’s plans into your journal.",
      body: `<div class="join-code-panel"><span class="join-code-symbol">${icon("people")}</span><label for="trip-code">TRIP CODE</label><input id="trip-code" name="code" value="${e(code)}" required minlength="8" maxlength="8" autocomplete="off" autocapitalize="characters" spellcheck="false" pattern="[A-Za-z0-9]{8}" placeholder="AB12CD34" aria-describedby="trip-code-hint"><p id="trip-code-hint">8 letters and numbers, shared by a friend.</p></div>`,
      onMount: (form) => {
        form.closest("dialog").classList.add("join-dialog");
        const input = form.elements.code;
        input.addEventListener("input", () => {
          const caret = input.selectionStart;
          input.value = input.value.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
          input.setSelectionRange(
            Math.min(caret, input.value.length),
            Math.min(caret, input.value.length),
          );
        });
        input.addEventListener("paste", (event) => {
          event.preventDefault();
          input.value = event.clipboardData
            .getData("text")
            .replace(/[^A-Za-z0-9]/g, "")
            .slice(0, 8)
            .toUpperCase();
        });
        input.focus();
      },
      label: ctx.store.user ? "Join trip" : "Sign in with Google",
      submit: async (form) => {
        const value = val(form, "code").toUpperCase();
        if (!ctx.store.user || ctx.store.guest) {
          sessionStorage.setItem(
            "elsewhere-return",
            `/join?code=${encodeURIComponent(value)}`,
          );
          await ctx.store.signIn();
          return false;
        }
        const result = await ctx.store.joinTrip(value);
        if (result.status === "pending") {
          ctx.toast("Request sent. Any trip participant can approve it.");
          return { navigate: "/trips" };
        }
        return { navigate: `/trips/${result.trip_id}` };
      },
    });
  }
  async function upload({ chooseTrip = false } = {}) {
    const current = ctx.snapshot(), owner = ctx.store.user?.id;
    const trips = chooseTrip ? await ctx.store.listTrips() : current?.trip ? [current.trip] : [];
    if (owner !== ctx.store.user?.id) throw new Error("The signed-in account changed. Open Upload again.");
    if (!trips.length) return present({
      title: "Give your documents a trip.",
      description: "Create or join a trip first, then upload tickets, bookings and other essentials here.",
      body: '<div class="row wrap"><button type="button" class="btn" data-action="new-trip">Plan a trip</button><button type="button" class="btn secondary" data-action="join">Join with a code</button></div>',
    });
    trips.sort((a, b) => Number(Boolean(a.archived)) - Number(Boolean(b.archived)) || b.start_date.localeCompare(a.start_date));
    let s = chooseTrip ? null : current, controller = null, tripRequest = 0, closed = false, uploaded = null, dateEdited = false;
    const placeOptions = (snapshot, type) => [["", "No attachment"], ...documentUploadTargets(snapshot).filter(target => target.kind === type).map(target => [target.id, target.title])];
    const updateTargets = (form) => {
      const input = form.elements.place_id, selected = input.value;
      const options = placeOptions(s, val(form, "attachment_type"));
      input.innerHTML = options.map(([id, title]) => `<option value="${e(id)}">${e(title)}</option>`).join("");
      input.value = options.some(([id]) => id === selected) ? selected : "";
      input.disabled = !s || options.length === 1;
      if (!dateEdited) {
        const target = documentUploadTargets(s).find(item => item.id === input.value && item.kind === val(form, "attachment_type"));
        form.elements.date.value = defaultTripDate(s?.trip, target?.date);
      }
    };
    const loadTrip = async (form) => {
      const request = ++tripRequest, id = val(form, "trip_id");
      const status = form.querySelector("#upload-trip-status"), retry = form.querySelector("#retry-upload-trip"), submit = form.querySelector('button[type="submit"]');
      s = null; submit.disabled = true; retry.hidden = true;
      form.dataset.tripStart = "";
      form.elements.place_id.innerHTML = '<option value="">No attachment</option>';
      form.elements.place_id.disabled = true;
      status.textContent = id ? "Loading this trip’s places, stays and transport…" : "Choose the trip this document belongs to.";
      if (!id) return;
      try {
        const next = await ctx.store.snapshot(id);
        if (closed || !form.isConnected || request !== tripRequest || owner !== ctx.store.user?.id) return;
        s = next;
        form.dataset.tripStart = s.trip.start_date;
        form.elements.date.value = defaultTripDate(s.trip);
        dateEdited = false;
        updateTargets(form);
        submit.disabled = false;
        status.textContent = `Uploading to ${s.trip.name}. Files are shared with that trip unless you choose Keep private.`;
      } catch (error) {
        if (closed || !form.isConnected || request !== tripRequest) return;
        status.textContent = friendlyMessage(error);
        retry.hidden = false;
      }
    };
    const form = present({
      title: "Upload document",
      description:
        "Saved in your Google Drive.",
      label: "Upload document",
      body: `${chooseTrip ? `${select("Trip", "trip_id", [["", "Choose a trip…"], ...trips.map((trip) => [trip.id, `${trip.name}${trip.archived ? " · archived" : ""}`])], trips.length === 1 ? trips[0].id : "", "required")}<p id="upload-trip-status" class="upload-trip-status" role="status">Choose the trip this document belongs to.</p><button type="button" id="retry-upload-trip" class="btn ghost sm" hidden>Retry loading trip</button>` : ""}<div class="upload-zone">${icon("upload")}<label class="field">Choose a file<input type="file" name="file" accept=".pdf,.docx,.jpg,.jpeg,.png" required></label><p>PDF, DOCX, JPEG, PNG · 10 MB max per file</p></div><div class="form-grid" style="margin-top:20px"><div class="full">${field("Document name", "filename", "", "text", 'required maxlength="240" placeholder="Choose a file to fill its name"')}</div>${select(
        "Document category",
        "kind",
        [
          ["tickets", "Flight / train / other ticket"],
          ["bookings", "Booking / reservation"],
          ["ids", "Identity document"],
          ["other", "Other"],
        ],
        "tickets",
      )}${field("Related date · optional", "date", defaultTripDate(s?.trip), "date")}${select("Attach to", "attachment_type", [["place", "Place"], ["stay", "Stay / hotel"], ["transport", "Transport"], ["", "Trip documents only"]], "transport")}${select("Choose item · optional", "place_id", placeOptions(s, "transport"), "")}</div><label class="check-field"><input type="checkbox" name="private">${icon("lock")}Keep private — only I can access this file</label><p class="form-note">All trip members can view shared files, including IDs.</p><div id="upload-progress" class="upload-progress" hidden><progress value="0" max="100" aria-label="Upload progress"></progress><span>Starting…</span></div>`,
      onClose: () => {
        closed = true;
        tripRequest++;
        if (controller) {
          controller.abort();
          ctx.toast(
            "Upload cancelled. Check My uploads: a file already being saved may still finish.",
          );
        }
      },
      onMount: (form) => {
        form.dataset.tripStart = s?.trip.start_date || "";
        form.elements.kind.addEventListener("change", () => {
          form.elements.attachment_type.value = documentTargetKind(val(form, "kind"));
          updateTargets(form);
        });
        form.elements.attachment_type.addEventListener("change", () => updateTargets(form));
        form.elements.date.addEventListener("change", () => { dateEdited = true; });
        form.elements.place_id.addEventListener("change", () => {
          const target = documentUploadTargets(s).find(target => target.kind === val(form, "attachment_type") && target.id === val(form, "place_id"));
          if (!dateEdited) form.elements.date.value = defaultTripDate(s?.trip, target?.date);
        });
        updateTargets(form);
        form.elements.file.addEventListener("change", () => {
          const input = form.elements.file;
          input.setCustomValidity("");
          form.elements.filename.value =
            input.files[0]?.name || "";
          if (input.files[0]) try { validateFile(input.files[0]); }
          catch (error) { input.setCustomValidity(friendlyMessage(error)); input.reportValidity(); }
        });
        if (chooseTrip) {
          form.elements.trip_id.addEventListener("change", () => loadTrip(form));
          form.querySelector("#retry-upload-trip").onclick = () => loadTrip(form);
          loadTrip(form);
        }
      },
      submit: async (form) => {
        if (owner !== ctx.store.user?.id) throw new Error("Sign in to the account that opened this upload.");
        if (!s || (chooseTrip && s.trip.id !== val(form, "trip_id"))) throw new Error("Choose a trip and wait for it to load before uploading.");
        const file = form.elements.file.files[0];
        validateFile(file);
        const target = s;
        const attachment = documentUploadTargets(target).find(item => item.id === val(form, "place_id") && item.kind === val(form, "attachment_type"));
        if (val(form, "place_id") && !attachment) throw new Error("Choose an available item from the selected attachment type.");
        const meta = {
          filename: val(form, "filename").trim(), kind: val(form, "kind"),
          private: checked(form, "private"), date: val(form, "date") || null,
          place_id: attachment && attachment.kind !== "transport" ? attachment.id : null,
        };
        const key = JSON.stringify([target.trip.id, file.name, file.size, file.lastModified, meta]);
        if (uploaded && uploaded.key !== key)
          throw new Error("This file is already saved. Retry its attachment here, or close and edit its details in Documents.");
        controller = new AbortController();
        const progress = form.querySelector("#upload-progress");
        progress.hidden = false;
        const locked = ["file", "filename", "kind", "date", "private", "attachment_type", "place_id", ...(chooseTrip ? ["trip_id"] : [])]
          .map(name => [form.elements[name], form.elements[name].disabled]);
        for (const [input] of locked) input.disabled = true;
        try {
          if (!uploaded) uploaded = { key, id: await ctx.store.upload(
            target.trip.id,
            file,
            meta,
            (n, message) => {
              progress.querySelector("progress").value = n;
              progress.querySelector("span").textContent =
                message || (n === 100 ? "Checking and saving…" : `${n}% uploaded`);
            },
            controller.signal,
          ) };
          controller.signal.throwIfAborted();
          if (closed || !form.isConnected || owner !== ctx.store.user?.id) return false;
          if (attachment?.kind === "transport") {
            try {
              const latest = await ctx.store.snapshot(target.trip.id);
              controller.signal.throwIfAborted();
              if (closed || !form.isConnected || owner !== ctx.store.user?.id) return false;
              const journey = latest.transports.find(item => item.id === attachment.id && !item.deleted);
              if (!journey) throw new Error("This journey is no longer available.");
              const ids = linkedDocuments(latest, "transport", journey.id).map(doc => doc.id);
              if (!ids.includes(uploaded.id)) await ctx.store.saveDocumentLinks(target.trip.id, "transport", journey.id, [...ids, uploaded.id], journey.attachment_version || 0);
            } catch (error) {
              if (error.name === "AbortError") throw error;
              throw new Error(`File saved in Documents. Its transport attachment needs another try: ${friendlyMessage(error)}`);
            }
          }
        } finally {
          controller = null;
          for (const [input, disabled] of locked) input.disabled = disabled;
        }
        ctx.toast("Document tucked away.");
      },
    });
    return form;
  }
  async function openDocument(doc, { readOnly = false } = {}) {
    if (!doc)
      throw new Error(
        "This document is no longer available. Refresh and try again.",
      );
    let active = true,
      url = null,
      previewViewer;
    const loading = (message) =>
      `<div class="document-opening" role="status"><span class="document-opening-spinner" aria-hidden="true"></span><p>${e(message)}</p></div>`;
    const form = present({
      title: e(doc.filename),
      description: doc.private
        ? "Private · visible only to you"
        : "Shared with this trip",
      actions: !readOnly && doc.uploader_id === ctx.store.user?.id
        ? `<button type="button" class="btn ghost sm" data-action="edit-document" data-id="${e(doc.id)}">${icon("edit")} Edit details</button>`
        : "",
      wide: true,
      body: loading("Opening document…"),
      onClose: () => {
        active = false;
        previewViewer?.destroy();
        if (url) {
          const releasedUrl = url;
          // Allow an initiated DOCX download to consume the URL before release.
          if (doc.mime.endsWith("document"))
            setTimeout(() => URL.revokeObjectURL(releasedUrl), 1000);
          else URL.revokeObjectURL(releasedUrl);
        }
      },
    });
    modal.classList.add("document-viewer-modal");
    if (doc.mime === "application/pdf") modal.classList.add("pdf-document-modal");
    else if (doc.mime.startsWith("image/")) modal.classList.add("image-document-modal");
    const content = form.querySelector(".dialog-content"),
      current = () => active && modal.open && form.isConnected;
    const load = async () => {
      previewViewer?.destroy();
      previewViewer = null;
      if (url) URL.revokeObjectURL(url);
      url = null;
      form.querySelector(".form-error").hidden = true;
      content.innerHTML = loading("Opening document…");
      try {
        const blob = await ctx.store.download(doc);
        if (!current()) return;
        url = URL.createObjectURL(blob);
        if (doc.mime.endsWith("document")) {
          downloadBlob(url, doc.filename);
          modal.close();
          return;
        }
        if (doc.mime === "application/pdf") {
          content.innerHTML = `<div class="pdf-document-viewer"></div><a class="btn secondary sm" href="${url}" download="${e(doc.filename)}">${icon("download")} Download original</a>`;
          previewViewer = createPdfDocumentViewer(
            content.querySelector(".pdf-document-viewer"), blob,
            { filename: doc.filename },
          );
          await previewViewer.ready;
          return;
        }
        content.innerHTML = `<div class="image-document-viewer"></div><a class="btn secondary sm" href="${url}" download="${e(doc.filename)}">${icon("download")} Download original</a>`;
        previewViewer = createImageDocumentViewer(content.querySelector(".image-document-viewer"), url, { filename: doc.filename });
      } catch (err) {
        if (!current()) return;
        content.innerHTML = `<div class="document-opening"><p>Couldn’t open this document.</p><button type="button" class="btn secondary sm" id="retry-document">Try again</button></div>`;
        error(form, err);
        content.querySelector("#retry-document").onclick = load;
      }
    };
    await load();
  }
  function editDocument(doc) {
    const owner = ctx.store.user?.id;
    if (!doc || doc.uploader_id !== owner)
      throw new Error("Only the uploader can edit this document.");
    // Keep the opened revision: realtime updates must not silently replace it.
    doc = { ...doc };
    let closed = false;
    const placeOptions = (places, selected) => [
      ["", "No linked place"],
      ...(selected && !places.some((p) => p.id === selected) ? [[selected, "Current linked place"]] : []),
      ...places.map((place) => [place.id, place.title]),
    ];
    const s = ctx.snapshot();
    const places = s?.trip.id === doc.trip_id ? s.places.filter((p) => !p.deleted && p.category !== "transport") : [];
    return present({
      title: "Edit document details",
      description: "Update the details here without uploading the file again.",
      body: `<div class="form-grid"><div class="full">${field("Document name", "filename", doc.filename, "text", 'required maxlength="240"')}</div>${select("Document category", "kind", [["tickets", "Flight / train / other ticket"], ["bookings", "Booking / reservation"], ["ids", "Identity document"], ["other", "Other"]], doc.kind)}${field("Related date · optional", "date", doc.date || "", "date")}${select("Related place · optional", "place_id", placeOptions(places, doc.place_id), doc.place_id || "", doc.removed_from_trip ? "disabled" : "")}</div><p class="field-hint" id="document-place-status" role="status"></p><label class="check-field"><input type="checkbox" name="private" ${doc.private ? "checked" : ""}>${icon("lock")}Keep private — only I can access this file</label><p class="form-note">${doc.removed_from_trip ? "This file was detached by a trip reset. Editing it does not share it with the trip again." : "When unchecked, everyone in this trip can view the file, including IDs."} Making a trip cover private also removes it as the cover.</p>`,
      onClose: () => { closed = true; },
      onMount: async (form) => {
        const status = form.querySelector("#document-place-status");
        if (doc.removed_from_trip) {
          status.textContent = "Removed from the trip during a reset. This file remains in your uploads; changing sharing here does not reattach it.";
          return;
        }
        if (s?.trip.id === doc.trip_id) return;
        status.textContent = "Loading available places…";
        try {
          const choices = await ctx.store.documentPlaces(doc.trip_id);
          if (closed || !form.isConnected || ctx.store.user?.id !== owner) return;
          const input = form.elements.place_id, selected = input.value;
          input.innerHTML = placeOptions(choices, selected).map(([id, title]) => `<option value="${e(id)}">${e(title)}</option>`).join("");
          input.value = selected;
          status.textContent = choices.length ? "" : "You can keep or remove the existing link. New place links need access to this trip.";
        } catch {
          if (!closed && form.isConnected)
            status.textContent = "Place choices couldn’t load. You can still keep or remove the existing link and edit the other details.";
        }
      },
      submit: async (form) => {
        if (closed || !form.isConnected) return false;
        if (owner !== ctx.store.user?.id) throw new Error("Sign in to the account that opened this document.");
        const date = val(form, "date");
        if (date && !validDate(date)) throw new Error("Choose a valid document date.");
        await ctx.store.updateDocument(doc, {
          filename: val(form, "filename").trim(), kind: val(form, "kind"),
          date: date || null, place_id: val(form, "place_id") || null,
          private: checked(form, "private"),
        });
        ctx.toast("Document details updated.");
      },
    });
  }
  function downloadBlob(url, name) {
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
  }
  function importFile() {
    const s = ctx.snapshot();
    let controller = null;
    present({
      title: "Unpack an itinerary.",
      description:
        "Bring a PDF or DOCX. We’ll extract its text on your device, then let you make it your own.",
      label: "Read itinerary",
      body: `<div class="import-source-options"><button type="button" class="import-source-option" data-import-source>${icon("file")}<span><strong>Import itinerary</strong><small>Bring a description or transcript from Instagram or YouTube.</small></span></button></div><p class="form-note">Or upload an itinerary file.</p><div class="upload-zone">${icon("file")}<label class="field">Choose your itinerary<input type="file" name="file" accept=".pdf,.docx" required></label><p>Max 10 MB · PDF up to 100 pages. Scanned PDFs are not supported.</p></div><p class="form-note" style="margin-top:18px">Review the extracted plan before saving.</p><div class="upload-progress" id="import-progress" hidden><progress max="100" value="0" aria-label="Import progress"></progress><span>Reading…</span></div>`,
      onClose: () => controller?.abort(),
      onMount: (form) => {
        form.querySelectorAll("[data-import-source]").forEach((button) => button.onclick = () => quickPlan(true, "", inspirationState({ platform: "social" })));
      },
      submit: async (form) => {
        const file = form.elements.file.files[0];
        controller = new AbortController();
        const progress = form.querySelector("#import-progress");
        progress.hidden = false;
        const text = await extractItinerary(file, {
          signal: controller.signal,
          onProgress: (n) => {
            progress.querySelector("progress").value = n;
            progress.querySelector("span").textContent = `${n}% read`;
          },
        });
        if (text.length > 1_000_000)
          throw new Error(
            "Extracted text is too large. Split the document before importing.",
          );
        if (controller.signal.aborted) return false;
        const parsed = parseItinerary(text, s.trip.start_date, s.trip.end_date);
        preview(parsed.rows, {
          title: "Make this itinerary yours.",
          source: parsed.sourceText,
          warnings: parsed.warnings,
          file,
        });
        return false;
      },
    });
  }
  function reviewQuickPlan(text, back, structuredOnly, fixedTripDates = false) {
    const s = ctx.snapshot();
    if (/^SOURCE_REQUIRED[.!]?$/i.test(text.trim()))
      throw new Error("Your AI couldn’t find enough travel details. Return to the Transcript step and add a fuller script, then copy a new prompt.");
    const draft = parseQuickPlan(text, s.trip, { structuredOnly, fixedTripDates });
    preview(draft.rows, {
      title: "Your days, neatly arranged.",
      source: draft.sourceText,
      warnings: draft.warnings,
      back,
      transports: draft.transports,
      checklist: draft.checklist,
      tripDates: draft.tripDates,
      theme: draft.theme,
      locate: !structuredOnly,
      aiImport:structuredOnly,
      replaceExisting: structuredOnly && isTripAdmin(s,ctx.store.user),
    });
    return false;
  }
  function planWithAi({ newTrip = false } = {}) {
    const planningNewTrip = newTrip || !ctx.snapshot();
    return present({
      title: "Plan with AI",
      description: "Choose how you want to work with your AI.",
      body: `<div class="ai-method-options"><article class="ai-method-card"><span class="ai-method-icon">${icon("sparkle")}</span><div class="ai-method-heading"><h3 data-mcp-title>Use your connected AI</h3>${ctx.store.guest ? '<span class="ai-sign-in-pill">Sign-in required</span>' : ""}</div><div data-mcp-choice aria-busy="true"><p role="status">Checking your AI connections…</p></div></article><article class="ai-method-card"><span class="ai-method-icon">${icon("copy")}</span><h3>Use copy and paste</h3><p>Use a ready-made prompt in any AI, then paste its reply here to review. No connection or sign-in needed.</p><button type="button" class="btn" data-ai-method="manual">Use a prompt ${icon("arrow")}</button></article></div>`,
      onMount: form => {
        form.querySelector('[data-ai-method="manual"]').onclick = () => planningNewTrip
          ? trip(null, { planWithAi: true }) : quickPlan(true);
        const choice = form.querySelector("[data-mcp-choice]");
        const prompt = aiPlanningPrompt(planningNewTrip || ctx.store.local ? null : ctx.snapshot()?.trip);
        connectedAiProviders(ctx.store).then(result => {
          if (!choice.isConnected) return;
          const planningRoute=aiPlanningRoute(result);
          if(planningRoute==='prompt'){form.querySelector('[data-ai-method="manual"]').click();return;}
          if(planningRoute==='connected')form.querySelector('[data-ai-method="manual"]')?.closest('.ai-method-card')?.remove();
          const needsConnection = result.status === "guest" || result.status === "ready" && !result.hasGrants;
          form.querySelector("[data-mcp-title]").textContent = needsConnection ? "Connect with MCP" : "Use your connected AI";
          choice.innerHTML = connectedAiOptions(result, prompt, config);
          choice.setAttribute("aria-busy", "false");
          bindAiLaunch(choice, { prompt });
          bindAiConnect(choice, config);
        });
      },
    });
  }
  function quickPlan(aiOpen = false, initial = "", sourceDraft = null) {
    if (aiOpen) {
      const s = ctx.snapshot(), inspiration = inspirationState(sourceDraft || {});
      const flow = createAiPlanFlow(s.trip, inspiration, initial);
      return present({
        title: inspiration.platform === "own" ? "Plan with a prompt" : "Import an itinerary.",
        description: "Copy the prompt, then paste your AI’s reply.",
        wide: true,
        actions: '<button type="button" class="btn ghost sm" id="ai-step-back">Back</button>',
        label: "Review itinerary",
        body: flow.body,
        onMount: (form) => {
          flow.mount(form);
        },
        submit: (form) => {
          if (!flow.advance()) return false;
          const text = val(form, "plan");
          return reviewQuickPlan(text, () => quickPlan(true, text, inspiration), true, inspiration.platform !== "own");
        },
      });
    }
    present({
      title: "Tell us how the days unfold.",
      description: "Type your plan in your own words. You’ll review every stop before saving.",
      label: "Format & review plan",
      body: `<label class="field" for="quick-plan-text">Your plan</label><textarea id="quick-plan-text" class="quick-plan-text" name="plan" maxlength="30000" required aria-label="Your typed or pasted plan" placeholder="Day 1 go to X then visit Y at 5 pm. Day 2 visit A then B.">${e(initial)}</textarea><p class="form-note">Use Day 1, Day 2 and “then” between stops. Keep useful details such as what to eat or when to visit.</p>`,
      submit: (form) => {
        const text = val(form, "plan");
        return reviewQuickPlan(text, () => quickPlan(false, text), false);
      },
    });
  }
  function preview(initial, { title, source = "", warnings = [], file = null, back = null, transports = [], checklist = [], tripDates = null, theme = null, locate = false, replaceExisting = false, aiImport = false }) {
    const saved = ctx.snapshot();
    const replacing=replaceExisting&&hasItinerary(saved),guard=replaceExisting?replacementGuard(saved):null;
    const s = tripDates||replaceExisting||aiImport ? { ...saved, trip: { ...saved.trip, ...(tripDates||{}), ...(replaceExisting||aiImport?{maps_enabled:true}:{}) } } : saved;
    const usedEntries = new Set();
    let rows = initial.map((r, index) => {
      const matches = s.places.filter((p) => !p.deleted && p.title.toLowerCase() === r.title.toLowerCase());
      const existing = r.place_id ? s.places.find((p) => p.id === r.place_id) : matches.length === 1 && !r.location_hint ? matches[0] : null;
      const entry = s.entries.find((item) => !item.deleted && !item.date && item.place_id === existing?.id && !usedEntries.has(item.id));
      if (entry) usedEntries.add(entry.id);
      return { ...r, client_id: r.client_id || `s${index + 1}`, notes: [replaceExisting?null:entry?.notes, r.notes].filter(Boolean).join("\n"),
        tags: planTags([...(existing?.tags || []), ...(r.tags || [])]),
        ...(existing ? {place_id:existing.id,place_version:existing.version,title:existing.title,category:existing.category,lat:existing.lat??r.lat,lng:existing.lng??r.lng,_pin:existing.lat!=null&&existing.lng!=null?null:r._pin,entry_id:entry?.id,entry_version:entry?.version} : {}),
      };
    });
    const tasks = checklist.map(item => normalizeChecklistItem(item,s.trip.timezone));
    const taskReview = tasks.length ? `<section class="plan-checklist-review" aria-label="Review imported checklist"><h3>Checklist · ${tasks.length}</h3><p class="field-hint">Tasks are added in this priority order. Untick any you don’t need; edit dates and notes in Checklist after saving.</p>${tasks.map((item,index)=>`<label><input type="checkbox" name="checklist_${index}" checked><span><strong>${e(item.title)}</strong><small>${e(item.priority)} priority${item.due_date ? ` · ${e(item.due_date)}${item.due_time ? ` ${e(item.due_time)}` : ""}` : ""}${item.remind_before_minutes != null ? ` · ${e(reminderLabel(item.remind_before_minutes))}` : ""}${item.notes ? ` · ${e(item.notes)}` : ""}</small></span></label>`).join("")}</section>` : "";
    let legs = transports.map((leg) => ({ ...leg }));
    let controller, matchController, matching = Promise.resolve(), closed = false;
    const locator = createPlanLocator({ reserve: () => ctx.store.reserveMapSearch(s.trip.id), destination: s.trip.destinations });
    const pinReview = (r, index) => `${r._pin?.message || (r.lat != null ? "Saved pin" : r.place_id ? "Saved place · no pin" : "Name only · not pinned")} ${r._pin?.candidates?.length ? `<select class="plan-pin-select" data-pin-row="${index}" aria-label="Map match for stop ${index + 1}"><option value="">Keep name only</option>${r._pin.candidates.map((p, n) => `<option value="${n}" ${p.lat === r.lat && p.lng === r.lng ? "selected" : ""}>${e(p.label || p.title)}</option>`).join("")}</select>` : ""}`;
    const review = createPlanReview({ snapshot: s, rows, legs, pinReview, onError: (error) => ctx.toast(friendlyMessage(error), true) });
    present({
      title, description: `Review your days as they’ll appear in the itinerary. Select a stop, stay or journey to edit it. ${replacing ? "This AI plan will replace the existing itinerary after confirmation." : "Nothing changes until you save."}`, wide:true, label:replacing?"Replace itinerary":"Add reviewed plan",
      actions:back ? '<button type="button" class="btn ghost sm" id="edit-original-plan">Edit original wording</button>' : "",
      body:`${theme ? `<label class="field">Trip theme<select name="plan_theme">${Object.entries(TRIP_THEMES).map(([id,label])=>`<option value="${id}" ${theme===id?"selected":""}>${e(label)}</option>`).join("")}</select></label>` : ""}${tripDates ? `<p class="plan-date-change" role="status">${icon("calendar")}Trip dates will change to <strong>${e(dateLabel(tripDates.start_date, { year: "numeric" }))} – ${e(dateLabel(tripDates.end_date, { year: "numeric" }))}</strong> when you import. ${replaceExisting ? "The reviewed plan uses these dates." : "Existing visits keep their dates."}</p>` : ""}${warnings.map((w)=>`<p class="form-note">${e(w)}</p>`).join("")}<p class="small muted"><span id="preview-count">${rows.length}</span> stops in this draft.</p>${s.trip.maps_enabled ? `<div class="plan-map-tools"><button type="button" id="match-plan-places" class="btn secondary sm">${icon("search")} Find map pins</button><button type="button" id="stop-plan-matching" class="btn ghost sm" hidden>Stop searching</button><span id="plan-map-status" role="status">${locate ? `Up to ${MAX_PLAN_SEARCHES} unique searches. Only confident matches are pinned automatically.` : `${rows.filter(row=>row.lat!=null&&row.lng!=null).length} of ${rows.length} stops have supplied or saved pins. No automatic place searches; use Find map pins only for missing locations.`}</span><small>© OpenStreetMap · Powered by <a href="https://www.geoapify.com/" target="_blank" rel="noopener">Geoapify</a></small></div>` : '<p class="form-note">Maps are off for this trip. Places will be imported by name; enable the trip map before importing if you want location searches.</p>'}${review.body}${taskReview}${zones()}${source ? `<details><summary>Original wording · nothing hidden</summary><textarea class="import-source" readonly aria-label="Original source wording">${e(source)}</textarea></details>` : ""}${file ? '<label class="check-field"><input type="checkbox" name="save_source">Also save the original file in shared trip documents</label>' : ""}`,
      onClose:()=>{closed=true;controller?.abort();matchController?.abort();},
      onMount:(form)=>{
        modal.classList.add("plan-review-dialog");
        form.querySelector(".modal-actions").classList.add("sticky");
        review.mount(form);
        const read = review.read, updatePin = review.updatePin;
        if(back)form.querySelector('#edit-original-plan').onclick=back;
        const match=()=>{
          if(!s.trip.maps_enabled)return;
          read();matchController?.abort();const current=matchController=new AbortController(),status=form.querySelector('#plan-map-status');form.querySelector('#stop-plan-matching').hidden=false;form.querySelector('#match-plan-places').disabled=true;
          matching=(async()=>{for(const r of [...rows]){if(closed||current.signal.aborted)break;const original=JSON.stringify([r.title,r.location_hint]);status.textContent=`Finding pins · ${locator.requests}/${MAX_PLAN_SEARCHES} unique searches used…`;const result=await locator.find(r,current.signal);if(!rows.includes(r)||original!==JSON.stringify([r.title,r.location_hint]))continue;r._pin={...result};if(result.match){r.lat=result.match.lat;r.lng=result.match.lng;}updatePin(r);}})().catch((error)=>{if(error.name!=='AbortError')ctx.toast(friendlyMessage(error),true);}).finally(()=>{if(!closed&&current===matchController){form.querySelector('#stop-plan-matching').hidden=true;form.querySelector('#match-plan-places').disabled=false;status.textContent=`${rows.filter((row)=>row.lat!=null&&row.lng!=null).length} stops pinned · ${rows.filter((row)=>row.lat==null||row.lng==null).length} still to locate. ${locator.requests}/${MAX_PLAN_SEARCHES} unique searches used. Review matches; uncertain places stay unpinned.`;}});
        };
        form.querySelector('#match-plan-places')?.addEventListener('click',()=>{try{match();}catch(error){ctx.toast(friendlyMessage(error),true);}});
        form.querySelector('#stop-plan-matching')?.addEventListener('click',()=>matchController?.abort());
        form.readPreview=read;if(locate&&s.trip.maps_enabled)queueMicrotask(()=>{if(!closed&&form.isConnected)match();});
      },
      submit:async(form)=>{
        await matching;if(closed)throw new DOMException('Preview closed','AbortError');form.readPreview();
        if(!rows.length||rows.length>500)throw new Error('Confirm between 1 and 500 stops.');
        for (const [i, r] of rows.entries()) {
          try {
            if (!r.title.trim()) throw new Error(`Stop ${i + 1} needs a name.`);
            if (r.departure_timezone && !zoneValid(r.departure_timezone)) throw new Error(`${r.title} has an invalid timezone.`);
            // An imported stay can have a known check-in but no checkout yet.
            // Validate its range only when that optional end date is supplied.
            if (r.category !== "stays" || r.arrival_date)
              validateEntrySchedule(r, r.category, s.trip.timezone);
          } catch (error) { review.focusRow(r); throw error; }
        }
        const draft={trip:s.trip,entries:rows.map((r)=>({id:r.client_id,place_id:r.client_id})),places:rows.map((r)=>({id:r.client_id,title:r.title,category:r.category}))};
        for (const leg of legs) { try { validateTransport({ ...leg, from_entry_id: leg.from, to_entry_id: leg.to }, draft); } catch (error) { review.focusLeg(leg); throw error; } }
        const selectedTasks = tasks.filter((_,index)=>checked(form,`checklist_${index}`));
        if(replacing&&!await confirmRemoval("Replace the existing itinerary?","This will overwrite the current visits, stays, transport connections and day notes with this AI plan. Saved places, documents, expenses and existing checklist items stay available. There is no bulk undo.","Replace itinerary"))return false;
        if(closed)throw new DOMException('Preview closed','AbortError');
        await ctx.store.commitPlan(s.trip.id,rows,legs,tripDates ? {...tripDates,version:saved.trip.version} : null,selectedTasks,guard,(theme||aiImport)?{theme:theme?form.elements.plan_theme.value:null,aiImport,version:saved.trip.version,content_version:saved.trip.content_version}:null);ctx.toast(replacing?"Your itinerary has been replaced with the reviewed AI plan.":`${rows.length} stops${legs.length ? ` and ${legs.length} connections` : ''}${selectedTasks.length ? ` plus ${selectedTasks.length} checklist items` : ''} added to your journey.`);
        if(file&&checked(form,'save_source')&&form.isConnected&&modal.open){controller=new AbortController();try{await ctx.store.upload(s.trip.id,file,{kind:'other',private:false,date:null,place_id:null},()=>{},controller.signal);}catch{ctx.toast('Itinerary saved. Original file was not saved; upload it from Documents when ready.',true);}}
      },
    });
  }
  function invite() {
    const s = ctx.snapshot(),
      enabled = s.invite.enabled && !s.trip.archived;
    const invitation = tripInvitation(s.trip, s.invite.code);
    const controller = new AbortController();
    let image = null,
      timer = null;
    present({
      title: "Invite friends",
      description: enabled
        ? "A good trip deserves good company."
        : "Invitations are paused. Enable them in People & settings.",
      body: `<div class="invite-dialog"><p class="invite-dialog-trip">${e(s.trip.name)}</p><div class="invite-code">${e(s.invite.code)}</div><label class="field">Invitation link<textarea readonly id="invite-message" rows="2" aria-label="Invitation link">${e(invitation.link)}</textarea></label><div class="invite-share-actions"><button type="button" class="btn" id="invite-copy" ${enabled ? "" : "disabled"}>${icon("copy")} Copy link</button><button type="button" class="btn secondary" id="invite-share" ${!enabled ? "disabled" : navigator.share ? 'disabled aria-busy="true"' : ""}>${icon("share")} ${navigator.share ? (enabled ? "Preparing image…" : "Share") : "Share on WhatsApp"}</button></div><p class="settings-help" id="invite-image-status" role="status"></p><p class="settings-help">Google sign-in required. Anyone with this code or contributor link can join without approval.</p><p class="settings-help" id="invite-copy-status" role="status"></p></div>`,
      onClose: () => {
        controller.abort();
        clearTimeout(timer);
      },
      onMount: (form) => {
        modal.classList.add("invite-modal");
        const input = form.querySelector("#invite-message"),
          status = form.querySelector("#invite-copy-status"),
          imageStatus = form.querySelector("#invite-image-status"),
          share = form.querySelector("#invite-share");
        input.onclick = () => input.select();
        const copy = async () => {
          status.classList.remove("copy-success");
          try {
            await navigator.clipboard.writeText(invitation.link);
            status.textContent = "Link copied. Ready to send.";
            status.classList.add("copy-success");
          } catch {
            input.focus();
            input.select();
            status.textContent =
              "Select Copy from your browser to copy this link.";
          }
        };
        form.querySelector("#invite-copy").onclick = copy;
        share.onclick = async () => {
          if (!navigator.share) {
            window.open(
              `https://wa.me/?text=${encodeURIComponent(invitation.text)}`,
              "_blank",
              "noopener,noreferrer",
            );
            return;
          }
          share.disabled = true;
          try {
            await navigator.share(invitationShareData(invitation, image));
            status.textContent = "Invitation handed to your share app.";
          } catch (error) {
            if (error.name !== "AbortError") await copy();
          } finally {
            share.disabled = !enabled;
          }
        };
        if (!enabled) return;
        timer = setTimeout(() => controller.abort(), 12000);
        invitationImage(s.trip, {
          loadUpload: (id) => ctx.store.bannerFile(id),
          signal: controller.signal,
        })
          .then((prepared) => {
            if (!form.isConnected || !modal.open) return;
            image = prepared;
            imageStatus.textContent =
              navigator.share && invitationShareData(invitation, image).files
                ? "Your invitation and image are ready to share."
                : "This browser shares the invitation as a message and link.";
          })
          .catch(() => {
            if (form.isConnected && modal.open)
              imageStatus.textContent =
                "The image couldn’t be prepared. You can still share the invitation.";
          })
          .finally(() => {
            clearTimeout(timer);
            if (!form.isConnected || !modal.open) return;
            share.disabled = false;
            share.removeAttribute("aria-busy");
            share.innerHTML = `${icon("share")} ${navigator.share ? "Share" : "Share on WhatsApp"}`;
          });
      },
    });
  }
  return {
    present,
    checklist,
    invite,
    confirm,
    resetTrip,
    trip,
    place,
    activity,
    transport,
    moveEntry,
    day,
    expense,
    settlement,
    history,
    syncQueue,
    profile,
    join,
    upload,
    openDocument,
    editDocument,
    importFile,
    planWithAi,
    quickPlan,
  };
}
