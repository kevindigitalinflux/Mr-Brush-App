# Notifications, first sign-in setup, absence reporting and automatic cover

Written 2026-12-08 by Claude with Kevin (design discussion, same day). Status: awaiting Kevin's approval. Nothing is built.

## Intent and why
Today notifications are an in-app list nobody can hear: nothing reaches a phone unless someone opens the app, 9,785 are unread (8,767 of them from a broken SLA alert, switched off 2026-12-08), and cleaners have not read one. Kevin wants a short list of alerts that actually reach supervisors' and cleaners' phones, at no extra running cost, and a path from "I can't attend" to a covered shift with a human fallback.

## Goals: who hears what
| Event | Who | When |
|---|---|---|
| Complaint filed | Facility supervisor and Kevin | Immediately |
| Shift day summary: who is working where | Facility supervisor and Kevin | Morning of a shift day, 06:00 |
| A cleaner has not started | Facility supervisor and Kevin | 30 minutes after the scheduled start |
| A cleaner has finished: review and mark complete | Facility supervisor and Kevin | When their tasks are all done, or 30 minutes after the scheduled end |
| Payroll due: confirm paid shifts | Supervisors and Kevin | Monday of the last week of the month, 09:00 |
| A cleaner cannot attend | Facility supervisor and Kevin | Immediately; email too if not opened after 10 minutes |
| Choose a replacement from those who accepted | Facility supervisor and Kevin | When the first acceptance arrives |
| Nobody has accepted | Facility supervisor and Kevin | At the deadline below, so a person calls someone |
| Replacement picked automatically | Facility supervisor, Kevin and the chosen person | At the deadline below |
| Shift tomorrow, "if you cannot attend, report it in the app" | The cleaner | 18:00 the day before |
| Reclean requested | The cleaner | When requested |
| Cover offer | Candidates | When the supervisor sends it (existing cover screen) |

Quiet hours: nothing is sent between 22:00 and 06:00 (London) except absence and cover messages. Held messages go at 06:00 if still true. Every message is in the recipient's language (en, es, pt).

## The cover deadline
Cleaners who accept are ranked as the cover screen already ranks them. If the supervisor has not chosen by the deadline, the best-ranked person who accepted is assigned automatically and told. Deadline: 20 minutes after the offers are sent when the shift starts within 24 hours; otherwise 18:00 the day before. Nobody who has not accepted is ever assigned. If nobody accepted, the supervisor is told to call someone and nothing is assigned. Kevin decided the automatic pick acts without approval; this replaces "review before send" for this one step only.

## Non-goals
Client notifications (later, when a clean completes); marketing messages; chat; native app-store apps; changes to pay calculations; the master-account feature; guide readiness.

## Anti-goals (technically works but is wrong)
Noise (repeated or stale alerts); the same event listed twice; a buzz at 3 a.m. for something that can wait; a text loop that costs money; messaging a real person during testing; showing "sent" when nothing was delivered; a setup screen that traps a cleaner in the middle of a shift.

## Approaches considered
- A (chosen): inside Supabase. Events are queued in the database and an edge function sends them. No new vendor, no extra cost at this size, reviewable in git.
- B: extend n8n. No ready-made web push, custom code on the server, live-edited workflows.
- C: OneSignal. Free at this size, but staff details held by another company whose limits can change.

## How it works
- **Installable app.** A web app manifest and icons in the brand colours; Android shows an Install button; iPhone shows plain steps (Share, then Add to Home Screen). iPhones deliver push only to the installed app. The service worker gains push and notification-click handling for cleaners AND supervisors without widening offline caching beyond what exists.
- **Queue.** One table of outgoing messages with a kind, recipient, channel (push, email, text), content, send-after time, a de-duplication key, attempts and outcome. Database triggers add event messages (complaint, reclean, absence, acceptance). `pg_cron` adds the timed ones from plain SQL and calls the `send-notifications` edge function only when something is waiting (secret header held in Vault, like `purge-storage`). Dead push subscriptions are removed.
- **Bell list.** Each alert also appears once in the existing in-app list. Existing n8n notifications stay as they are and are NOT pushed; no n8n workflow changes. For reclean requests, where n8n already writes the list entry, only the phone message is added.
- **Push** uses standard web push keys (public key in the app, private key a function secret).
- **Email** goes from `mrbrushandco@gmail.com` over Google's mail server with an app password that Kevin creates and stores as a function secret (the method the Dreamlabs Sales platform already uses; the two stay separate). Used for the absence backup, and for anyone who has not enabled push on an urgent alert.
- **Texts** (The SMS Works) are used only for cover offers and the "you are covering" confirmation, about 5p each including VAT, with a hard daily cap and a server-side test mode whose allow-list holds only Kevin's number until he lifts it.

## First sign-in setup (cleaners and supervisors)
Phone number and email are required; photo can be skipped. Email is a new contact email on the profile (sign-in stays by ID). Then, optional and strongly encouraged: install the app and allow notifications (no website can force either). People with existing accounts see it the next time they open their Home screen, never during a task, and never offline. The Profile screen can change these later. Supervisors can see which of their cleaners have not finished setup or have notifications off. Phone and email are visible to the person, their facility's supervisors and Kevin, never to clients.

## Shift times and "started"
Each recurring schedule gets a start and end time (Roberto 06:30 to 14:30, Cristina 06:30 to 10:30). Timed alerts apply to shifts that come from a schedule; one-off zones without one get none, and the screen says so. A cleaner gets a one-tap **Start my shift** button; "not started" means it has not been tapped and no zone has been submitted. (Proposed by Claude: without it the only signal is the first photo, which can be an hour in and would cause false alarms. Kevin to confirm.)

## Cannot attend
A cleaner picks one or more of their upcoming shift dates and a reason (sick, personal, emergency, other), and confirms. It creates the same absence request the supervisor screen creates, so cover works the same from either side.

## Build stages (each: Codex brief, Claude review, SQL trial where needed, Kevin approval, release)
1. First sign-in setup, installable app, notification permission and a test notification.
2. Queue and sender; complaint, reclean, evening reminder, payroll reminder; email.
3. Shift times, Start my shift, the three shift-day alerts.
4. Cannot attend, supervisor alert and email backup.
5. Cover offers (push and texts), acceptance page, choice and automatic pick. Gets its own short design check first.

## Constraints
Supabase free plan is enough for the volume (about 650 messages a month); the project's separate storage quota issue must be solved or the plan upgraded by 12 Dec. RLS on every new table; secrets only in Vault or function secrets; anything stored on a phone is tested on an iPhone engine, and push itself needs a real phone (Kevin's Pixel; Roberto's iPhone when possible).

## Calls Claude made (please check)
Morning summary at 06:00; "finished" also fires 30 minutes after the end time; held messages are dropped if no longer true; the automatic pick uses the existing ranking; text daily cap of 20; Start my shift button.

## Left to the builder
Table and function names, exact SQL and policies, component split, icon production from the brand logo, retry timing.

## Open
Which account receives "and Kevin" (S0003 is assumed). The SMS Works account (before stage 5). Marking the old SLA alerts as read.
