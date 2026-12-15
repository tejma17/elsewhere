import { icon } from "./icons.js";
import { escapeHtml as e } from "./domain.js";
import { siteTourSteps, tripTourSteps } from "./tour-steps.js";

const guidedTopics = new Set(
  [...siteTourSteps(), ...tripTourSteps()].map((step) => step.topic),
);

export const guideTopics = [
  {
    id: "start",
    icon: "compass",
    title: "Create or join a trip",
    description: "Start a plan or join your friends with a code.",
    details: [
      [
        "Create",
        "Sign in with Google. Open Trips → Create a plan. Set destinations, dates, timezone and currency; INR is the default.",
      ],
      [
        "Join",
        "In Trips, choose Join a trip and enter the invitation code. Codes allow instant joining after Google sign-in; requests through read-only links need approval.",
      ],
      [
        "Manage",
        "Open a trip card to edit it. Use the Archived filter to find and restore archived trips. The logo returns to Home.",
      ],
    ],
  },
  {
    id: "itinerary",
    icon: "calendar",
    title: "Plan each day",
    description:
      "Add stops, notes, tags and times. Keep unscheduled stops in Ideas.",
    details: [
      [
        "Add a stop",
        "In Itinerary, choose Add stop. Enter or search for a place, then add its category, notes, tags and optional time. Press Enter to add a tag.",
      ],
      [
        "Organise",
        "Expand a day to see its stops. Drag to reorder, or use the move controls. In Ideas, use Assign day to schedule a stop.",
      ],
      [
        "Track visits",
        "Tick a stop after visiting; untick to undo. Removing a visit keeps the saved place. Add a stay using the Stays category, with check-in/out dates and its booking file.",
      ],
    ],
  },
  {
    id: "journeys",
    icon: "train",
    title: "Add transport and stays",
    description:
      "Keep journeys, overnight stays and their booking files with the day.",
    details: [
      [
        "Transport",
        "Choose Add transport. Select the mode, connect the relevant stops, and add departure/arrival details. Each end can use a different timezone.",
      ],
      [
        "Stays",
        "Add a stop in the Stays category and set check-in/out dates and times. Check-in and checkout appear in the day's sequence, with the booking attached.",
      ],
      [
        "Files",
        "Upload tickets or bookings in Documents and attach them to the journey or stay. Add booking references in notes.",
      ],
    ],
  },
  {
    id: "inspiration",
    icon: "sparkle",
    title: "Import or generate a plan",
    description:
      "Use a YouTube transcript, Instagram description or your own AI plan.",
    details: [
      [
        "Import itinerary",
        "Copy a YouTube transcript or Instagram description. Choose Import itinerary, expand the copying instructions if needed, then paste the text and select your budget and pace.",
      ],
      [
        "Use your AI",
        "Choose Plan with AI. Connect with MCP for direct trip updates, or use copy and paste. The manual option asks whether you need a new plan or only want to format a finished one.",
      ],
      [
        "Review",
        "Check the draft by day, edit places and notes, then choose Add reviewed stops. Overflow places can stay in Ideas. Nothing is added until you confirm.",
      ],
    ],
  },
  {
    id: "map",
    icon: "map",
    title: "Save places and use the map",
    description: "Organise places by category and see each day’s visit order.",
    details: [
      [
        "Save places",
        "Use Places to filter attractions, food, shopping, nature, stays, transport and other categories. Plan a visit schedules a saved place.",
      ],
      [
        "Add pins",
        "Enable the map in trip settings. Search after typing three letters and choose the correct result, or pin on the map. If search is unavailable, keep the name and locate it later.",
      ],
      [
        "Navigate",
        "Filter the map by day and scroll over it to zoom. Lines show visit order, not road routes or travel times. A place’s navigation arrow opens Google Maps from your current location.",
      ],
    ],
  },
  {
    id: "checklist", icon:"checklist", title:"Prepare with a checklist",
    description:"Keep bookings, packing and preparation tasks together.",
    details:[
      ["Add and organise", "Open Checklist in a trip. Type a task to add it quickly, or use Add with details for notes, priority and optional date/time. Tick it when done; drag or use the arrows to reorder."],
      ["Reminders", "Choose on time, one day before or custom hours before a task’s date/time. Enable reminders on each device for this trip. Scheduled notifications need the site owner’s setup and depend on browser and notification settings."],
      ["Plan with AI", "AI plans can include outstanding booking and preparation tasks in priority order. Review and untick unwanted tasks before import. Connected AI can also retrieve or edit the shared checklist."],
    ],
  },
  {
    id: "documents",
    icon: "file",
    title: "Upload documents",
    description: "Store tickets, bookings and IDs in your own Google Drive.",
    details: [
      [
        "Upload",
        "Open a trip’s Documents tab → Add document. Choose PDF, DOCX, JPEG or PNG, up to 10 MB. Edit the filename and choose a category.",
      ],
      [
        "Sharing",
        "Files are trip-shared by default, including IDs. Choose Keep private to keep a file and its details visible only to you. Drive access is limited to files added through elsewhere.",
      ],
      [
        "Find files",
        "Filter by Tickets, Bookings, IDs or Other. PDFs and images preview; DOCX downloads. Global Documents includes your uploads after leaving a trip. Documents need internet.",
      ],
    ],
  },
  {
    id: "people",
    icon: "people",
    title: "Invite people and manage access",
    description:
      "Invite contributors with a code, or share a read-only itinerary.",
    details: [
      [
        "Invite",
        "Open People & settings. Copy the eight-character code or contributor link. Friends join immediately after Google sign-in.",
      ],
      [
        "Read-only access",
        "Share the read-only link to show only the itinerary and map without sign-in. Requests to join need approval. Named guests stay read-only; Google sign-in and participant approval are required to contribute.",
      ],
      [
        "Permissions",
        "Users can add and edit plans, documents and expenses. Admins manage deletions, resets, invitations, join approvals and participant roles. Only admins can remove people. The last admin must make someone else an admin before leaving.",
      ],
    ],
  },
  {
    id: "expenses",
    icon: "wallet",
    title: "Track and split expenses",
    description:
      "Keep shared costs, settlements and spending charts in one place.",
    details: [
      [
        "Add expense",
        "Choose a payer and the people sharing the cost. Split equally, by exact amounts or by percentages. New expenses start on the trip’s start date; change it to the day you paid.",
      ],
      [
        "Settle",
        "Balances show who owes or gets money back. Simplify suggests fewer transfers. Pay outside the app, then record a settlement; only its two parties can reverse it.",
      ],
      [
        "Charts",
        "In Expenses → Charts, compare categories and daily costs, see the running total, and switch between the whole trip and your own share.",
      ],
      [
        "History and currency",
        "History shows corrections and reversals. Currency and the manual INR conversion rate are set for the whole trip. Changing currency converts existing amounts.",
      ],
    ],
  },
  {
    id: "essentials",
    icon: "globe",
    title: "Offline, profile and resets",
    description: "Know what works offline and how to manage your account.",
    details: [
      [
        "Offline",
        "Open an upcoming or ongoing trip while online to save its itinerary and places. Documents download in the background; check the saved-file count before disconnecting. Saved files open offline, plans are read-only and expense changes sync after reconnecting. Review sync errors before logging out.",
      ],
      [
        "Profile",
        "Click your photo → View Profile to change your name or photo (max 5 MB), reconnect Drive or revoke access. Logout is in the same menu. The sun/moon switches themes.",
      ],
      [
        "Reset",
        "Reset itinerary is in Itinerary; Remove all places is in Places; Clear all trip content is in Settings. Bulk resets require typing RESET and have no bulk undo. Read the confirmation first.",
      ],
    ],
  },
];
const prose = (text) =>
  e(text).replace(/\belsewhere\b/g, '<em class="app-name">elsewhere</em>');
export function howToUsePage() {
  return `<main id="main" class="container how-page" tabindex="-1">
    <section class="how-header" aria-labelledby="how-title"><div><h1 id="how-title">How to use</h1><p>Choose a topic for short instructions, or try the tour using a temporary demo trip.</p></div><button class="btn" type="button" data-action="start-tour">${icon("compass")} Start site tour</button></section>
    <nav class="how-topics" aria-label="Guide topics">${guideTopics.map((topic) => `<a href="#help-${topic.id}">${icon(topic.icon)}${e(topic.title)}</a>`).join("")}</nav>
    <div class="how-chapters">${guideTopics.map((topic) => `<section class="how-chapter" id="help-${topic.id}" aria-labelledby="help-title-${topic.id}"><div class="how-topic-icon">${icon(topic.icon)}</div><div class="how-chapter-copy"><h2 id="help-title-${topic.id}">${e(topic.title)}</h2><p>${e(topic.description)}</p>${guidedTopics.has(topic.id) ? `<div class="how-card-actions"><button class="text-button" type="button" data-action="start-tour" data-topic="${topic.id}">Show me ${icon("arrow")}</button></div>` : ""}<details class="how-instructions"><summary>Read steps ${icon("down")}</summary><ol>${topic.details.map(([title, text]) => `<li><strong>${e(title)}</strong><p>${prose(text)}</p></li>`).join("")}</ol></details></div></section>`).join("")}</div>
    <p class="how-note">The tour uses a temporary demo trip. Nothing is added to your account; skip at any time.</p>
  </main>`;
}
